import { formatPrice } from '@/utils/utils'

export type Retracement = { mode: 'pct'; value: number } | { mode: 'px'; value: number }

/**
 * The `trailingStop` L1 action (perps only). Key order matters: the action is
 * msgpack-hashed for signing, so it must follow Hyperliquid's own field order
 * (type, asset, isBuy, sz, reduceOnly, retracement, activationPx). The JSON
 * body Hyperliquid's app posts happens to be alphabetised, but hashing in that
 * order produces a signature for the wrong signer (verified on testnet).
 */
export type TrailingStopAction = {
  type: 'trailingStop'
  asset: number
  isBuy: boolean
  sz: string
  reduceOnly: boolean
  retracement: { pct: string } | { px: string }
  activationPx: string | null
}

/** "2" → "2.0000%" (the exact format Hyperliquid's app sends). */
export const formatRetracementPct = (pct: number) => `${pct.toFixed(4)}%`

export function buildTrailingStopAction({
  asset,
  isBuy,
  size,
  reduceOnly,
  retracement,
  activationPx,
  szDecimals
}: {
  asset: number
  isBuy: boolean
  size: string
  reduceOnly: boolean
  retracement: Retracement
  activationPx?: number | null
  szDecimals: number
}): TrailingStopAction {
  return {
    type: 'trailingStop',
    asset,
    isBuy,
    sz: size,
    reduceOnly,
    retracement:
      retracement.mode === 'pct'
        ? { pct: formatRetracementPct(retracement.value) }
        : { px: formatPrice(retracement.value, szDecimals).toString() },
    activationPx:
      activationPx && activationPx > 0 ? formatPrice(activationPx, szDecimals).toString() : null
  }
}

/**
 * Where the stop would sit right now if it activated at `referencePx`.
 * A sell trails below the best (highest) mark; a buy trails above the lowest.
 */
export function initialTrailingTrigger({
  isBuy,
  referencePx,
  retracement
}: {
  isBuy: boolean
  referencePx: number
  retracement: Retracement
}): number {
  const distance =
    retracement.mode === 'pct' ? (referencePx * retracement.value) / 100 : retracement.value
  return isBuy ? referencePx + distance : referencePx - distance
}

/** First problem with the inputs, or null when they can be submitted. */
export function validateTrailingStop({
  retracement,
  size,
  markPx,
  isBuy,
  activationPx
}: {
  retracement: Retracement
  size: number
  markPx: number
  isBuy: boolean
  activationPx?: number | null
}): string | null {
  if (!(retracement.value > 0)) return 'Enter a retracement greater than 0'
  if (retracement.mode === 'pct' && retracement.value >= 100)
    return 'Retracement must be below 100%'
  if (retracement.mode === 'px' && markPx > 0 && !isBuy && retracement.value >= markPx)
    return 'Retracement must be smaller than the current price'
  if (!(size > 0)) return 'Enter a size'
  if (activationPx != null && activationPx !== 0 && !(activationPx > 0))
    return 'Activation price must be positive'
  // Last: an exchange rule, which the form shows as a warning and still sends.
  if (markPx > 0 && size * markPx < 10) return TRAILING_MIN_VALUE_PROBLEM
  return null
}

export const TRAILING_MIN_VALUE_PROBLEM = 'Order value must be at least $10'
