'use client'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useHasTradingAccount, useTradingAccount } from '@/hooks/useTradingAccount'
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
import {
  stakingHistoryLabel,
  validatorRows,
  type StakingAction,
  type ValidatorRow
} from '@/utils/staking'
import StakingActionModal from './StakingActionModal'

const hype = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} HYPE`
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
type Tab = 'validators' | 'rewards' | 'history'

/** HYPE staking: move HYPE between spot and staking, delegate to validators, see rewards. */
const StakingPage = () => {
  const { sdkInfoClient, spotState } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient, spotState: s.spotState }))
  )
  const hasAccount = useHasTradingAccount()
  const { address } = useTradingAccount()
  const user = address as `0x${string}` | undefined
  const [tab, setTab] = useState<Tab>('validators')
  const [showInactive, setShowInactive] = useState(false)
  const [action, setAction] = useState<{ kind: StakingAction; row?: ValidatorRow } | null>(null)

  const { data: validators } = useQuery({
    queryKey: ['staking', 'validators'],
    enabled: !!sdkInfoClient,
    staleTime: 60_000,
    queryFn: () => sdkInfoClient!.validatorSummaries()
  })
  const { data: summary } = useQuery({
    queryKey: ['staking', 'summary', user],
    enabled: !!sdkInfoClient && !!user,
    refetchInterval: 30_000,
    queryFn: () => sdkInfoClient!.delegatorSummary({ user: user! })
  })
  const { data: delegations } = useQuery({
    queryKey: ['staking', 'delegations', user],
    enabled: !!sdkInfoClient && !!user,
    refetchInterval: 30_000,
    queryFn: () => sdkInfoClient!.delegations({ user: user! })
  })
  const { data: rewards } = useQuery({
    queryKey: ['staking', 'rewards', user],
    enabled: !!sdkInfoClient && !!user && tab === 'rewards',
    queryFn: () => sdkInfoClient!.delegatorRewards({ user: user! })
  })
  const { data: history } = useQuery({
    queryKey: ['staking', 'history', user],
    enabled: !!sdkInfoClient && !!user && tab === 'history',
    queryFn: () => sdkInfoClient!.delegatorHistory({ user: user! })
  })

  const rows = useMemo(
    () =>
      validatorRows(validators ?? [], delegations ?? []).filter(
        (r) => showInactive || r.status === 'Active' || r.yourStake > 0
      ),
    [validators, delegations, showInactive]
  )
  const validatorName = (addr: string) =>
    validators?.find((v) => v.validator.toLowerCase() === addr.toLowerCase())?.name ?? short(addr)
  const spotHype = (() => {
    const b = spotState.balances.find((x) => x.coin === 'HYPE')
    return b ? Math.max(0, Number(b.total) - Number(b.hold)) : 0
  })()
  const delegated = Number(summary?.delegated ?? 0)
  const undelegated = Number(summary?.undelegated ?? 0)

  const stat = (label: string, value: string, testid: string) => (
    <div className="flex flex-col gap-1 rounded-md bg-secondary p-3 flex-1 min-w-36">
      <span className="text-xs text-white/60">{label}</span>
      <span className="text-base text-white font-semibold" data-testid={testid}>
        {value}
      </span>
    </div>
  )

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl text-white font-semibold">{'Staking'}</h1>
          <p className="text-sm text-white/60 max-w-3xl">
            {
              'Stake HYPE with validators that secure Hyperliquid and earn rewards. Moving HYPE back to spot goes through an unstaking queue (7 days on mainnet).'
            }
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            disabled={!hasAccount}
            onClick={() => setAction({ kind: 'toStaking' })}
            data-testid="staking-to-staking"
          >
            {'Spot → Staking'}
          </Button>
          <Button
            variant="outline"
            disabled={!hasAccount || undelegated <= 0}
            onClick={() => setAction({ kind: 'toSpot' })}
          >
            {'Staking → Spot'}
          </Button>
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        {stat('Spot HYPE', hype(spotHype), 'staking-spot')}
        {stat('Delegated', hype(delegated), 'staking-delegated')}
        {stat('Undelegated (ready to delegate)', hype(undelegated), 'staking-undelegated')}
        {stat(
          'Unstaking',
          summary && summary.nPendingWithdrawals > 0
            ? `${hype(Number(summary.totalPendingWithdrawal))} (${summary.nPendingWithdrawals})`
            : '--',
          'staking-pending'
        )}
      </div>
      <div className="flex gap-1 items-center">
        {(
          [
            ['validators', 'Validators'],
            ['rewards', 'Rewards'],
            ['history', 'History']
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
        {tab === 'validators' && (
          <label className="ml-auto flex items-center gap-2 text-xs text-white/70">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            {'Show jailed and inactive'}
          </label>
        )}
      </div>

      {tab === 'validators' && (
        <section
          className="rounded-md bg-secondary p-2 overflow-x-auto"
          data-testid="staking-validators"
        >
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  'Validator',
                  'Total stake',
                  'APR (7d)',
                  'Uptime (7d)',
                  'Commission',
                  'Status',
                  'Your stake',
                  ''
                ].map((h) => (
                  <TableHead key={h} className="text-white/60 text-xs">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.address} className="text-xs text-white">
                  <TableCell>
                    <span className="font-semibold">{r.name}</span>
                    <span className="block text-white/40">{short(r.address)}</span>
                  </TableCell>
                  <TableCell>{hype(r.stake)}</TableCell>
                  <TableCell className="text-green">{`${(r.apr * 100).toFixed(2)}%`}</TableCell>
                  <TableCell>{`${(r.uptime * 100).toFixed(1)}%`}</TableCell>
                  <TableCell>{`${(r.commission * 100).toFixed(0)}%`}</TableCell>
                  <TableCell className={r.status === 'Active' ? 'text-green' : 'text-red'}>
                    {r.status}
                  </TableCell>
                  <TableCell>{r.yourStake > 0 ? hype(r.yourStake) : '--'}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        className="h-7 text-xs"
                        disabled={!hasAccount || undelegated <= 0 || r.status !== 'Active'}
                        onClick={() => setAction({ kind: 'delegate', row: r })}
                        data-testid={`staking-delegate-${r.address}`}
                      >
                        {'Delegate'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={!hasAccount || r.yourStake <= 0}
                        onClick={() => setAction({ kind: 'undelegate', row: r })}
                      >
                        {'Undelegate'}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}

      {tab === 'rewards' && (
        <section className="rounded-md bg-secondary p-2 overflow-x-auto">
          {!rewards || rewards.length === 0 ? (
            <p className="text-sm text-white/60 p-6 text-center">{'No staking rewards yet.'}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {['Time', 'Source', 'Amount'].map((h) => (
                    <TableHead key={h} className="text-white/60 text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rewards.map((r) => (
                  <TableRow key={`${r.time}-${r.source}`} className="text-xs text-white">
                    <TableCell>{formatTimestamp(r.time)}</TableCell>
                    <TableCell className="capitalize">{r.source}</TableCell>
                    <TableCell className="text-green">{`${r.totalAmount} HYPE`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {tab === 'history' && (
        <section className="rounded-md bg-secondary p-2 overflow-x-auto">
          {!history || history.length === 0 ? (
            <p className="text-sm text-white/60 p-6 text-center">{'No staking actions yet.'}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {['Time', 'Action'].map((h) => (
                    <TableHead key={h} className="text-white/60 text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((h) => (
                  <TableRow key={h.hash} className="text-xs text-white">
                    <TableCell>{formatTimestamp(h.time)}</TableCell>
                    <TableCell colSpan={2}>
                      {stakingHistoryLabel(h.delta as Record<string, unknown>, (addr) =>
                        validatorName(addr)
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      <StakingActionModal
        action={action?.kind ?? null}
        validator={action?.row ? { address: action.row.address, name: action.row.name } : undefined}
        available={
          action?.kind === 'toStaking'
            ? spotHype
            : action?.kind === 'undelegate'
              ? (action.row?.yourStake ?? 0)
              : undelegated
        }
        lockedUntil={action?.row?.lockedUntil}
        onClose={() => setAction(null)}
      />
    </div>
  )
}

export default StakingPage
