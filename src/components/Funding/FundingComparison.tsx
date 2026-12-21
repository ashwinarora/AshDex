'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import {
  formatRate,
  fundingRows,
  UNIT_HOURS,
  type FundingUnit,
  type PredictedFundings
} from '@/utils/fundingCompare'

type Sort = 'arb' | 'hl' | 'coin'

const tone = (v: number | null) =>
  v === null ? 'text-white/40' : v >= 0 ? 'text-green' : 'text-red'

/** Predicted funding on Hyperliquid next to Binance and Bybit, with the widest gap per coin. */
const FundingComparison = () => {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const [unit, setUnit] = useState<FundingUnit>('8h')
  const [sort, setSort] = useState<Sort>('arb')
  const [search, setSearch] = useState('')
  const { data, isLoading } = useQuery({
    queryKey: ['predictedFundings'],
    enabled: !!sdkInfoClient,
    refetchInterval: 60_000,
    queryFn: async () => (await sdkInfoClient!.predictedFundings()) as unknown as PredictedFundings
  })
  const rows = useMemo(() => {
    const q = search.trim().toUpperCase()
    return fundingRows(data ?? [])
      .filter((r) => !q || r.coin.toUpperCase().includes(q))
      .sort((a, b) =>
        sort === 'coin'
          ? a.coin.localeCompare(b.coin)
          : sort === 'hl'
            ? Math.abs(b.hl ?? 0) - Math.abs(a.hl ?? 0)
            : (b.arb?.perHour ?? -1) - (a.arb?.perHour ?? -1)
      )
  }, [data, search, sort])

  const head = (label: string, k?: Sort) => (
    <TableHead className="text-white/60 text-xs">
      {k ? (
        <button
          type="button"
          className={cn('hover:text-white', sort === k && 'text-white')}
          onClick={() => setSort(k)}
        >
          {label}
          {sort === k ? ' ↓' : ''}
        </button>
      ) : (
        label
      )}
    </TableHead>
  )

  return (
    <div className="flex flex-col gap-4 w-full">
      <div>
        <h1 className="text-2xl text-white font-semibold">{'Funding comparison'}</h1>
        <p className="text-sm text-white/60 max-w-3xl">
          {`Predicted funding on Hyperliquid, Binance and Bybit, all converted to the same period. The gap column shows the widest difference and which side to take on Hyperliquid to collect it (before fees, price risk and the venues' different payment times).`}
        </p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          className="max-w-xs text-sm"
          placeholder="Search coin"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span className="flex items-center rounded bg-white/10 text-xs">
          {(Object.keys(UNIT_HOURS) as FundingUnit[]).map((u) => (
            <button
              key={u}
              type="button"
              data-testid={`funding-compare-unit-${u}`}
              onClick={() => setUnit(u)}
              className={cn(
                'px-2 py-1 rounded',
                unit === u ? 'bg-primary text-white' : 'text-white/70'
              )}
            >
              {u}
            </button>
          ))}
        </span>
      </div>
      <section
        className="rounded-md bg-secondary p-2 overflow-x-auto"
        data-testid="funding-compare"
      >
        {isLoading ? (
          <p className="text-sm text-white/60 p-6">{'Loading…'}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {head('Coin', 'coin')}
                {head('Hyperliquid', 'hl')}
                {head('Binance')}
                {head('Bybit')}
                {head('Widest gap', 'arb')}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.coin} className="text-xs text-white">
                  <TableCell>
                    <Link
                      href={`/${encodeURIComponent(r.coin)}`}
                      className="font-semibold hover:text-primary"
                    >
                      {r.coin}
                    </Link>
                  </TableCell>
                  <TableCell className={tone(r.hl)}>{formatRate(r.hl, unit)}</TableCell>
                  <TableCell className={tone(r.binance)}>{formatRate(r.binance, unit)}</TableCell>
                  <TableCell className={tone(r.bybit)}>{formatRate(r.bybit, unit)}</TableCell>
                  <TableCell>
                    {r.arb ? (
                      <span>
                        <span className="text-white font-semibold">
                          {formatRate(r.arb.perHour, unit)}
                        </span>
                        <span className="text-white/50">{` · ${r.arb.longHl ? 'Long' : 'Short'} HL, ${r.arb.longHl ? 'short' : 'long'} ${r.arb.venue}`}</span>
                      </span>
                    ) : (
                      <span className="text-white/40">{'--'}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  )
}

export default FundingComparison
