/** Hyperliquid refuses orders worth less than this (perps and spot). */
export const MIN_ORDER_VALUE_USD = 10

/**
 * Why the order form can't submit, in words, or null. Mirrors the exchange:
 * the $10 minimum is checked at the order's own price (a market order's
 * slippage-bounded price). Live testnet: a reduce-only order under $10 is
 * refused unless it closes the whole position (closing $4.84 of ETH went
 * through; reducing by $5 of a $15 position did not).
 */
export function orderProblem({
  size,
  price,
  isReduceOnly,
  positionSize = 0,
  overMax,
  maxLabel
}: {
  size: string
  price: string
  isReduceOnly: boolean
  /** Absolute size of the open position on this market (0 for none). */
  positionSize?: number
  /** Size is above what the account can open. */
  overMax: boolean
  /** e.g. "0.20708 BTC", shown when overMax. */
  maxLabel?: string
}): string | null {
  const sz = Number(size)
  const px = Number(price)
  if (!(sz > 0) || !(px > 0)) return null
  if (overMax) return maxLabel ? `More than your max of ${maxLabel}` : 'Size is above your max'
  const closesAll = isReduceOnly && positionSize > 0 && sz >= positionSize
  if (!closesAll && sz * px < MIN_ORDER_VALUE_USD) {
    return `Minimum order value is $${MIN_ORDER_VALUE_USD} (this order is $${(sz * px).toFixed(2)})`
  }
  return null
}

/** Exchange messages end with internal ids ("… $10. asset=3"); drop them for people. */
export const cleanExchangeMessage = (message: string) =>
  message.replace(/\s*\basset=\d+(?=[,.]?(\s|$))\.?/gi, '').trim()
