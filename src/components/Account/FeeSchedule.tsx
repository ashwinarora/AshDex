'use client'
import { useQuery } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { BUILDER_ADDRESS } from '@/utils/constants'
import { builderFeePct, feeTier, ratePct } from '@/utils/account'

/** Hyperliquid's fee tiers, where you stand, and the AshDex builder fee on top. */
const FeeSchedule = () => {
  const { sdkInfoClient } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient }))
  )
  const { address } = useTradingAccount()
  const user = address as `0x${string}` | undefined
  const { data: fees } = useQuery({
    queryKey: ['userFees', user],
    enabled: !!sdkInfoClient && !!user,
    queryFn: () => sdkInfoClient!.userFees({ user: user! })
  })
  const { data: builderMax } = useQuery({
    queryKey: ['builderMax', user],
    enabled: !!sdkInfoClient && !!user && !!BUILDER_ADDRESS,
    queryFn: () =>
      sdkInfoClient!.maxBuilderFee({ user: user!, builder: BUILDER_ADDRESS as `0x${string}` })
  })
  if (!fees) return <p className="text-sm text-white/60 p-6">{'Loading…'}</p>
  const vip = fees.feeSchedule.tiers.vip
  const { volume14d, tier, nextCutoff } = feeTier(fees.dailyUserVlm, vip)
  const rows = [
    {
      name: 'Base',
      cutoff: 0,
      cross: fees.feeSchedule.cross,
      add: fees.feeSchedule.add,
      spotCross: fees.feeSchedule.spotCross,
      spotAdd: fees.feeSchedule.spotAdd
    },
    ...vip.map((t, i) => ({
      name: `VIP ${i + 1}`,
      cutoff: Number(t.ntlCutoff),
      cross: t.cross,
      add: t.add,
      spotCross: t.spotCross,
      spotAdd: t.spotAdd
    }))
  ]
  const box = (label: string, value: string) => (
    <div className="flex flex-col gap-1 rounded-md bg-secondary p-3 flex-1 min-w-36">
      <span className="text-xs text-white/60">{label}</span>
      <span className="text-base text-white font-semibold">{value}</span>
    </div>
  )
  return (
    <div className="flex flex-col gap-4" data-testid="fee-schedule">
      <div className="flex gap-2 flex-wrap">
        {box(
          'Your perps fees (taker / maker)',
          `${ratePct(fees.userCrossRate)} / ${ratePct(fees.userAddRate)}`
        )}
        {box(
          'Your spot fees (taker / maker)',
          `${ratePct(fees.userSpotCrossRate)} / ${ratePct(fees.userSpotAddRate)}`
        )}
        {box(
          '14-day volume',
          `$${volume14d.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
        )}
        {box(
          'Discounts',
          `Referral ${(Number(fees.activeReferralDiscount) * 100).toFixed(0) + '%'} · Staking ${(Number(fees.activeStakingDiscount.discount) * 100).toFixed(0)}%`
        )}
      </div>
      <p className="text-xs text-white/60">
        {`AshDex adds a builder fee of up to ${builderMax !== undefined ? builderFeePct(builderMax) : '—'} on orders placed here, on top of Hyperliquid's fee.`}
        {nextCutoff !== null &&
          ` Next tier at $${nextCutoff.toLocaleString('en-US')} of 14-day volume.`}
      </p>
      <section className="rounded-md bg-secondary p-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {[
                'Tier',
                '14-day volume',
                'Perps taker',
                'Perps maker',
                'Spot taker',
                'Spot maker'
              ].map((h) => (
                <TableHead key={h} className="text-white/60 text-xs">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow
                key={r.name}
                className={cn('text-xs text-white', i === tier && 'bg-primary/10')}
              >
                <TableCell>
                  {r.name}
                  {i === tier && <span className="ml-2 text-primary">{'you'}</span>}
                </TableCell>
                <TableCell>{i === 0 ? '—' : `≥ $${r.cutoff.toLocaleString('en-US')}`}</TableCell>
                <TableCell>{ratePct(r.cross)}</TableCell>
                <TableCell>{ratePct(r.add)}</TableCell>
                <TableCell>{ratePct(r.spotCross)}</TableCell>
                <TableCell>{ratePct(r.spotAdd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}

export default FeeSchedule
