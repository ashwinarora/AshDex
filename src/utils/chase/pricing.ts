import { MAX_DECIMALS_PERP, MAX_DECIMALS_SPOT } from '@/utils/constants'

export type Level = { px: string; sz: string }

/**
 * Smallest price step at `px` under Hyperliquid's rules: at most 5
 * significant figures and at most (6 perp / 8 spot) − szDecimals decimals.
 * Integer prices are always valid, so the step never exceeds 1 above 10,000.
 */
export function priceTick(px: number, szDecimals: number, isSpot = false): number {
  if (!(px > 0)) return 0
  const maxDecimals = (isSpot ? MAX_DECIMALS_SPOT : MAX_DECIMALS_PERP) - szDecimals
  const intDigits = Math.floor(Math.log10(px)) + 1
  const sigDecimals = Math.max(0, 5 - intDigits)
  const decimals = Math.max(0, Math.min(sigDecimals, maxDecimals))
  return Number((10 ** -decimals).toFixed(decimals))
}

/** Round to the tick grid (half-up) and drop float noise. */
export const onTick = (px: number, tick: number) => {
  if (!(tick > 0)) return px
  const decimals = Math.max(0, -Math.floor(Math.log10(tick) + 1e-9))
  return Number((Math.round(px / tick) * tick).toFixed(decimals))
}

/**
 * Best price on one side of the book, ignoring our own resting order: if the
 * top level is ours alone, the competitor price is the next level.
 */
export function bestExcludingOwn(
  levels: Level[],
  own: { px: number; sz: number } | null
): number | null {
  for (const level of levels) {
    const px = Number(level.px)
    const sz = Number(level.sz)
    if (!(px > 0) || !(sz > 0)) continue
    if (own && px === own.px && sz <= own.sz * (1 + 1e-9)) continue
    return px
  }
  return null
}

/**
 * Where a chase order should rest: one tick inside the best competing price,
 * never crossing (post-only), and joining the touch when the spread is a
 * single tick — Hyperliquid's documented chase behaviour. `maxDistance` caps
 * how far from `startPx` the order may move; beyond it the order stays put.
 *
 * Returns null when the book is empty on both sides.
 */
export function chaseTarget({
  isBuy,
  bids,
  asks,
  own,
  tick,
  startPx,
  maxDistance
}: {
  isBuy: boolean
  bids: Level[]
  asks: Level[]
  own: { px: number; sz: number } | null
  tick: number
  startPx: number | null
  maxDistance: number | null
}): { px: number; capped: boolean } | null {
  const bestBid = bestExcludingOwn(bids, isBuy ? own : null)
  const bestAsk = bestExcludingOwn(asks, isBuy ? null : own)

  let px: number
  if (isBuy) {
    if (bestBid === null && bestAsk === null) return null
    if (bestBid === null) px = bestAsk! - tick
    else {
      px = bestBid + tick
      if (bestAsk !== null && px >= bestAsk) px = bestBid // one-tick spread: join
    }
  } else {
    if (bestBid === null && bestAsk === null) return null
    if (bestAsk === null) px = bestBid! + tick
    else {
      px = bestAsk - tick
      if (bestBid !== null && px <= bestBid) px = bestAsk
    }
  }
  px = onTick(px, tick)

  let capped = false
  if (startPx !== null && maxDistance !== null && maxDistance > 0) {
    const limit = onTick(isBuy ? startPx + maxDistance : startPx - maxDistance, tick)
    if (isBuy ? px > limit : px < limit) {
      px = limit
      capped = true
    }
  }
  return px > 0 ? { px, capped } : null
}

/** Random 128-bit client order id, hex-encoded as Hyperliquid expects. */
export function newCloid(): `0x${string}` {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}
