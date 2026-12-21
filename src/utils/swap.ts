import { formatPrice } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'

/**
 * Stablecoins offered in "Swap Stablecoins", as Hyperliquid's own swap does
 * (mainnet: USDC, USDT, USDH). Each needs a direct pair with USDC on the
 * current network; testnet has no USDT0, so USDZZ stands in there.
 */
export const SWAP_CANDIDATES = [
  { token: 'USDT0', label: 'USDT' },
  { token: 'USDH', label: 'USDH' },
  { token: 'USDZZ', label: 'USDZZ' }
] as const

/** Like Hyperliquid: anything beyond 1% from the mid is left unfilled. */
export const SWAP_MAX_SLIPPAGE_PCT = 1

export type SwapToken = {
  /** Shown to people ("USDT" for USDT0). */
  label: string
  /** Spot token name ("USDT0"). */
  token: string
  /** Pair name in feeds and orders ("@166"). */
  pair: string
  szDecimals: number
}

type SpotMetaLike = {
  tokens: { name: string; index: number; szDecimals: number }[]
  universe: { name: string; tokens: number[] }[]
}

/** The candidates that trade directly against USDC (token 0) here. */
export function swapTokens(spotMeta: SpotMetaLike | undefined): SwapToken[] {
  if (!spotMeta) return []
  const out: SwapToken[] = []
  for (const c of SWAP_CANDIDATES) {
    const token = spotMeta.tokens.find((t) => t.name === c.token)
    if (!token) continue
    const pair = spotMeta.universe.find((u) => u.tokens[0] === token.index && u.tokens[1] === 0)
    if (!pair) continue
    out.push({ label: c.label, token: c.token, pair: pair.name, szDecimals: token.szDecimals })
  }
  return out
}

/**
 * The spot order for a swap, one side of which is always USDC. Buying spends
 * `amount` USDC at up to 1% over the mid; selling sells `amount` of the token
 * at down to 1% under it. Sizes round down to the token's lot.
 */
export function swapOrder({
  sellUsdc,
  amount,
  mid,
  szDecimals
}: {
  /** true: USDC → token (a buy); false: token → USDC (a sell). */
  sellUsdc: boolean
  amount: number
  mid: number
  szDecimals: number
}): { isBuy: boolean; size: string; limitPx: string; receive: number } | null {
  if (!(amount > 0) || !(mid > 0)) return null
  const lot = 10 ** szDecimals
  const units = sellUsdc ? amount / mid : amount
  const size = Math.floor(units * lot + 1e-9) / lot
  if (!(size > 0)) return null
  const bound = sellUsdc
    ? mid * (1 + SWAP_MAX_SLIPPAGE_PCT / 100)
    : mid * (1 - SWAP_MAX_SLIPPAGE_PCT / 100)
  return {
    isBuy: sellUsdc,
    size: normalizeDecimalString(size.toFixed(szDecimals)),
    limitPx: formatPrice(bound, szDecimals, true).toString(),
    // At the mid; the book may do a little worse (up to the 1% bound).
    receive: sellUsdc ? size : size * mid
  }
}
