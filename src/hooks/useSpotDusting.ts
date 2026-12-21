'use client'
import { useQuery } from '@tanstack/react-query'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'

export const spotDustingKey = (address: string | undefined) => ['spotDustingOptOut', address]

/**
 * Whether the trading account opted out of spot dusting (Hyperliquid sells
 * spot balances under $10 once a day unless opted out). Read from webData2.
 */
export function useSpotDustingOptOut(enabled = true) {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const { address } = useTradingAccount()
  return useQuery({
    queryKey: spotDustingKey(address),
    enabled: enabled && !!address && !!sdkInfoClient,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      !!(await sdkInfoClient!.webData2({ user: address as `0x${string}` })).optOutOfSpotDusting
  })
}
