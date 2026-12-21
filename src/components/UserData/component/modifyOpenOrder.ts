import type { ExchangeClient } from '@nktkas/hyperliquid'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import {
  buildModifiedOrder,
  editCrossesBook,
  validateModifiedOrder,
  type EditableOrder
} from '@/utils/orders/modify'
import { orderStatusesOf, parseLegStatus } from '@/utils/orders/results'
import type { OrderMarket } from '@/hooks/useOrderMarket'

/**
 * Edit a resting order.
 *
 * Normally one `modify`, never with `a: true`: that would place the new order
 * even if the old one filled meanwhile, while without it a filled or cancelled
 * order is refused ("Cannot modify canceled or filled order").
 *
 * A limit edited across the book can't go through `modify` (its replacement is
 * post-only, so the exchange would cancel the order and refuse the new one).
 * It is cancelled first, and the new order is placed only once that succeeded,
 * which proves the old one hadn't filled.
 */
export async function modifyOpenOrder({
  client,
  order,
  market,
  edits,
  midPx
}: {
  client: ExchangeClient | null
  order: EditableOrder
  market: OrderMarket
  edits: { price?: number; size?: number; triggerPx?: number }
  midPx: number
}): Promise<boolean> {
  if (!client) return false
  const wire = buildModifiedOrder({ order, assetId: market.assetId, rules: market.rules, edits })
  const problem = validateModifiedOrder(wire, market.rules)
  if (problem) {
    // Unlike new orders (sent; Hyperliquid decides), an edit is checked here:
    // when the exchange refuses the new version it cancels the old one too
    // (live testnet: a $12 order edited to $4 was gone afterwards).
    toast.error(
      /\$10/.test(problem)
        ? `${problem}. Hyperliquid would cancel this order instead of editing it`
        : problem
    )
    return false
  }

  const toastId = toast.loading('Updating order...')
  if (editCrossesBook(wire, midPx)) {
    try {
      await client.cancel({ cancels: [{ a: wire.a, o: order.oid }] })
    } catch (error) {
      toastSdkError(error, 'Order not changed (it may have filled meanwhile)', { id: toastId })
      return false
    }
    // The cloid stays with the cancelled order; the new one goes without it.
    const { a, b, p, s, r, t } = wire
    let resultOrError: unknown
    try {
      resultOrError = await client.order({ grouping: 'na', orders: [{ a, b, p, s, r, t }] })
    } catch (error) {
      resultOrError = error
    }
    const status = parseLegStatus(orderStatusesOf(resultOrError)?.[0])
    if (status.kind === 'filled') {
      toast.success(`Order filled · ${status.totalSz} @ ${status.avgPx}`, { id: toastId })
      return true
    }
    if (status.kind === 'resting') {
      toast.success(`Order updated · ${wire.s} @ ${wire.p}`, { id: toastId })
      return true
    }
    toastSdkError(
      status.kind === 'error' ? status.message : resultOrError,
      'The old order was cancelled, but the new one was not placed',
      { id: toastId }
    )
    return false
  }

  try {
    await client.modify({ oid: order.oid, order: wire })
    const what =
      edits.triggerPx !== undefined
        ? `trigger ${wire.t && 'trigger' in wire.t ? wire.t.trigger.triggerPx : ''}`
        : `${wire.s} @ ${wire.p}`
    toast.success(`Order updated · ${what}`, { id: toastId })
    return true
  } catch (error) {
    toastSdkError(error, 'Error updating order', { id: toastId })
    return false
  }
}
