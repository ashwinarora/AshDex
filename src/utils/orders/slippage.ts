export type BookLevel = { px: string; sz: string }

export type FillEstimate = {
  /** Size that fills at or better than `boundPx` (all of it when there is no bound). */
  filledSz: number
  /** Volume-weighted average price of `filledSz`; 0 when nothing fills. */
  avgPx: number
  /** Average-price slippage against `referencePx`, in percent (≥ 0 means worse). */
  slippagePct: number
  /** True when the whole size fills within the bound. */
  complete: boolean
}

/**
 * Walk one side of the book to estimate a market order's fill. Buys consume
 * asks (ascending), sells consume bids (descending) — pass the side the order
 * takes from, best level first, exactly as `l2Book` returns it.
 */
export function estimateMarketFill({
  levels,
  size,
  isBuy,
  referencePx,
  boundPx
}: {
  levels: BookLevel[]
  size: number
  isBuy: boolean
  referencePx: number
  boundPx?: number
}): FillEstimate {
  const empty = { filledSz: 0, avgPx: 0, slippagePct: 0, complete: false }
  if (!(size > 0) || !(referencePx > 0)) return empty

  let remaining = size
  let notional = 0
  for (const level of levels) {
    const px = Number(level.px)
    const sz = Number(level.sz)
    if (!(px > 0) || !(sz > 0)) continue
    if (boundPx !== undefined && (isBuy ? px > boundPx : px < boundPx)) break
    const take = Math.min(remaining, sz)
    notional += take * px
    remaining -= take
    if (remaining <= size * 1e-12) {
      remaining = 0
      break
    }
  }

  const filledSz = size - remaining
  if (filledSz <= 0) return empty
  const avgPx = notional / filledSz
  const slippagePct = ((isBuy ? avgPx - referencePx : referencePx - avgPx) / referencePx) * 100
  return { filledSz, avgPx, slippagePct, complete: remaining === 0 }
}
