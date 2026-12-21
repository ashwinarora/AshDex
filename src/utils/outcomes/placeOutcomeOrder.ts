import type { ExchangeClient } from '@nktkas/hyperliquid'
import type { OrderBuilder } from '@/utils/treasury/orderBuilder'
import type { FrontendOpenOrdersResponse } from '@nktkas/hyperliquid/api/info'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { orderStatusesOf, parseLegStatus } from '@/utils/orders/results'
import { buildOutcomeOrder, type OutcomeTif, type OutcomeWireOrder } from './order'

export type OutcomeOrderLeg = { price: string; size: string; tif: OutcomeTif }

/**
 * Submit one or more limit legs on a single outcome side. Outcome orders never
 * use TP/SL, reduce-only or priority grouping — `grouping` is always `na`.
 * Mirrors `placeSpotOrder` (optimistic open-order push, HL error surfacing).
 */
export const placeOutcomeOrder = async ({
  sdkL1ActionClient,
  assetId,
  coin,
  sideLabel,
  isBuy,
  legs,
  builder,
  pushNewOpenOrders
}: {
  sdkL1ActionClient: ExchangeClient | null
  assetId: number
  /** `#enc` coin, used for the optimistic open-orders row. */
  coin: string
  /** "Yes" / "No" / "Long"… for toasts. */
  sideLabel: string
  isBuy: boolean
  legs: OutcomeOrderLeg[]
  /** From `useUserFee().getOrderBuilder`; `undefined` sends no builder. */
  builder: OrderBuilder
  pushNewOpenOrders: (order: FrontendOpenOrdersResponse) => void
}): Promise<boolean> => {
  if (!sdkL1ActionClient || legs.length === 0) return false
  const toastId = toast.loading('Placing order...')
  const orders: OutcomeWireOrder[] = legs.map((leg) =>
    buildOutcomeOrder({ assetId, isBuy, price: leg.price, size: leg.size, tif: leg.tif })
  )
  let resultOrError: unknown
  try {
    resultOrError = await sdkL1ActionClient.order({
      grouping: 'na',
      builder,
      orders
    })
  } catch (error) {
    // The SDK throws when any leg fails; the other legs may still have gone through.
    resultOrError = error
  }
  const statuses = orderStatusesOf(resultOrError)
  if (!statuses) {
    toastSdkError(resultOrError, 'Error placing outcome order', { id: toastId })
    return false
  }
  const resting: FrontendOpenOrdersResponse = []
  let filledTotal = 0
  let filledNotional = 0
  let firstError: string | null = null
  statuses.forEach((raw, i) => {
    const leg = legs[i]
    if (!leg) return
    const st = parseLegStatus(raw)
    if (st.kind === 'resting') {
      resting.push({
        oid: st.oid,
        children: [],
        cloid: null,
        triggerPx: '',
        triggerCondition: 'N/A',
        isTrigger: false,
        isPositionTpsl: false,
        reduceOnly: false,
        limitPx: leg.price,
        orderType: 'Limit',
        tif: leg.tif,
        coin,
        side: isBuy ? 'B' : 'A',
        sz: leg.size,
        origSz: leg.size,
        timestamp: Date.now()
      })
    } else if (st.kind === 'filled') {
      filledTotal += Number(st.totalSz)
      filledNotional += Number(st.totalSz) * Number(st.avgPx)
    } else if (st.kind === 'error' && !firstError) {
      firstError = st.message
    }
  })
  if (resting.length > 0) pushNewOpenOrders(resting)
  if (firstError && resting.length === 0 && filledTotal === 0) {
    toastSdkError(firstError, 'Order failed', { id: toastId })
    return false
  }
  if (filledTotal > 0) {
    const avg = filledNotional / filledTotal
    // Immediate legs that didn't fully fill were cancelled by the exchange (live:
    // 25 Yes requested, 20 filled); say so rather than imply the whole size went.
    const immediateRequested = legs
      .filter((leg) => leg.tif === 'Ioc')
      .reduce((sum, leg) => sum + Number(leg.size), 0)
    const unfilled = immediateRequested - filledTotal
    toast.success(
      `${isBuy ? 'Bought' : 'Sold'} ${filledTotal}${unfilled > 0 ? ` of ${immediateRequested}` : ''} ${sideLabel} at avg ${avg.toFixed(4)}${
        unfilled > 0 ? ` · ${unfilled} couldn't fill within your slippage and were cancelled` : ''
      }${resting.length > 0 ? ` · ${resting.length} resting` : ''}`,
      { id: toastId }
    )
  } else {
    toast.success(
      resting.length > 1 ? `${resting.length} orders placed` : 'Order placed successfully',
      { id: toastId }
    )
  }
  if (firstError) toast.warning(`Some legs were rejected: ${firstError}`)
  return true
}
