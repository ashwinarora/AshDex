'use client'
import { useQuery } from '@tanstack/react-query'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'

export const userFillsKey = (address: string | undefined) => ['tradeHistory', address]

/**
 * The trading account's recent fills, newest first (partial fills of one
 * order merged unless `aggregate` is false). Shared by
 * Trade History and the chart markers; `FillsWatcher` refreshes it when the
 * userFills feed reports a new fill.
 */
export function useUserFills(aggregate = true) {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const { address } = useTradingAccount()
  return useQuery({
    // Under the shared prefix, so one invalidation refreshes both views.
    queryKey: [...userFillsKey(address), aggregate ? 'aggregated' : 'raw'],
    queryFn: async () => {
      if (!address || !sdkInfoClient) return []
      return sdkInfoClient.userFills({ user: address as `0x${string}`, aggregateByTime: aggregate })
    },
    enabled: !!address && !!sdkInfoClient,
    initialData: []
  })
}
