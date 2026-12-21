import { formatPrice } from '@/utils/utils'

export type LimitTif = 'Gtc' | 'Ioc' | 'Alo'
/**
 * `FrontendMarket` is what Hyperliquid's own app sends for market orders. It
 * behaves like IOC (anything that can't fill at or better than the price bound
 * is cancelled, never left resting) and is labelled "Market" in order history.
 */
export type OrderTif = LimitTif | 'FrontendMarket'

export const MARKET_TIF: OrderTif = 'FrontendMarket'

/** Hyperliquid's default for close / TP-SL market orders. */
export const DEFAULT_MARKET_SLIPPAGE_PCT = 8

/**
 * Worst acceptable price for a market order: `referencePx` moved by
 * `slippagePct` against the trader, rounded to Hyperliquid's price rules.
 * Returns '' when there is no usable reference price.
 */
export function marketBoundPrice({
  referencePx,
  isBuy,
  slippagePct,
  szDecimals,
  isSpot = false
}: {
  referencePx: number | string | undefined
  isBuy: boolean
  slippagePct: number
  szDecimals: number
  isSpot?: boolean
}): string {
  const ref = Number(referencePx)
  if (!Number.isFinite(ref) || ref <= 0) return ''
  const pct = Math.max(0, slippagePct) / 100
  const raw = isBuy ? ref * (1 + pct) : ref * (1 - pct)
  if (raw <= 0) return ''
  return formatPrice(raw, szDecimals, isSpot).toString()
}
