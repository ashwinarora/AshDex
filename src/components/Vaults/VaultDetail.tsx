'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { createChart, AreaSeries, type UTCTimestamp } from 'lightweight-charts'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useHasTradingAccount, useTradingAccount } from '@/hooks/useTradingAccount'
import { usePerpTradingAccount } from '@/hooks/usePerpTradingAccount'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import PerpCoinLabel from '@/components/Trading/PerpCoinLabel'
import VaultTransferModal from './VaultTransferModal'

const PERIODS = ['day', 'week', 'month', 'allTime'] as const
type Period = (typeof PERIODS)[number]
const usd = (v: string | number) => {
  const n = Number(v)
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const short = (a: string) => (a.startsWith('0x') ? `${a.slice(0, 6)}…${a.slice(-4)}` : a)

/** One vault: performance, your stake, positions, depositors, deposit / withdraw. */
const VaultDetail = ({ address }: { address: `0x${string}` }) => {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  // Unified accounts keep collateral in spot USDC, so perps `withdrawable` alone reads 0.
  const { withdrawable } = usePerpTradingAccount()
  const hasAccount = useHasTradingAccount()
  const { address: user } = useTradingAccount()
  const [period, setPeriod] = useState<Period>('month')
  const [metric, setMetric] = useState<'accountValueHistory' | 'pnlHistory'>('accountValueHistory')
  const [transfer, setTransfer] = useState<'deposit' | 'withdraw' | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)

  const {
    data: vault,
    isLoading,
    error
  } = useQuery({
    queryKey: ['vaultDetails', address, user],
    enabled: !!sdkInfoClient,
    refetchInterval: 30_000,
    queryFn: () =>
      sdkInfoClient!.vaultDetails({
        vaultAddress: address,
        ...(user ? { user: user as `0x${string}` } : {})
      })
  })
  const { data: state } = useQuery({
    queryKey: ['vaultPositions', address],
    enabled: !!sdkInfoClient,
    refetchInterval: 30_000,
    queryFn: () => sdkInfoClient!.clearinghouseState({ user: address })
  })

  const series = useMemo(() => {
    const p = vault?.portfolio.find(([k]) => k === period)?.[1]
    return (p?.[metric] ?? []).map(([t, v]) => ({
      time: Math.floor(Number(t) / 1000) as UTCTimestamp,
      value: Number(v)
    }))
  }, [vault, period, metric])

  useEffect(() => {
    const el = chartRef.current
    if (!el || series.length === 0) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: '#0f1216' }, textColor: '#8b929e' },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.05)' },
        horzLines: { color: 'rgba(255,255,255,0.05)' }
      },
      timeScale: { timeVisible: period === 'day', borderColor: '#232830' },
      rightPriceScale: { borderColor: '#232830' }
    })
    const up = series[series.length - 1].value >= series[0].value
    const s = chart.addSeries(AreaSeries, {
      lineColor: up ? '#10b981' : '#f43f5e',
      topColor: up ? 'rgba(16,185,129,0.3)' : 'rgba(244,63,94,0.3)',
      bottomColor: 'rgba(0,0,0,0)',
      lineWidth: 2
    })
    // Deduplicate equal timestamps (lightweight-charts needs strictly increasing time).
    const seen = new Map<number, number>()
    series.forEach((p) => seen.set(p.time, p.value))
    s.setData(
      [...seen.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([time, value]) => ({ time: time as UTCTimestamp, value }))
    )
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [series, period])

  if (isLoading) return <p className="text-sm text-white/60 p-6">{'Loading vault…'}</p>
  if (error || !vault)
    return <p className="text-sm text-red p-6">{'This vault could not be loaded.'}</p>

  const tvl = Number(
    vault.portfolio.find(([k]) => k === 'day')?.[1].accountValueHistory.at(-1)?.[1] ?? 0
  )
  const isProtocol = vault.relationship.type === 'parent'
  const me = vault.followerState
  const positions = state?.assetPositions ?? []
  const followers = [...vault.followers]
    .sort((a, b) => Number(b.vaultEquity) - Number(a.vaultEquity))
    .slice(0, 25)
  const stat = (label: string, value: string, cls = 'text-white') => (
    <div className="flex flex-col gap-1 rounded-md bg-secondary p-3 flex-1 min-w-36">
      <span className="text-xs text-white/60">{label}</span>
      <span className={cn('text-base font-semibold', cls)}>{value}</span>
    </div>
  )

  return (
    <div className="flex flex-col gap-4 w-full" data-testid="vault-detail">
      <Link href="/vaults" className="text-xs text-white/60 hover:text-white">
        {'← All vaults'}
      </Link>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="max-w-3xl">
          <h1 className="text-2xl text-white font-semibold">{vault.name}</h1>
          <p className="text-xs text-white/50">{`Leader ${short(vault.leader)} · ${address}`}</p>
          {vault.description && (
            <p className="text-sm text-white/70 mt-2 whitespace-pre-line">{vault.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            disabled={!hasAccount || !vault.allowDeposits || vault.isClosed}
            onClick={() => setTransfer('deposit')}
            data-testid="vault-deposit"
          >
            {'Deposit'}
          </Button>
          <Button
            variant="outline"
            disabled={!hasAccount || !me || Number(me.vaultEquity) <= 0}
            onClick={() => setTransfer('withdraw')}
            data-testid="vault-withdraw"
          >
            {'Withdraw'}
          </Button>
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        {stat('TVL', usd(tvl))}
        {stat(
          'APR',
          `${(vault.apr * 100).toFixed(2)}%`,
          vault.apr >= 0 ? 'text-green' : 'text-red'
        )}
        {stat('Leader profit share', `${(vault.leaderCommission * 100).toFixed(0)}%`)}
        {stat('Your deposit', me ? usd(me.vaultEquity) : '--')}
        {stat(
          'Your PnL',
          me ? usd(me.allTimePnl) : '--',
          me && Number(me.allTimePnl) < 0 ? 'text-red' : 'text-green'
        )}
        {me &&
          me.lockupUntil > Date.now() &&
          stat('Locked until', new Date(me.lockupUntil).toLocaleString())}
      </div>
      <section className="rounded-md bg-secondary p-2 flex flex-col gap-2">
        <div className="flex items-center gap-2 flex-wrap text-xs">
          {(['accountValueHistory', 'pnlHistory'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={cn(
                'px-2 py-1 rounded',
                metric === m ? 'bg-white/10 text-white' : 'text-white/60'
              )}
              onClick={() => setMetric(m)}
            >
              {m === 'accountValueHistory' ? 'Account value' : 'PnL'}
            </button>
          ))}
          <span className="w-px h-4 bg-white/10" />
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              className={cn(
                'px-2 py-1 rounded',
                period === p ? 'bg-white/10 text-white' : 'text-white/60'
              )}
              onClick={() => setPeriod(p)}
            >
              {p === 'allTime' ? 'All time' : p[0].toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
        <div ref={chartRef} className="h-64 w-full" data-testid="vault-chart" />
      </section>
      <section className="rounded-md bg-secondary p-2 overflow-x-auto">
        <h2 className="text-white font-semibold px-2 py-1">{`Positions (${positions.length})`}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              {['Market', 'Size', 'Value', 'Entry', 'PnL', 'Leverage'].map((h) => (
                <TableHead key={h} className="text-white/60 text-xs">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {positions.map(({ position: p }) => (
              <TableRow key={p.coin} className="text-xs text-white">
                <TableCell>
                  <PerpCoinLabel coin={p.coin} />
                </TableCell>
                <TableCell className={Number(p.szi) >= 0 ? 'text-green' : 'text-red'}>
                  {p.szi}
                </TableCell>
                <TableCell>{usd(p.positionValue)}</TableCell>
                <TableCell>{p.entryPx}</TableCell>
                <TableCell className={Number(p.unrealizedPnl) >= 0 ? 'text-green' : 'text-red'}>
                  {usd(p.unrealizedPnl)}
                </TableCell>
                <TableCell>{`${p.leverage.value}x`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <section className="rounded-md bg-secondary p-2 overflow-x-auto">
        <h2 className="text-white font-semibold px-2 py-1">{`Depositors (${vault.followers.length})`}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              {['Depositor', 'Equity', 'All-time PnL', 'Days'].map((h) => (
                <TableHead key={h} className="text-white/60 text-xs">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {followers.map((f) => (
              <TableRow key={f.user} className="text-xs text-white">
                <TableCell>{short(f.user)}</TableCell>
                <TableCell>{usd(f.vaultEquity)}</TableCell>
                <TableCell className={Number(f.allTimePnl) >= 0 ? 'text-green' : 'text-red'}>
                  {usd(f.allTimePnl)}
                </TableCell>
                <TableCell>{f.daysFollowing}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <VaultTransferModal
        kind={transfer}
        vault={{ address, name: vault.name }}
        available={
          transfer === 'withdraw'
            ? Number(vault.maxWithdrawable ?? me?.vaultEquity ?? 0)
            : withdrawable
        }
        lockupDays={isProtocol ? 4 : 1}
        lockupUntil={me?.lockupUntil}
        onClose={() => setTransfer(null)}
      />
    </div>
  )
}

export default VaultDetail
