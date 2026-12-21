import { formatPrice } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'
import { formatOutcomePrice, formatOutcomeSize } from '@/utils/outcomes/order'
import { OUTCOME_MAX_PX, OUTCOME_MIN_PX } from '@/utils/constants'
import { DEFAULT_MARKET_SLIPPAGE_PCT, type LimitTif } from './price'
import type { TriggerKind } from './trigger'

/** The parts of a `frontendOpenOrders` row needed to rebuild it for `modify`. */
export type EditableOrder = {
  oid: number
  side: 'B' | 'A'
  limitPx: string
  sz: string
  reduceOnly: boolean
  orderType: string
  tif: string | null
  isTrigger: boolean
  triggerPx: string
  cloid: string | null
}

export type MarketRules = { kind: 'perp' | 'spot' | 'outcome'; szDecimals: number }

export type WireOrder = {
  a: number
  b: boolean
  p: string
  s: string
  r: boolean
  t:
    | { limit: { tif: LimitTif } }
    | { trigger: { isMarket: boolean; triggerPx: string; tpsl: TriggerKind } }
  c?: `0x${string}`
}

/** Order types `modify` can't rebuild faithfully; edit by cancel + re-place instead. */
export const isEditableOrderType = (orderType: string) =>
  !/trailing|twap|liquidation|vault|dust/i.test(orderType)

/**
 * Whether an Open Orders row can be edited in place. A whole-position TP/SL
 * reports `sz: "0.0"` (it closes whatever the position is), so rebuilding it
 * with a size would fail or turn it into a fixed-size order; it is edited from
 * the position's TP/SL cell instead.
 */
export const isEditableOrder = (order: { orderType: string; isPositionTpsl: boolean }) =>
  !order.isPositionTpsl && isEditableOrderType(order.orderType)

/**
 * Whether an edited limit would trade on arrival. `modify` can't carry such an
 * edit safely (live testnet): without `a` the replacement is post-only, so the
 * exchange cancels the order and refuses the new one; with `a: true` it places
 * the new order even when the old one has already filled, doubling the fill.
 * Crossing edits therefore cancel first and place only once that succeeded.
 */
export const editCrossesBook = (wire: WireOrder, midPx: number) => {
  if ('trigger' in wire.t || !(midPx > 0)) return false
  const px = Number(wire.p)
  return wire.b ? px >= midPx : px <= midPx
}

export const triggerKindOf = (orderType: string): TriggerKind =>
  /take profit/i.test(orderType) ? 'tp' : 'sl'

const roundPrice = (px: number, rules: MarketRules) =>
  rules.kind === 'outcome'
    ? formatOutcomePrice(Math.min(OUTCOME_MAX_PX, Math.max(OUTCOME_MIN_PX, px)))
    : formatPrice(px, rules.szDecimals, rules.kind === 'spot').toString()

const roundSize = (sz: number, rules: MarketRules) =>
  rules.kind === 'outcome'
    ? formatOutcomeSize(sz)
    : normalizeDecimalString(
        (Math.floor(sz * 10 ** rules.szDecimals + 1e-9) / 10 ** rules.szDecimals).toFixed(
          rules.szDecimals
        )
      )

/**
 * Rebuild an open order with a new price, size or trigger, ready for
 * `modify`. For market triggers the hidden limit is re-derived from the new
 * trigger with Hyperliquid's 8% buffer, the same way new stop orders are built.
 */
export function buildModifiedOrder({
  order,
  assetId,
  rules,
  edits
}: {
  order: EditableOrder
  assetId: number
  rules: MarketRules
  edits: { price?: number; size?: number; triggerPx?: number }
}): WireOrder {
  const isBuy = order.side === 'B'
  const size = roundSize(edits.size ?? Number(order.sz), rules)
  const base = {
    a: assetId,
    b: isBuy,
    s: size,
    r: order.reduceOnly,
    ...(order.cloid ? { c: order.cloid as `0x${string}` } : {})
  }

  if (order.isTrigger) {
    const isMarket = /market/i.test(order.orderType)
    const triggerPx = edits.triggerPx ?? Number(order.triggerPx)
    const buffer = DEFAULT_MARKET_SLIPPAGE_PCT / 100
    const limitPx = isMarket
      ? triggerPx * (isBuy ? 1 + buffer : 1 - buffer)
      : (edits.price ?? Number(order.limitPx))
    return {
      ...base,
      p: roundPrice(limitPx, rules),
      t: {
        trigger: {
          isMarket,
          triggerPx: roundPrice(triggerPx, rules),
          tpsl: triggerKindOf(order.orderType)
        }
      }
    }
  }

  const tif: LimitTif = order.tif === 'Alo' || order.tif === 'Ioc' ? order.tif : 'Gtc'
  return {
    ...base,
    p: roundPrice(edits.price ?? Number(order.limitPx), rules),
    t: { limit: { tif } }
  }
}

/** First problem with an edit, or null. */
export function validateModifiedOrder(wire: WireOrder, rules: MarketRules): string | null {
  const px = Number(wire.p)
  const sz = Number(wire.s)
  if (!(sz > 0)) return 'Size must be greater than 0'
  if (!(px > 0)) return 'Price must be greater than 0'
  if ('trigger' in wire.t && !(Number(wire.t.trigger.triggerPx) > 0))
    return 'Trigger price must be greater than 0'
  // Reduce-only and trigger orders are exempt from the $10 minimum on Hyperliquid.
  if (!wire.r && !('trigger' in wire.t)) {
    const notional = rules.kind === 'outcome' ? sz * px : sz * px
    if (notional < 10) return 'Order value must be at least $10'
  }
  return null
}
