'use client'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount, useHasTradingAccount } from '@/hooks/useTradingAccount'
import { useSpotMeta } from '@/hooks/useSpotMeta'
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
import { formatTimestamp } from '@/utils/format'
import { earnRows, healthLabel, totalUsd, type EarnOperation, type EarnRow } from '@/utils/earn'
import EarnActionModal from './EarnActionModal'

const pct = (n: number) => `${(n * 100).toFixed(2)}%`
const usd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const amt = (n: number, d: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: Math.min(d, 6) })

type Tab = 'markets' | 'interest' | 'history'

/** Hyperliquid Earn: supply quote assets for yield, or collateral to borrow against. */
const EarnPage = () => {
  const { sdkInfoClient, spotState, ledgerUpdates } = useHyperliquidStore(
    useShallow((s) => ({
      sdkInfoClient: s.sdkInfoClient,
      spotState: s.spotState,
      ledgerUpdates: s.ledgerUpdates
    }))
  )
  const hasAccount = useHasTradingAccount()
  const { address } = useTradingAccount()
  const { data: spotMeta } = useSpotMeta()
  const [tab, setTab] = useState<Tab>('markets')
  const [action, setAction] = useState<{ op: EarnOperation; row: EarnRow } | null>(null)

  const { data: reserves } = useQuery({
    queryKey: ['earnReserves'],
    enabled: !!sdkInfoClient,
    refetchInterval: 30_000,
    queryFn: () => sdkInfoClient!.allBorrowLendReserveStates()
  })
  const { data: userState } = useQuery({
    queryKey: ['earnUserState', address],
    enabled: !!sdkInfoClient && !!address,
    refetchInterval: 15_000,
    queryFn: () => sdkInfoClient!.borrowLendUserState({ user: address as `0x${string}` })
  })
  const { data: interest } = useQuery({
    queryKey: ['earnInterest', address],
    enabled: !!sdkInfoClient && !!address && tab === 'interest',
    queryFn: () =>
      sdkInfoClient!.userBorrowLendInterest({
        user: address as `0x${string}`,
        startTime: Date.now() - 30 * 86_400_000
      })
  })

  const { supply, borrow } = useMemo(
    () => earnRows(reserves ?? [], userState?.tokenToState ?? [], spotMeta?.tokens ?? []),
    [reserves, userState, spotMeta]
  )
  const free = (token: number) => {
    const b = spotState.balances.find((x) => 'token' in x && x.token === token)
    return b ? Math.max(0, Number(b.total) - Number(b.hold)) : 0
  }
  const history = useMemo(
    () => ledgerUpdates.filter((u) => (u.delta as { type: string }).type === 'borrowLend'),
    [ledgerUpdates]
  )

  const stat = (label: string, value: string, testid: string) => (
    <div className="flex flex-col gap-1 rounded-md bg-secondary p-4 flex-1 min-w-40">
      <span className="text-xs text-white/60">{label}</span>
      <span className="text-lg text-white font-semibold" data-testid={testid}>
        {value}
      </span>
    </div>
  )

  const actions = (row: EarnRow, ops: EarnOperation[]) => (
    <div className="flex justify-end gap-2">
      {ops.map((op) => (
        <Button
          key={op}
          size="sm"
          variant={op === 'supply' || op === 'borrow' ? 'default' : 'outline'}
          className="h-7 text-xs"
          disabled={
            !hasAccount ||
            (op === 'withdraw' && row.supplied <= 0) ||
            (op === 'repay' && row.borrowed <= 0)
          }
          data-testid={`earn-${op}-${row.name}`}
          onClick={() => setAction({ op, row })}
        >
          {op[0].toUpperCase() + op.slice(1)}
        </Button>
      ))}
    </div>
  )

  return (
    <div className="flex flex-col gap-4 w-full">
      <div>
        <h1 className="text-2xl text-white font-semibold">{'Earn'}</h1>
        <p className="text-sm text-white/60 max-w-3xl">
          {
            'Supply quote assets like USDC or USDT to earn interest, or supply assets like HYPE as collateral to borrow against. Borrowers pay interest, and collateral stays locked until the borrow is repaid.'
          }
        </p>
      </div>
      <div className="flex gap-2 flex-wrap">
        {stat(
          'Health factor',
          userState ? healthLabel(userState.healthFactor) : '--',
          'earn-health'
        )}
        {stat('Total supplied', usd(totalUsd(supply, 'supplied')), 'earn-total-supplied')}
        {stat('Total borrowed', usd(totalUsd(borrow, 'borrowed')), 'earn-total-borrowed')}
      </div>
      <div className="flex gap-1">
        {(
          [
            ['markets', 'Supply and Borrow'],
            ['interest', 'Interest'],
            ['history', 'Earn Action History']
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            className={cn(
              'px-3 py-1 rounded text-sm',
              tab === t ? 'text-primary bg-white/5' : 'text-white/70'
            )}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'markets' && (
        <>
          <section
            className="rounded-md bg-secondary p-2 overflow-x-auto"
            data-testid="earn-supply-table"
          >
            <h2 className="text-white font-semibold px-2 py-1">{'Supply'}</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    'Asset',
                    'LTV',
                    'APY',
                    'Oracle price',
                    'Your supplied',
                    'Total supplied',
                    ''
                  ].map((h) => (
                    <TableHead key={h} className="text-white/60 text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {supply.map((r) => (
                  <TableRow key={r.token} className="text-xs text-white">
                    <TableCell className="font-semibold">{r.name}</TableCell>
                    <TableCell>{r.ltv === null ? 'N/A' : pct(r.ltv)}</TableCell>
                    <TableCell className={r.supplyApy > 0 ? 'text-green' : ''}>
                      {pct(r.supplyApy)}
                    </TableCell>
                    <TableCell>{usd(r.oraclePx)}</TableCell>
                    <TableCell>{`${amt(r.supplied, r.decimals)} ${r.name}`}</TableCell>
                    <TableCell>{`${amt(r.totalSupplied, r.decimals)} ${r.name}`}</TableCell>
                    <TableCell>{actions(r, ['supply', 'withdraw'])}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
          <section
            className="rounded-md bg-secondary p-2 overflow-x-auto"
            data-testid="earn-borrow-table"
          >
            <h2 className="text-white font-semibold px-2 py-1">{'Borrow'}</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  {['Asset', 'APY', 'Utilization', 'Your borrowed', 'Total borrowed', ''].map(
                    (h) => (
                      <TableHead key={h} className="text-white/60 text-xs">
                        {h}
                      </TableHead>
                    )
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {borrow.map((r) => (
                  <TableRow key={r.token} className="text-xs text-white">
                    <TableCell className="font-semibold">{r.name}</TableCell>
                    <TableCell className="text-red">{pct(r.borrowApy)}</TableCell>
                    <TableCell>{pct(r.utilization)}</TableCell>
                    <TableCell>{`${amt(r.borrowed, r.decimals)} ${r.name}`}</TableCell>
                    <TableCell>{`${amt(r.totalBorrowed, r.decimals)} ${r.name}`}</TableCell>
                    <TableCell>{actions(r, ['borrow', 'repay'])}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </>
      )}

      {tab === 'interest' && (
        <section className="rounded-md bg-secondary p-2 overflow-x-auto">
          {!interest || interest.length === 0 ? (
            <p className="text-sm text-white/60 p-6 text-center">
              {'No interest earned or paid in the last 30 days.'}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {['Time', 'Asset', 'Earned', 'Paid'].map((h) => (
                    <TableHead key={h} className="text-white/60 text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {interest.map((r) => (
                  <TableRow key={`${r.time}-${r.token}`} className="text-xs text-white">
                    <TableCell>{formatTimestamp(r.time)}</TableCell>
                    <TableCell>{r.token}</TableCell>
                    <TableCell className="text-green">{r.supply}</TableCell>
                    <TableCell className="text-red">{r.borrow}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {tab === 'history' && (
        <section className="rounded-md bg-secondary p-2 overflow-x-auto" data-testid="earn-history">
          {history.length === 0 ? (
            <p className="text-sm text-white/60 p-6 text-center">{'No Earn actions yet.'}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {['Time', 'Action', 'Asset', 'Amount', 'Interest'].map((h) => (
                    <TableHead key={h} className="text-white/60 text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((u) => {
                  const d = u.delta as {
                    operation: string
                    token: string
                    amount: string
                    interestAmount: string
                  }
                  return (
                    <TableRow key={u.hash + u.time} className="text-xs text-white">
                      <TableCell>{formatTimestamp(u.time)}</TableCell>
                      <TableCell className="capitalize">{d.operation}</TableCell>
                      <TableCell>{d.token}</TableCell>
                      <TableCell>{d.amount}</TableCell>
                      <TableCell>{d.interestAmount}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      <EarnActionModal
        op={action?.op ?? null}
        row={
          action
            ? ([...supply, ...borrow].find((r) => r.token === action.row.token) ?? action.row)
            : null
        }
        walletBalance={action ? free(action.row.token) : 0}
        onClose={() => setAction(null)}
      />
    </div>
  )
}

export default EarnPage
