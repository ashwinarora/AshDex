'use client'
import { useQuery } from '@tanstack/react-query'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { splitPerpCoin } from '@/utils/hip3'

/**
 * Warns when the market has hit its open-interest cap: the exchange then only
 * accepts orders that don't grow open interest (and cancels aggressive ones).
 */
const OiCapNotice = ({ coin }: { coin: string }) => {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const { dex } = splitPerpCoin(coin)
  const { data: capped } = useQuery({
    queryKey: ['perpsAtOpenInterestCap', dex],
    enabled: !!sdkInfoClient,
    refetchInterval: 60_000,
    queryFn: async () =>
      new Set(await sdkInfoClient!.perpsAtOpenInterestCap(dex ? { dex } : undefined))
  })
  if (!capped?.has(coin)) return null
  return (
    <p className="w-full px-2 pt-2 text-[11px] text-yellow-500" data-testid="oi-cap-notice">
      {'Open interest cap reached: only orders that reduce open interest are accepted right now.'}
    </p>
  )
}

export default OiCapNotice
