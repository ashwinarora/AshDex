import type { PerpUniverseEntry } from '@/utils/hip3'

/** One row of the unified market selector (perps, HIP-3 perps and spot). */
export type MarketRow = {
  /** Stable id: the coin (`BTC`, `xyz:TSLA`, `@107`). */
  coin: string
  kind: 'perp' | 'spot'
  /** Base symbol shown to the user (`BTC`, `TSLA`, `HYPE`). */
  base: string
  quote: string
  /** HIP-3 dex (or '' for the main dex / spot). */
  dex: string
  href: string
  price: number
  change24hPct: number | null
  /** Hourly funding rate × 8, perps only. */
  funding8h: number | null
  volume: number
  openInterest: number
  maxLeverage: number | null
  category: MarketCategory
}

export type MarketCategory = 'crypto' | 'tradfi'
export type MarketTab =
  | 'all'
  | 'perps'
  | 'spot'
  | 'crypto'
  | 'tradfi'
  | 'hip3'
  | 'trending'
  | 'favorites'

const TRADFI = new Set([
  'stocks',
  'stock',
  'equities',
  'equity',
  'indices',
  'commodities',
  'fx',
  'rates',
  'preipo'
])

/** `perpCategories` labels (free text set by deployers) → crypto / tradfi. */
export const categoryOf = (label: string | undefined): MarketCategory =>
  label && TRADFI.has(label.toLowerCase()) ? 'tradfi' : 'crypto'

type PerpCtx = {
  midPx?: string | null
  markPx?: string
  prevDayPx?: string
  dayNtlVlm?: string
  openInterest?: string
  funding?: string
}

export function perpRows(
  universe: PerpUniverseEntry[],
  ctxs: (PerpCtx | undefined)[],
  categories: Map<string, string>,
  collateralName: (tokenIndex: number) => string
): MarketRow[] {
  const rows: MarketRow[] = []
  universe.forEach((u, i) => {
    if (u.isDelisted) return
    const ctx = ctxs[i]
    const price = Number(ctx?.midPx ?? ctx?.markPx ?? 0)
    const prev = Number(ctx?.prevDayPx ?? 0)
    const dex = u.dex ?? ''
    const base = dex ? u.name.slice(dex.length + 1) : u.name
    rows.push({
      coin: u.name,
      kind: 'perp',
      base,
      quote: collateralName(u.collateralToken ?? 0),
      dex,
      href: `/${u.name}`,
      price,
      change24hPct: prev > 0 && price > 0 ? ((price - prev) / prev) * 100 : null,
      funding8h: ctx?.funding !== undefined ? Number(ctx.funding) * 8 : null,
      volume: Number(ctx?.dayNtlVlm ?? 0),
      openInterest: Number(ctx?.openInterest ?? 0) * price,
      maxLeverage: u.maxLeverage ?? null,
      category: categoryOf(categories.get(u.name))
    })
  })
  return rows
}

/** A market with no trading activity and no price ("Strict" hides these). */
export const isDeadMarket = (r: MarketRow) => !(r.volume > 0) && !(r.openInterest > 0)

export function filterMarketRows(
  rows: MarketRow[],
  {
    tab,
    search,
    strict,
    favorites
  }: { tab: MarketTab; search: string; strict: boolean; favorites: Set<string> }
): MarketRow[] {
  const term = search.trim().toLowerCase()
  let out = rows.filter((r) => {
    if (strict && isDeadMarket(r)) return false
    if (term) {
      const hay =
        `${r.base} ${r.base}-${r.quote} ${r.base}/${r.quote} ${r.dex} ${r.coin}`.toLowerCase()
      if (!hay.includes(term)) return false
    }
    switch (tab) {
      case 'perps':
        return r.kind === 'perp'
      case 'spot':
        return r.kind === 'spot'
      case 'crypto':
        return r.category === 'crypto'
      case 'tradfi':
        return r.category === 'tradfi'
      case 'hip3':
        return r.kind === 'perp' && r.dex !== ''
      case 'favorites':
        return favorites.has(r.coin)
      default:
        return true
    }
  })
  if (tab === 'trending') {
    // Biggest movers among markets with real volume.
    out = out
      .filter((r) => r.change24hPct !== null && r.volume > 0)
      .sort((a, b) => Math.abs(b.change24hPct!) - Math.abs(a.change24hPct!))
      .slice(0, 50)
  }
  // Exact symbol matches first when searching, then by volume.
  if (term) {
    out = [...out].sort((a, b) => {
      const ea = a.base.toLowerCase() === term ? 0 : 1
      const eb = b.base.toLowerCase() === term ? 0 : 1
      return ea - eb || b.volume - a.volume
    })
  }
  return out
}
