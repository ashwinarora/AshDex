import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import {
  isPartialFill,
  orderStatusesOf,
  summarizeOrder,
  type LegLabel,
  type OrderOutcome
} from '@/utils/orders/results'

/**
 * Turn an `order` call's result — or the error it threw — into a per-leg
 * outcome. Returns null when the failure carried no statuses (network error,
 * top-level rejection); the caller should toast it as a plain error.
 */
export function outcomeOf(resultOrError: unknown, labels: LegLabel[]): OrderOutcome | null {
  const statuses = orderStatusesOf(resultOrError)
  return statuses ? summarizeOrder(statuses, labels) : null
}

/**
 * One toast for the main leg, plus one error toast per failed child leg.
 * Returns the main leg's status so callers can do optimistic store updates.
 */
export function reportOrderOutcome({
  outcome,
  toastId,
  requestedSz,
  assetLabel,
  sideLabel,
  limitPrice,
  isImmediate,
  restingText
}: {
  outcome: OrderOutcome
  toastId: string | number
  requestedSz: string
  assetLabel: string
  /** "Long" / "Short" / "Buy" / "Sell" */
  sideLabel: string
  limitPrice: string
  /** Market / IOC orders: an unfilled remainder was cancelled, not left resting. */
  isImmediate: boolean
  /** Replaces the resting-order message, e.g. for trigger orders. */
  restingText?: string
}) {
  const main = outcome.legs[0]?.status
  if (!main) {
    toast.dismiss(toastId)
    return undefined
  }

  if (main.kind === 'error') {
    toastSdkError(main.message, 'Order failed', { id: toastId })
  } else if (main.kind === 'filled') {
    const partial = isImmediate && isPartialFill(requestedSz, main.totalSz)
    const text = partial
      ? `${sideLabel} ${main.totalSz} of ${requestedSz} ${assetLabel} filled at avg ${main.avgPx}`
      : `${sideLabel} ${main.totalSz} ${assetLabel} at avg ${main.avgPx}`
    if (partial) {
      toast.warning(text, {
        id: toastId,
        description: 'Not enough liquidity within your slippage limit. The rest was cancelled.'
      })
    } else {
      toast.success(text, { id: toastId })
    }
  } else if (main.kind === 'resting') {
    toast.success(
      `${restingText ?? `${sideLabel} ${requestedSz} ${assetLabel} @ ${limitPrice}`} · #${main.oid}`,
      { id: toastId }
    )
  } else {
    toast.success('Order placed', { id: toastId })
  }

  // Child legs (TP/SL) can fail on their own; the main leg was reported above.
  outcome.legs.slice(1).forEach(({ label, status }) => {
    if (status.kind !== 'error') return
    toast.error(`${label.toUpperCase()} not placed: ${status.message}`)
  })

  return main
}
