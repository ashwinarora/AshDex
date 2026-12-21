import type { ExchangeClient } from '@nktkas/hyperliquid'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import {
  buildModifiedOrder,
  validateModifiedOrder,
  type EditableOrder
} from '@/utils/orders/modify'
import type { OrderMarket } from '@/hooks/useOrderMarket'

/**
 * Edit a resting order in place via `modify`.
 *
 * `a: true` ("always place") is only sent where the exchange requires it:
 * trigger orders, and limits that would cross the mid. Without it, a cancel
 * that fails because the order filled meanwhile also drops the replacement,
 * so an edit can never double a position.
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
    toast.error(problem)
    return false
  }
  const px = Number(wire.p)
  const crosses = midPx > 0 && (wire.b ? px >= midPx : px <= midPx)
  const alwaysPlace = 'trigger' in wire.t || crosses

  const toastId = toast.loading('Updating order...')
  try {
    await client.modify({ oid: order.oid, order: wire, ...(alwaysPlace ? { a: true } : {}) })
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
