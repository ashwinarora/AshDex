/** Display helpers for `frontendOpenOrders` rows. */

type OrderRow = {
  orderType: string
  isTrigger: boolean
  triggerPx: string
  triggerCondition: string
  limitPx: string
  sz: string
}

/** Market-on-trigger orders (stop market, take market, trailing) execute at market, not at limitPx. */
export const isMarketTrigger = (o: Pick<OrderRow, 'isTrigger' | 'orderType'>) =>
  o.isTrigger && /market/i.test(o.orderType)

export const isTrailingStop = (o: Pick<OrderRow, 'orderType'>) => /trailing/i.test(o.orderType)

/**
 * Trigger column text. Trailing stops arrive as
 * "Activation immediate, retracement 2%, best 45355" — show the live trigger
 * and the retracement the way Hyperliquid's app does.
 */
export function formatTriggerCondition(
  o: OrderRow,
  fmt: (px: string) => string = (px) => px
): string {
  if (isTrailingStop(o)) {
    // Seen formats: "Activation immediate, retracement 2%, best 45355" and
    // "Activation above 47000, retracement 500, best waiting".
    const retracement = /retracement\s+([^,]+)/i.exec(o.triggerCondition)?.[1]?.trim()
    const activation = /activation\s+(above|below)\s+([^,]+)/i.exec(o.triggerCondition)
    const parts = [`Trigger: ${Number(o.triggerPx) > 0 ? fmt(o.triggerPx) : '--'}`]
    if (retracement) {
      parts.push(`Retracement: ${retracement.endsWith('%') ? retracement : `${retracement} USDC`}`)
    }
    if (activation) parts.push(`Activates ${activation[1].toLowerCase()} ${activation[2].trim()}`)
    return parts.join(' / ')
  }
  return o.triggerCondition
}

/** Price column: "Market" for market triggers, otherwise the limit price. */
export const formatOpenOrderPrice = (o: OrderRow) => (isMarketTrigger(o) ? 'Market' : o.limitPx)

/** Notional of the order: market triggers are valued at their trigger price. */
export const openOrderValue = (o: OrderRow) =>
  Number(o.sz) * Number(isMarketTrigger(o) && Number(o.triggerPx) > 0 ? o.triggerPx : o.limitPx)

type TriggerOrder = {
  coin: string
  orderType: string
  isTrigger: boolean
  reduceOnly: boolean
  triggerPx: string
}

/**
 * Take-profit and stop-loss prices protecting a position, for the TP/SL
 * column. Reads reduce-only trigger orders on the coin (position TP/SL and
 * plain reduce-only stops alike); trailing stops are not shown here.
 */
export function positionTpsl(
  orders: TriggerOrder[],
  coin: string
): { tp: string | null; sl: string | null; extra: number } {
  const relevant = orders.filter(
    (o) => o.coin === coin && o.isTrigger && o.reduceOnly && !isTrailingStop(o)
  )
  const tps = relevant.filter((o) => /take profit/i.test(o.orderType))
  const sls = relevant.filter((o) => /stop/i.test(o.orderType) && !/take profit/i.test(o.orderType))
  return {
    tp: tps[0]?.triggerPx ?? null,
    sl: sls[0]?.triggerPx ?? null,
    extra: Math.max(0, tps.length - 1) + Math.max(0, sls.length - 1)
  }
}
