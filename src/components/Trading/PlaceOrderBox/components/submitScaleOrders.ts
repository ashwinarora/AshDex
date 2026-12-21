import type { ExchangeClient } from '@nktkas/hyperliquid'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import type { OrderBuilder } from '@/utils/treasury/orderBuilder'
import type { ScaleWireOrder } from '@/utils/orders/scale'
import { outcomeOf } from './reportOrderOutcome'

/** Send a scale batch and report every leg: how many rested, filled and failed (and why). */
export async function submitScaleOrders({
  client,
  orders,
  builder,
  leverage
}: {
  client: ExchangeClient | null
  orders: ScaleWireOrder[]
  builder: OrderBuilder
  /** Perps: apply the chosen leverage before placing, as single orders do. */
  leverage?: { asset: number; value: number; isCross: boolean }
}): Promise<boolean> {
  if (!client || orders.length === 0) return false
  const toastId = toast.loading(`Placing ${orders.length} orders...`)
  let resultOrError: unknown
  try {
    if (leverage) {
      await client.updateLeverage({
        asset: leverage.asset,
        isCross: leverage.isCross,
        leverage: leverage.value
      })
    }
    resultOrError = await client.order({ grouping: 'na', builder, orders })
  } catch (error) {
    resultOrError = error
  }
  const outcome = outcomeOf(resultOrError, [])
  if (!outcome) {
    toastSdkError(resultOrError, 'Error placing scale orders', { id: toastId })
    return false
  }
  const count = (kind: string) => outcome.legs.filter((l) => l.status.kind === kind).length
  const resting = count('resting')
  const filled = count('filled')
  const failed = outcome.legs.length - resting - filled
  const parts = [
    resting && `${resting} resting`,
    filled && `${filled} filled`,
    failed && `${failed} failed`
  ].filter(Boolean)
  const summary = `Scale: ${parts.join(', ')}`
  if (failed === 0) {
    toast.success(summary, { id: toastId })
  } else {
    // Group identical reasons ("Order must have minimum value of $10" × 4).
    const reasons = [
      ...new Set(outcome.legs.flatMap((l) => (l.status.kind === 'error' ? [l.status.message] : [])))
    ]
    const show = failed === outcome.legs.length ? toast.error : toast.warning
    show(summary, { id: toastId, description: reasons.join('\n') })
  }
  return failed < outcome.legs.length
}
