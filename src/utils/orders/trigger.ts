export type TriggerKind = 'tp' | 'sl'

/**
 * Which way the mark price must cross `triggerPx` for a trigger order to fire.
 * Hyperliquid decides from the order side and its tp/sl flag:
 *   sell stop-loss / buy take-profit → fires when the mark falls to or below it
 *   sell take-profit / buy stop-loss → fires when the mark rises to or above it
 */
export function triggerDirection(isBuy: boolean, kind: TriggerKind): 'above' | 'below' {
  if (kind === 'sl') return isBuy ? 'above' : 'below'
  return isBuy ? 'below' : 'above'
}

/** True when the trigger is already on the firing side of the mark price. */
export function firesImmediately({
  isBuy,
  kind,
  triggerPx,
  markPx
}: {
  isBuy: boolean
  kind: TriggerKind
  triggerPx: number
  markPx: number
}): boolean {
  if (!(triggerPx > 0) || !(markPx > 0)) return false
  return triggerDirection(isBuy, kind) === 'above' ? markPx >= triggerPx : markPx <= triggerPx
}

/** Accepts a partially typed positive decimal ("", "0.", ".5", "12.30"). */
export const isPriceDraft = (value: string) => /^\d*\.?\d*$/.test(value)
