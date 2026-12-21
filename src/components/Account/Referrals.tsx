'use client'
import { useState } from 'react'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { toastSdkError } from '@/lib/toastSdkError'
import { formatTimestamp } from '@/utils/format'

const usd = (v: string | number) =>
  `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Referrals: who referred you, your own code, referred traders, rewards. */
const Referrals = () => {
  const { sdkInfoClient, client } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient, client: s.sdkL1ActionClient }))
  )
  const { address } = useTradingAccount()
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: ref } = useQuery({
    queryKey: ['referral', address],
    enabled: !!sdkInfoClient && !!address,
    queryFn: () => sdkInfoClient!.referral({ user: address as `0x${string}` })
  })
  if (!ref) return <p className="text-sm text-white/60 p-6">{'Loading…'}</p>

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (!client) return toast.error('Enable trading to sign this')
    setBusy(true)
    const toastId = toast.loading(`${label}…`)
    try {
      await fn()
      toast.success(`${label}: done`, { id: toastId })
      void queryClient.invalidateQueries({ queryKey: ['referral'] })
      setCode('')
    } catch (error) {
      toastSdkError(error, `${label} failed`, { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  const state = ref.referrerState
  const referred = state.stage === 'ready' ? state.data.referralStates : []
  const box = (label: string, value: string) => (
    <div className="flex flex-col gap-1 rounded-md bg-secondary p-3 flex-1 min-w-36">
      <span className="text-xs text-white/60">{label}</span>
      <span className="text-base text-white font-semibold">{value}</span>
    </div>
  )

  return (
    <div className="flex flex-col gap-4" data-testid="referrals">
      <div className="flex gap-2 flex-wrap">
        {box('Referred by', ref.referredBy ? ref.referredBy.code : 'Nobody')}
        {box('Your volume', usd(ref.cumVlm))}
        {box('Unclaimed rewards', usd(ref.unclaimedRewards))}
        {box('Claimed rewards', usd(ref.claimedRewards))}
      </div>
      {Number(ref.unclaimedRewards) > 0 && (
        <Button
          className="self-start"
          disabled={busy}
          onClick={() => run('Claim rewards', () => client!.claimRewards())}
        >
          {'Claim rewards'}
        </Button>
      )}
      <section className="rounded-md bg-secondary p-4 flex flex-col gap-2">
        <h2 className="text-white font-semibold">{'Your referral code'}</h2>
        {state.stage === 'ready' ? (
          <p className="text-sm text-white">
            {'Code '}
            <span className="font-mono text-primary">{state.data.code}</span>
            {` · ${referred.length} referred trader${referred.length === 1 ? '' : 's'}`}
          </p>
        ) : state.stage === 'needToTrade' ? (
          <p className="text-sm text-white/70" data-testid="referral-need-to-trade">
            {`Trade ${usd(state.data.required)} more to create a referral code.`}
          </p>
        ) : (
          <div className="flex gap-2 items-center flex-wrap">
            <Input
              className="max-w-48 text-sm uppercase"
              placeholder="CODE"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <Button
              disabled={busy || !/^[A-Z0-9]{1,20}$/.test(code)}
              onClick={() => run('Create code', () => client!.registerReferrer({ code }))}
            >
              {'Create code'}
            </Button>
          </div>
        )}
      </section>
      {!ref.referredBy && (
        <section className="rounded-md bg-secondary p-4 flex flex-col gap-2">
          <h2 className="text-white font-semibold">{'Enter a referral code'}</h2>
          <p className="text-xs text-white/60">
            {'A referral code gives you a fee discount. It can only be set once.'}
          </p>
          <div className="flex gap-2 items-center flex-wrap">
            <Input
              className="max-w-48 text-sm uppercase"
              placeholder="CODE"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <Button
              disabled={busy || !code}
              onClick={() => run('Apply code', () => client!.setReferrer({ code }))}
            >
              {'Apply'}
            </Button>
          </div>
        </section>
      )}
      {referred.length > 0 && (
        <section className="rounded-md bg-secondary p-2 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {['Trader', 'Joined', 'Volume', 'Your rewards'].map((h) => (
                  <TableHead key={h} className="text-white/60 text-xs">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {referred.map((r) => (
                <TableRow key={r.user} className="text-xs text-white">
                  <TableCell className="font-mono">{r.user}</TableCell>
                  <TableCell>{formatTimestamp(r.timeJoined)}</TableCell>
                  <TableCell>{usd(r.cumVlm)}</TableCell>
                  <TableCell className="text-green">{usd(r.cumFeesRewardedToReferrer)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  )
}

export default Referrals
