'use client'
import { useCallback } from 'react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { getMarketKind } from '@/utils/marketKind'
import { resolveAssetIndex } from '@/utils/resolveAssetIndex'
import type { MarketRules } from '@/utils/orders/modify'

export type OrderMarket = { assetId: number; rules: MarketRules }

/**
 * Asset id and rounding rules for an order's own coin (`BTC`, `@107`, `#1210`).
 * Classifies by the coin, not the current route, so tables that mix markets
 * (Portfolio) resolve every row correctly.
 */
export function useOrderMarket() {
  const perpsMeta = useHyperliquidStore((s) => s.perpsMeta)
  const { data: spotMeta, spotKeyToName } = useSpotMeta()

  return useCallback(
    (coin: string): OrderMarket | null => {
      const kind = getMarketKind(coin, spotKeyToName)
      const assetId = resolveAssetIndex(coin, {
        isSpot: kind === 'spot',
        perpsUniverse: perpsMeta?.universe,
        spotUniverse: spotMeta?.universe
      })
      if (assetId === null) return null
      if (kind === 'outcome') return { assetId, rules: { kind, szDecimals: 0 } }
      if (kind === 'spot') {
        const pair = spotMeta?.universe.find((u) => u.name === coin)
        const base = pair ? spotMeta?.tokens[pair.tokens[0]] : undefined
        return { assetId, rules: { kind, szDecimals: base?.szDecimals ?? 0 } }
      }
      const szDecimals = perpsMeta?.universe.find((u) => u.name === coin)?.szDecimals ?? 0
      return { assetId, rules: { kind, szDecimals } }
    },
    [perpsMeta, spotMeta, spotKeyToName]
  )
}
