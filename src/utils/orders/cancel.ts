import { orderStatusesOf } from './results'
import { cleanExchangeMessage } from './validate'

type CancellableOrder = { oid: number; coin: string; children?: { oid: number }[] }

/**
 * The orders a "cancel all" has to send. TP/SL legs attached to an order that
 * is itself being cancelled go with it, so cancelling them too only produces
 * "already canceled" errors (seen live on testnet).
 */
export function cancelTargets<T extends CancellableOrder>(orders: T[]): T[] {
  const ids = new Set(orders.map((o) => o.oid))
  const carried = new Set(
    orders.filter((o) => ids.has(o.oid)).flatMap((o) => (o.children ?? []).map((c) => c.oid))
  )
  return orders.filter((o) => !carried.has(o.oid))
}

const ALREADY_GONE = /never placed, already canceled, or filled/i

/**
 * Reads a cancel response (or the ApiRequestError Hyperliquid throws when any
 * leg fails). An order that is already gone counts as done: the user wanted it
 * off the book, and it is.
 */
export function summarizeCancel(
  resultOrError: unknown,
  count: number
): { done: number; failures: string[] } {
  const statuses = orderStatusesOf(resultOrError)
  if (!statuses) return { done: 0, failures: [] }
  const failures: string[] = []
  let done = 0
  statuses.slice(0, count).forEach((s) => {
    if (s === 'success') done++
    else if (typeof s === 'object' && s !== null && 'error' in s && typeof s.error === 'string') {
      if (ALREADY_GONE.test(s.error)) done++
      else failures.push(cleanExchangeMessage(s.error))
    }
  })
  return { done, failures }
}
