'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useShallow } from 'zustand/react/shallow'
import { IconStar, IconStarFilled, IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useFavorites } from '@/store/FavoritesStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { cn } from '@/lib/utils'
import { filterMarketRows, perpRows, type MarketRow, type MarketTab } from '@/utils/marketCatalog'

const TABS: { value: MarketTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'perps', label: 'Perps' },
  { value: 'spot', label: 'Spot' },
  { value: 'crypto', label: 'Crypto' },
  { value: 'tradfi', label: 'Tradfi' },
  { value: 'hip3', label: 'HIP-3' },
  { value: 'trending', label: 'Trending' },
  { value: 'favorites', label: 'Favorites' }
]

type SortKey = 'volume' | 'price' | 'change24hPct' | 'funding8h' | 'openInterest'

const fmtUsd = (n: number) =>
  n >= 1e9
    ? `$${(n / 1e9).toFixed(2)}B`
    : n >= 1e6
      ? `$${(n / 1e6).toFixed(2)}M`
      : n >= 1e3
        ? `$${(n / 1e3).toFixed(1)}K`
        : `$${n.toFixed(0)}`
const fmtPx = (n: number) =>
  !(n > 0)
    ? '--'
    : n >= 1000
      ? n.toLocaleString(undefined, { maximumFractionDigits: 1 })
      : n >= 1
        ? n.toPrecision(5)
        : n.toPrecision(4)

/**
 * The unified market list (perps, HIP-3 perps and spot in one place), with
 * Hyperliquid's tabs, a Strict toggle that hides dead markets, sortable
 * columns and keyboard control: arrows to move, Enter to open, ⌘S to star.
 */
const MarketTable = ({
  searchTerm,
  selectedCoin,
  onNavigate,
  initialTab = 'all'
}: {
  searchTerm: string
  selectedCoin: string
  onNavigate: () => void
  initialTab?: MarketTab
}) => {
  const router = useRouter()
  const { perpsMeta, perpAssetContext, spotAssetContext, sdkInfoClient } = useHyperliquidStore(
    useShallow((s) => ({
      perpsMeta: s.perpsMeta,
      perpAssetContext: s.perpAssetContext,
      spotAssetContext: s.spotAssetContext,
      sdkInfoClient: s.sdkInfoClient
    }))
  )
  const { data: spotMeta, spotKeyToName, spotKeyToBaseName } = useSpotMeta()
  const perpFavs = useFavorites(false)
  const spotFavs = useFavorites(true)
  const [tab, setTab] = useState<MarketTab>(initialTab)
  const [strict, setStrict] = useState(true)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'volume', desc: true })
  const [highlight, setHighlight] = useState(0)

  const { data: categories } = useQuery({
    queryKey: ['perpCategories'],
    enabled: !!sdkInfoClient,
    staleTime: 10 * 60_000,
    queryFn: async () => new Map((await sdkInfoClient!.perpCategories()) as [string, string][])
  })

  const rows = useMemo(() => {
    if (!perpsMeta) return []
    const tokenName = (i: number) => spotMeta?.tokens.find((t) => t.index === i)?.name ?? 'USDC'
    const perps = perpRows(perpsMeta.universe, perpAssetContext, categories ?? new Map(), tokenName)
    const spots: MarketRow[] = spotAssetContext.flatMap((ctx) => {
      const base = spotKeyToName.get(ctx.coin)
      if (!base) return []
      const price = Number(ctx.midPx ?? ctx.markPx ?? 0)
      const prev = Number(ctx.prevDayPx ?? 0)
      return [
        {
          coin: ctx.coin,
          kind: 'spot' as const,
          // Unit-bridged tokens are named UBTC, UETH…; show them as BTC, ETH like the spot list.
          base: base.replace(/^U/, ''),
          quote: spotKeyToBaseName.get(ctx.coin) ?? 'USDC',
          dex: '',
          href: `/spot/${base}`,
          price,
          change24hPct: prev > 0 && price > 0 ? ((price - prev) / prev) * 100 : null,
          funding8h: null,
          volume: Number(ctx.dayNtlVlm ?? 0),
          openInterest: 0,
          maxLeverage: null,
          category: 'crypto' as const
        }
      ]
    })
    return [...perps, ...spots]
  }, [
    perpsMeta,
    perpAssetContext,
    spotAssetContext,
    spotKeyToName,
    spotKeyToBaseName,
    spotMeta,
    categories
  ])

  const favorites = useMemo(
    () => new Set([...perpFavs.favorites, ...spotFavs.favorites]),
    [perpFavs.favorites, spotFavs.favorites]
  )

  const visible = useMemo(() => {
    const filtered = filterMarketRows(rows, { tab, search: searchTerm, strict, favorites })
    if (tab === 'trending' || searchTerm.trim()) return filtered
    const dir = sort.desc ? -1 : 1
    return [...filtered].sort((a, b) => {
      // Favourites first, then the chosen column.
      const fa = favorites.has(a.coin) ? 0 : 1
      const fb = favorites.has(b.coin) ? 0 : 1
      if (fa !== fb) return fa - fb
      const va = a[sort.key] ?? -Infinity
      const vb = b[sort.key] ?? -Infinity
      return (va > vb ? 1 : va < vb ? -1 : 0) * dir
    })
  }, [rows, tab, searchTerm, strict, favorites, sort])

  useEffect(() => setHighlight(0), [tab, searchTerm, strict])

  const parentRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 34,
    overscan: 10
  })

  const toggleFavorite = (row: MarketRow) =>
    row.kind === 'spot' ? spotFavs.toggleFavorite(row.coin) : perpFavs.toggleFavorite(row.coin)

  const open = (row: MarketRow) => {
    router.push(row.href)
    onNavigate()
  }

  // Keyboard: the search input keeps focus, so listen on the document while open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setHighlight((h) => {
          const next = Math.max(
            0,
            Math.min(visible.length - 1, h + (e.key === 'ArrowDown' ? 1 : -1))
          )
          virtualizer.scrollToIndex(next)
          return next
        })
      } else if (e.key === 'Enter' && visible[highlight]) {
        e.preventDefault()
        open(visible[highlight])
      } else if (e.key.toLowerCase() === 's' && (e.metaKey || e.ctrlKey) && visible[highlight]) {
        e.preventDefault()
        toggleFavorite(visible[highlight])
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const SortHeader = ({
    k,
    label,
    className
  }: {
    k: SortKey
    label: string
    className?: string
  }) => (
    <button
      type="button"
      className={cn(
        'flex items-center justify-end gap-0.5 hover:text-white',
        sort.key === k && 'text-white',
        className
      )}
      onClick={() => setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : true }))}
    >
      {label}
      {sort.key === k &&
        (sort.desc ? <IconChevronDown className="size-3" /> : <IconChevronUp className="size-3" />)}
    </button>
  )

  return (
    <div className="flex flex-col gap-2 min-h-0 flex-1" data-testid="market-table">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              data-testid={`market-tab-${t.value}`}
              onClick={() => setTab(t.value)}
              className={cn(
                'px-2 py-1 rounded text-xs font-semibold whitespace-nowrap',
                tab === t.value ? 'bg-primary text-white' : 'text-white/70 hover:text-white'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div
          className="flex items-center rounded bg-white/10 text-xs"
          title="Strict hides markets with no volume or open interest"
        >
          {[true, false].map((v) => (
            <button
              key={String(v)}
              type="button"
              data-testid={`market-strict-${v ? 'on' : 'off'}`}
              onClick={() => setStrict(v)}
              className={cn(
                'px-2 py-1 rounded',
                strict === v ? 'bg-primary text-white' : 'text-white/70'
              )}
            >
              {v ? 'Strict' : 'All'}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_1fr_1fr] gap-2 px-2 text-[11px] text-white/60">
        <span>{'Market'}</span>
        <SortHeader k="price" label="Last" />
        <SortHeader k="change24hPct" label="24h" />
        <SortHeader k="funding8h" label="8h Funding" className="hidden md:flex" />
        <SortHeader k="volume" label="Volume" />
        <SortHeader k="openInterest" label="OI" className="hidden md:flex" />
      </div>
      {visible.length === 0 ? (
        <div
          className="flex-1 flex items-center justify-center text-xs text-white/60"
          data-testid="market-list-empty-state"
        >
          {searchTerm ? `No markets match "${searchTerm}"` : 'No markets here yet'}
        </div>
      ) : (
        <div ref={parentRef} className="flex-1 overflow-y-auto no-scrollbar min-h-0">
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const r = visible[item.index]
              const isFav = favorites.has(r.coin)
              return (
                <div
                  key={r.coin}
                  role="row"
                  data-testid={`market-row-${r.coin}`}
                  onClick={() => open(r)}
                  onMouseEnter={() => setHighlight(item.index)}
                  className={cn(
                    'absolute left-0 w-full grid grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_1fr_1fr] gap-2 px-2 items-center text-xs cursor-pointer rounded',
                    item.index === highlight && 'bg-white/10',
                    r.coin === selectedCoin && 'text-primary'
                  )}
                  style={{ top: item.start, height: item.size }}
                >
                  <span className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      aria-label={isFav ? 'Remove favourite' : 'Add favourite'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleFavorite(r)
                      }}
                    >
                      {isFav ? (
                        <IconStarFilled className="size-3 text-primary" />
                      ) : (
                        <IconStar className="size-3 text-white/40" />
                      )}
                    </button>
                    <span className="font-semibold text-white truncate">
                      {r.kind === 'spot' ? `${r.base}/${r.quote}` : `${r.base}-${r.quote}`}
                    </span>
                    {r.kind === 'spot' ? (
                      <span className="px-1 rounded bg-white/10 text-[10px] text-white/70">
                        {'SPOT'}
                      </span>
                    ) : (
                      r.maxLeverage && (
                        <span className="px-1 rounded bg-green/15 text-[10px] text-green">{`${r.maxLeverage}x`}</span>
                      )
                    )}
                    {r.dex && (
                      <span className="px-1 rounded bg-primary/15 text-[10px] text-primary">
                        {r.dex}
                      </span>
                    )}
                  </span>
                  <span className="text-end text-white">{fmtPx(r.price)}</span>
                  <span
                    className={cn(
                      'text-end',
                      r.change24hPct === null
                        ? 'text-white/50'
                        : r.change24hPct >= 0
                          ? 'text-green'
                          : 'text-red'
                    )}
                  >
                    {r.change24hPct === null
                      ? '--'
                      : `${r.change24hPct >= 0 ? '+' : ''}${r.change24hPct.toFixed(2)}%`}
                  </span>
                  <span className="text-end text-white/80 hidden md:block">
                    {r.funding8h === null ? '--' : `${(r.funding8h * 100).toFixed(4)}%`}
                  </span>
                  <span className="text-end text-white/80">{fmtUsd(r.volume)}</span>
                  <span className="text-end text-white/80 hidden md:block">
                    {r.kind === 'spot' ? '--' : fmtUsd(r.openInterest)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <div className="hidden md:flex gap-3 px-2 text-[10px] text-white/40">
        <span>{'⌘K open'}</span>
        <span>{'↑↓ navigate'}</span>
        <span>{'Enter select'}</span>
        <span>{'⌘S favourite'}</span>
        <span>{'Esc close'}</span>
      </div>
    </div>
  )
}

export default MarketTable
