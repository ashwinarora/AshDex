import { isEditableOrder, triggerKindOf } from '@/utils/orders/modify'
import { firesImmediately } from '@/utils/orders/trigger'

/** Index of the last bar starting at or before `t` (seconds), or -1 when `t` is before the first bar. */
export function barIndexAtOrBefore(barTimes: number[], t: number): number {
  let lo = 0
  let hi = barTimes.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (barTimes[mid] <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

export type FillLike = { coin: string; side: 'B' | 'A'; sz: string; time: number }
export type FillMarker = { time: number; side: 'B' | 'A'; count: number; size: number }

/**
 * Your fills on this coin, one marker per bar and side (several fills in one
 * bar collapse into a count). Fills older than the loaded history are dropped.
 */
export function fillMarkers(fills: FillLike[], coin: string, barTimes: number[]): FillMarker[] {
  if (barTimes.length === 0) return []
  const byKey = new Map<string, FillMarker>()
  for (const f of fills) {
    if (f.coin !== coin) continue
    const t = f.time / 1000
    const i = barIndexAtOrBefore(barTimes, t)
    if (i < 0) continue
    const key = `${barTimes[i]}-${f.side}`
    const cur = byKey.get(key)
    if (cur) {
      cur.count += 1
      cur.size += Number(f.sz)
    } else byKey.set(key, { time: barTimes[i], side: f.side, count: 1, size: Number(f.sz) })
  }
  return [...byKey.values()].sort((a, b) => a.time - b.time || (a.side === 'B' ? -1 : 1))
}

export type ChartOrder = {
  oid: number
  side: 'B' | 'A'
  sz: string
  limitPx: string
  orderType: string
  isTrigger: boolean
  triggerPx: string
  reduceOnly: boolean
  isPositionTpsl?: boolean
}

export type OrderLineSpec = {
  price: number
  label: string
  /** Colour by the side the order trades. */
  isBuy: boolean
  dashed: boolean
  /** Which field a drag edits; null when the order can't be moved. */
  drag: 'price' | 'triggerPx' | null
}

/** How an open order is drawn on the chart, and whether dragging its line edits it. */
export function orderLineSpec(o: ChartOrder): OrderLineSpec {
  const type = o.orderType.toLowerCase()
  const isTrigger = o.isTrigger || /stop|take profit/.test(type)
  const isBuy = o.side === 'B'
  if (/trailing/.test(type)) {
    return { price: Number(o.triggerPx), label: `Trail ${o.sz}`, isBuy, dashed: true, drag: null }
  }
  if (isTrigger) {
    const label = /take profit/.test(type) ? 'TP' : 'SL'
    return {
      price: Number(o.triggerPx),
      label: `${label} ${o.sz}`,
      isBuy,
      dashed: true,
      drag: isEditableOrder({ ...o, isPositionTpsl: !!o.isPositionTpsl }) ? 'triggerPx' : null
    }
  }
  return {
    price: Number(o.limitPx),
    label: `${isBuy ? 'Buy' : 'Sell'} ${o.sz}`,
    isBuy,
    dashed: false,
    drag: isEditableOrder({ ...o, isPositionTpsl: !!o.isPositionTpsl }) ? 'price' : null
  }
}

/** Snap a drawing's time onto the loaded bars, so another interval doesn't add stray time points. */
export function snapToBar(barTimes: number[], t: number): number | null {
  if (barTimes.length === 0) return null
  const i = barIndexAtOrBefore(barTimes, t)
  return barTimes[Math.max(0, i)]
}

/** The box between two corners, whichever way they were clicked; null if a corner is off the chart. */
export function rectFromCorners(
  a: { x: number | null; y: number | null },
  b: { x: number | null; y: number | null }
): { x: number; y: number; width: number; height: number } | null {
  if (a.x === null || a.y === null || b.x === null || b.y === null) return null
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y)
  }
}

/** Signed PnL as "+$1.23" / "-$0.50". */
export function formatPnl(pnl: number): string {
  const abs = Math.abs(pnl)
  const s =
    abs >= 1000 ? abs.toLocaleString(undefined, { maximumFractionDigits: 0 }) : abs.toFixed(2)
  return `${pnl >= 0 ? '+' : '-'}$${s}`
}

/**
 * Why a dragged order line can't be dropped where it is, or null. A drag is a
 * quick gesture, so it never turns a resting order into an instant fill: a
 * limit can't cross the mid, and a trigger can't land on its firing side.
 */
export function dragProblem(
  o: ChartOrder,
  field: 'price' | 'triggerPx',
  newPx: number,
  { midPx, markPx }: { midPx: number; markPx: number }
): string | null {
  if (!(newPx > 0)) return 'Drop the line on a positive price'
  const isBuy = o.side === 'B'
  if (field === 'price') {
    if (midPx > 0 && (isBuy ? newPx >= midPx : newPx <= midPx)) {
      return `That price is past the market, so the order would fill at once. Edit it in Open Orders if you mean to.`
    }
    return null
  }
  if (
    markPx > 0 &&
    firesImmediately({ isBuy, kind: triggerKindOf(o.orderType), triggerPx: newPx, markPx })
  ) {
    return 'The trigger would fire at once at that price. Edit it in Open Orders if you mean to.'
  }
  return null
}

/** Price on the line through a and b at time t (for extending a ray to the latest bar). */
export function extendLine(
  a: { time: number; price: number },
  b: { time: number; price: number },
  t: number
): number {
  if (b.time === a.time) return b.price
  return a.price + ((b.price - a.price) * (t - a.time)) / (b.time - a.time)
}

/** "Δ +1,234.5 (+2.63%) · 25 bars · 1d 1h" between two chart points. */
export function measureLabel(
  from: { time: number; price: number },
  to: { time: number; price: number },
  bars: number
): string {
  const d = to.price - from.price
  const pct = from.price ? (d / from.price) * 100 : 0
  const secs = Math.abs(to.time - from.time)
  const days = Math.floor(secs / 86_400)
  const hours = Math.floor((secs % 86_400) / 3600)
  const mins = Math.floor((secs % 3600) / 60)
  const span = days ? `${days}d ${hours}h` : hours ? `${hours}h ${mins}m` : `${mins}m`
  const sign = d >= 0 ? '+' : '-'
  const abs = Math.abs(d)
  const num =
    abs >= 1000 ? abs.toLocaleString('en-US', { maximumFractionDigits: 1 }) : abs.toPrecision(5)
  return `Δ ${sign}${num} (${sign}${Math.abs(pct).toFixed(2)}%) · ${bars} bars · ${span}`
}
