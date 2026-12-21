'use client'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useSpotMeta } from '@/hooks/useSpotMeta'

const usd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Money outside trading: vault deposits, Earn supply/borrow, staked HYPE. */
const PortfolioProducts = () => {
  const { sdkInfoClient, allMids } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient, allMids: s.allMids }))
  )
  const { address } = useTradingAccount()
  const user = address as `0x${string}` | undefined
  const { data: spotMeta } = useSpotMeta()
  const enabled = !!sdkInfoClient && !!user
  const { data: vaults } = useQuery({
    queryKey: ['vaultEquities', user],
    enabled,
    queryFn: () => sdkInfoClient!.userVaultEquities({ user: user! })
  })
  const { data: earn } = useQuery({
    queryKey: ['earnUserState', user],
    enabled,
    queryFn: () => sdkInfoClient!.borrowLendUserState({ user: user! })
  })
  const { data: reserves } = useQuery({
    queryKey: ['earnReserves'],
    enabled: !!sdkInfoClient,
    queryFn: () => sdkInfoClient!.allBorrowLendReserveStates()
  })
  const { data: staking } = useQuery({
    queryKey: ['staking', 'summary', user],
    enabled,
    queryFn: () => sdkInfoClient!.delegatorSummary({ user: user! })
  })

  const vaultTotal = (vaults ?? []).reduce((s, v) => s + Number(v.equity), 0)
  const px = new Map((reserves ?? []).map(([t, r]) => [t, Number(r.oraclePx)]))
  const supplied = (earn?.tokenToState ?? []).reduce(
    (s, [t, st]) => s + Number(st.supply.value) * (px.get(t) ?? 0),
    0
  )
  const borrowed = (earn?.tokenToState ?? []).reduce(
    (s, [t, st]) => s + Number(st.borrow.value) * (px.get(t) ?? 0),
    0
  )
  const hypeKey = spotMeta?.universe.find(
    (u) => u.tokens[0] === spotMeta.tokens.find((t) => t.name === 'HYPE')?.index
  )?.name
  const hypePx = Number((hypeKey && allMids[hypeKey]) ?? 0)
  const staked =
    Number(staking?.delegated ?? 0) +
    Number(staking?.undelegated ?? 0) +
    Number(staking?.totalPendingWithdrawal ?? 0)

  const tile = (href: string, label: string, value: string, sub?: string) => (
    <Link
      href={href}
      className="flex flex-col gap-1 rounded-md bg-secondary p-3 flex-1 min-w-40 hover:bg-white/5"
      data-testid={`portfolio-tile-${label.toLowerCase()}`}
    >
      <span className="text-xs text-white/60">{label}</span>
      <span className="text-base text-white font-semibold">{value}</span>
      {sub && <span className="text-xs text-white/50">{sub}</span>}
    </Link>
  )

  return (
    <div className="flex gap-2 flex-wrap w-full py-1">
      {tile(
        '/vaults',
        'Vaults',
        usd(vaultTotal),
        `${(vaults ?? []).length} vault${(vaults ?? []).length === 1 ? '' : 's'}`
      )}
      {tile(
        '/earn',
        'Earn',
        usd(supplied),
        borrowed > 0 ? `Borrowed ${usd(borrowed)}` : 'Supplied'
      )}
      {tile(
        '/staking',
        'Staking',
        `${staked.toLocaleString('en-US', { maximumFractionDigits: 4 })} HYPE`,
        hypePx > 0 ? `≈ ${usd(staked * hypePx)}` : undefined
      )}
    </div>
  )
}

export default PortfolioProducts
