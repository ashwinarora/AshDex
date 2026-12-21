import { formatPrice } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'
import type { LimitTif } from './price'

export type ScaleLeg = { price: number; size: number }

/**
 * Split `totalUsd` across `count` evenly spaced prices from `startPrice` to
 * `endPrice`. `skew` is the size ratio of the last leg to the first (1 = equal
 * sizes), matching Hyperliquid's "Size Skew".
 */
export function scaleLegs({
  totalUsd,
  startPrice,
  endPrice,
  count,
  skew
}: {
  totalUsd: number
  startPrice: number
  endPrice: number
  count: number
  skew: number
}): ScaleLeg[] {
  if (!(totalUsd > 0) || !(startPrice > 0) || !(endPrice > 0) || !(count >= 1) || !(skew > 0)) {
    return []
  }
  if (count === 1) return [{ price: startPrice, size: totalUsd / startPrice }]
  const prices = Array.from(
    { length: count },
    (_, i) => startPrice + (i * (endPrice - startPrice)) / (count - 1)
  )
  // USD weights grow linearly so the *size* of the last leg is `skew` × the first.
  const usdSkew = skew * (endPrice / startPrice)
  const weights = prices.map((_, i) => 1 + (i * (usdSkew - 1)) / (count - 1))
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  return prices.map((price, i) => ({ price, size: (totalUsd * weights[i]) / totalWeight / price }))
}

export type ScaleWireOrder = {
  a: number
  b: boolean
  p: string
  s: string
  r: boolean
  t: { limit: { tif: LimitTif } }
}

/** Legs → exchange orders with Hyperliquid's price (5 sig figs) and lot-size rules. */
export function buildScaleOrders({
  legs,
  assetId,
  isBuy,
  reduceOnly,
  tif,
  szDecimals,
  isSpot
}: {
  legs: ScaleLeg[]
  assetId: number
  isBuy: boolean
  reduceOnly: boolean
  tif: LimitTif
  szDecimals: number
  isSpot: boolean
}): ScaleWireOrder[] {
  const lot = 10 ** szDecimals
  return legs
    .map((leg) => ({
      a: assetId,
      b: isBuy,
      p: formatPrice(leg.price, szDecimals, isSpot).toString(),
      s: normalizeDecimalString((Math.floor(leg.size * lot + 1e-9) / lot).toFixed(szDecimals)),
      r: reduceOnly,
      t: { limit: { tif } }
    }))
    .filter((o) => Number(o.s) > 0)
}

/** First problem with a scale batch, or null. Reduce-only legs are exempt from the $10 minimum. */
export function validateScaleOrders(
  orders: ScaleWireOrder[],
  requestedCount: number
): string | null {
  // No legs at all from a filled-in form means every leg rounded to zero size
  // (live: $25 over 10 PURR orders = 0.6 PURR each, below PURR's whole-unit lot).
  if (orders.length === 0) {
    return requestedCount > 0
      ? 'Every order rounds to zero size; use fewer orders or a larger size'
      : 'Enter a size and price range'
  }
  if (orders.length < requestedCount)
    return 'Some legs round to zero size; use fewer orders or a larger size'
  if (orders.some((o) => !o.r && Number(o.p) * Number(o.s) < 10)) {
    return 'Each order must be worth at least $10; use fewer orders or a larger size'
  }
  return null
}
