'use client'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isTestnet } from '@/utils/constants'
import { useTradingAccount } from '@/hooks/useTradingAccount'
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
  compactLeaderboard,
  rankLeaderboard,
  type LeaderMetric,
  type LeaderWindow
} from '@/utils/leaderboard'

// Hyperliquid's public stats feed (CORS-open); tens of MB, so it's compacted on arrival.
const FEED = `https://stats-data.hyperliquid.xyz/${isTestnet ? 'Testnet' : 'Mainnet'}/leaderboard`
const SHOWN = 100
// Tiny accounts post absurd ROI; Hyperliquid's ROI board leaves them out too.
const MIN_ROI_ACCOUNT = 100_000

const money = (n: number) =>
  `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

/** Top traders by PnL, ROI or volume over a window, with your own rank. */
const LeaderboardPage = () => {
  const { address } = useTradingAccount()
  const [period, setPeriod] = useState<LeaderWindow>('month')
  const [metric, setMetric] = useState<LeaderMetric>('pnl')
  const [search, setSearch] = useState('')
  const { data, isLoading, error } = useQuery({
    queryKey: ['leaderboard'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const res = await fetch(FEED)
      if (!res.ok) throw new Error(`Leaderboard unavailable (${res.status})`)
      return compactLeaderboard(await res.json())
    }
  })
  const ranked = useMemo(
    () =>
      rankLeaderboard(data ?? [], {
        window: period,
        metric,
        minAccountValue: metric === 'roi' ? MIN_ROI_ACCOUNT : 0
      }),
    [data, period, metric]
  )
  const q = search.trim().toLowerCase()
  const visible = q
    ? ranked
        .filter((r) => r.address.includes(q) || (r.name ?? '').toLowerCase().includes(q))
        .slice(0, SHOWN)
    : ranked.slice(0, SHOWN)
  const me = address ? ranked.find((r) => r.address === address.toLowerCase()) : undefined

  const toggle = <T extends string>(value: T, current: T, set: (v: T) => void, label: string) => (
    <button
      key={value}
      type="button"
      className={cn(
        'px-2 py-1 rounded text-xs',
        current === value ? 'bg-primary text-white' : 'text-white/70'
      )}
      onClick={() => set(value)}
      data-testid={`leaderboard-${value}`}
    >
      {label}
    </button>
  )

  return (
    <div className="flex flex-col gap-4 w-full">
      <div>
        <h1 className="text-2xl text-white font-semibold">{'Leaderboard'}</h1>
        <p className="text-sm text-white/60">
          {"Hyperliquid's public trader rankings, refreshed by Hyperliquid every few minutes."}
        </p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="flex rounded bg-white/10">
          {(['day', 'week', 'month', 'allTime'] as LeaderWindow[]).map((w) =>
            toggle(
              w,
              period,
              setPeriod,
              w === 'allTime' ? 'All time' : w[0].toUpperCase() + w.slice(1)
            )
          )}
        </span>
        <span className="flex rounded bg-white/10">
          {(['pnl', 'roi', 'vlm'] as LeaderMetric[]).map((m) =>
            toggle(m, metric, setMetric, m === 'pnl' ? 'PnL' : m === 'roi' ? 'ROI' : 'Volume')
          )}
        </span>
        <Input
          className="max-w-xs text-sm"
          placeholder="Search address or name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {me && (
        <p className="text-sm text-white" data-testid="leaderboard-me">
          {`You are #${me.rank.toLocaleString('en-US')} of ${ranked.length.toLocaleString('en-US')} by ${metric === 'vlm' ? 'volume' : metric.toUpperCase()} (${period === 'allTime' ? 'all time' : period}).`}
        </p>
      )}
      <section className="rounded-md bg-secondary p-2 overflow-x-auto" data-testid="leaderboard">
        {isLoading ? (
          <p className="text-sm text-white/60 p-6">
            {'Loading the leaderboard (a large download)…'}
          </p>
        ) : error ? (
          <p className="text-sm text-red p-6">{(error as Error).message}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['Rank', 'Trader', 'Account value', 'PnL', 'ROI', 'Volume'].map((h) => (
                  <TableHead key={h} className="text-white/60 text-xs">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => {
                const [pnl, roi, vlm] = r.w[period]
                return (
                  <TableRow
                    key={r.address}
                    className={cn(
                      'text-xs text-white',
                      r.address === address?.toLowerCase() && 'bg-primary/10'
                    )}
                  >
                    <TableCell>{r.rank}</TableCell>
                    <TableCell>
                      {r.name ?? short(r.address)}
                      {r.name && <span className="ml-2 text-white/40">{short(r.address)}</span>}
                    </TableCell>
                    <TableCell>{money(r.accountValue)}</TableCell>
                    <TableCell className={pnl >= 0 ? 'text-green' : 'text-red'}>
                      {money(pnl)}
                    </TableCell>
                    <TableCell
                      className={roi >= 0 ? 'text-green' : 'text-red'}
                    >{`${(roi * 100).toFixed(2)}%`}</TableCell>
                    <TableCell>{money(vlm)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  )
}

export default LeaderboardPage
