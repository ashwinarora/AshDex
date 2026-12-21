'use client'
import { useQuery } from '@tanstack/react-query'
import { isTestnet } from '@/utils/constants'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import type { VaultFeedItem } from '@/utils/vaults'

// Hyperliquid's public stats feed (CORS-open). The info API's vaultSummaries is empty.
const FEED = `https://stats-data.hyperliquid.xyz/${isTestnet ? 'Testnet' : 'Mainnet'}/vaults`

export function useVaultFeed() {
  return useQuery({
    queryKey: ['vaultFeed'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<VaultFeedItem[]> => {
      const res = await fetch(FEED)
      if (!res.ok) throw new Error(`Vault list unavailable (${res.status})`)
      return res.json()
    }
  })
}

export function useVaultEquities() {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const { address } = useTradingAccount()
  return useQuery({
    queryKey: ['vaultEquities', address],
    enabled: !!sdkInfoClient && !!address,
    queryFn: () => sdkInfoClient!.userVaultEquities({ user: address as `0x${string}` })
  })
}
