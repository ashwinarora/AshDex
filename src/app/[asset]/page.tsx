'use client'

import Trading from '@/components/Trading/Trading'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useParams, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useAssetTabTitle } from '@/hooks/useAssetTabTitle'
import { canonicalPerpCoin, isHip3Coin } from '@/utils/hip3'

/**
 * Perps trading route.
 *
 * R2-B10 fix: previously, an unknown asset like `/NOTACOIN` rendered a
 * broken shell — `Max = Infinity`, `Margin Required = $NaN`, no order book.
 * We now wait for `perpsMeta` to hydrate; if the URL asset is not present
 * in the universe, redirect to `/BTC`. Meta is still hydrating? Render the
 * default asset while we wait — no broken shell in the meantime.
 */
export default function AssetTradingPage() {
  const params = useParams<{ asset: string }>()
  const router = useRouter()
  const segment = params?.asset ?? ''
  const perpsMeta = useHyperliquidStore((s) => s.perpsMeta)
  // HIP-3 coins (`xyz:TSLA`) keep their lowercase dex prefix; resolve against
  // the universe instead of upper-casing the whole segment.
  const canonical = canonicalPerpCoin(segment, perpsMeta?.universe)
  const fallback = (() => {
    let decoded = segment
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      /* keep raw */
    }
    return isHip3Coin(decoded) ? decoded : decoded.toUpperCase()
  })()
  const asset = canonical ?? fallback

  useEffect(() => {
    if (!perpsMeta) return // meta not loaded yet — don't redirect prematurely
    // HIP-3 dexes load after the main meta; wait for them before giving up on a dex coin.
    if (!canonical && isHip3Coin(fallback) && perpsMeta.dexes.length <= 1) return
    if (!canonical) router.replace('/BTC')
  }, [canonical, fallback, perpsMeta, router])

  useAssetTabTitle({ asset, isSpot: false })

  return <Trading defaultAsset={asset} />
}
