import { ExchangeClient } from '@nktkas/hyperliquid'
import type { OrderBuilder } from '@/utils/treasury/orderBuilder'
import type {
  ClearinghouseStateResponse,
  FrontendOpenOrdersResponse
} from '@nktkas/hyperliquid/api/info'
import { TPSLType } from './TPSL'
import { formatPrice, getPerpsUniverseIndex } from '@/utils/utils'
import { OrderData } from '@/utils/hyperliquid/PlaceOrder'
import { StopOrder } from './OrderButton'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { normalizeDecimalString } from '@/utils/decimalString'
import type { OrderTif } from '@/utils/orders/price'
import type { LegLabel } from '@/utils/orders/results'
import { outcomeOf, reportOrderOutcome } from './reportOrderOutcome'
import { isIsolatedOnly, type MergedPerpMeta } from '@/utils/hip3'
import { splitPerpCoin } from '@/utils/hip3'

export const placePerpOrder = async ({
  sdkL1ActionClient,
  selectedAsset,
  isCross,
  leverage,
  perpsMeta,
  tif,
  stopOrder,
  isBuy,
  assetAmount,
  limitPrice,
  isReduceOnly,
  tpsl,
  builder,
  pushNewOpenOrders,
  pushNewPosition
}: {
  sdkL1ActionClient: ExchangeClient | null
  selectedAsset: string
  isCross: boolean
  leverage: number
  perpsMeta: MergedPerpMeta | null
  /** Ignored for trigger (stop / take) orders. */
  tif: OrderTif
  isBuy: boolean
  assetAmount: string
  limitPrice: string
  isReduceOnly: boolean
  /** From `useUserFee().getOrderBuilder`; `undefined` sends no builder. */
  builder: OrderBuilder
  tpsl?: TPSLType
  stopOrder?: StopOrder
  pushNewOpenOrders: (order: FrontendOpenOrdersResponse) => void
  pushNewPosition: (postion: ClearinghouseStateResponse['assetPositions'][number]) => void
}) => {
  if (!perpsMeta) return
  const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)
  const assetUniverse = perpsMeta.universe[assetIndex]
  const szDecimals = assetUniverse.szDecimals
  // Exchange asset id: differs from the universe index for HIP-3 markets.
  const assetId = assetUniverse.assetId ?? assetIndex
  const orders: OrderData[] = []
  const labels: LegLabel[] = []
  const formattedSize = normalizeDecimalString(assetAmount)

  if (stopOrder) {
    const { isMarket, triggerPx, tpsl } = stopOrder
    // For a Stop *Market* order the limit price the user (never) enters is
    // meaningless — Hyperliquid implements market-on-trigger as a stop-limit
    // whose limit is an aggressive slippage-buffered price relative to the
    // trigger. Mirroring the TP/SL close logic below (8 % worst-case), we
    // set: buy → triggerPx × 1.08, sell → triggerPx × 0.92. For Stop Limit
    // (isMarket=false) we keep the user's chosen limit price.
    const marketLimitMultiplier = isBuy ? 1.08 : 0.92
    const stopLimitPrice = isMarket
      ? formatPrice(Number(triggerPx) * marketLimitMultiplier, szDecimals).toString()
      : limitPrice
    orders.push({
      assetIndex: assetId,
      isBuy: isBuy,
      price: stopLimitPrice,
      size: formattedSize,
      reduceOnly: isReduceOnly,
      orderType: {
        trigger: {
          isMarket: isMarket,
          triggerPx: formatPrice(triggerPx, szDecimals).toString(),
          tpsl: tpsl
        }
      }
    })
  } else {
    orders.push({
      assetIndex: assetId,
      isBuy: isBuy,
      price: limitPrice,
      size: formattedSize,
      reduceOnly: isReduceOnly,
      orderType: {
        limit: {
          tif: tif
        }
      }
    })
  }
  labels.push('main')
  if (tpsl?.isTpsl) {
    // Use an 8% worst-case buffer for TP/SL market orders, matching Hyperliquid behavior
    const tpslLimitPxMultiplier = isBuy ? 0.92 : 1.08
    if (Number(tpsl.stopLoss) > 0) {
      orders.push({
        assetIndex: assetId,
        isBuy: !isBuy,
        price: formatPrice(Number(tpsl.stopLoss) * tpslLimitPxMultiplier, szDecimals).toString(),
        size: formattedSize,
        reduceOnly: true,
        orderType: {
          trigger: {
            isMarket: true,
            triggerPx: formatPrice(Number(tpsl.stopLoss), szDecimals).toString(),
            tpsl: 'sl'
          }
        }
      })
      labels.push('sl')
    }
    if (Number(tpsl.takeProfit) > 0) {
      orders.push({
        assetIndex: assetId,
        isBuy: !isBuy,
        price: formatPrice(Number(tpsl.takeProfit) * tpslLimitPxMultiplier, szDecimals).toString(),
        size: formattedSize,
        reduceOnly: true,
        orderType: {
          trigger: {
            isMarket: true,
            triggerPx: formatPrice(Number(tpsl.takeProfit), szDecimals).toString(),
            tpsl: 'tp'
          }
        }
      })
      labels.push('tp')
    }
  }
  const toastId = toast.loading('Loading...')
  if (!sdkL1ActionClient) {
    toast.dismiss(toastId)
    return
  }
  let resultOrError: unknown
  try {
    await sdkL1ActionClient.updateLeverage({
      asset: assetId,
      // Isolated-only (some HIP-3) markets reject cross.
      isCross: isCross && !isIsolatedOnly(assetUniverse),
      leverage: leverage
    })
  } catch (error) {
    toastSdkError(error, 'Error updating leverage', { id: toastId })
    return
  }
  try {
    resultOrError = await sdkL1ActionClient.order({
      grouping: tpsl?.isTpsl ? 'normalTpsl' : 'na',
      builder,
      orders: orders.map((order) => ({
        a: order.assetIndex,
        b: order.isBuy,
        p: order.price,
        s: order.size,
        r: order.reduceOnly,
        t: order.orderType
      }))
    })
  } catch (error) {
    // The SDK throws when any leg fails, even if the entry filled. Read the
    // statuses back out of the error before treating it as a failure.
    resultOrError = error
  }

  const outcome = outcomeOf(resultOrError, labels)
  if (!outcome) {
    toastSdkError(resultOrError, 'Error placing Perp order', { id: toastId })
    return
  }

  const assetName = splitPerpCoin(selectedAsset.split('-')[0]).base
  const main = reportOrderOutcome({
    outcome,
    toastId,
    requestedSz: formattedSize,
    assetLabel: assetName,
    // A reduce-only order closes, it doesn't open a long or short.
    sideLabel: isReduceOnly
      ? isBuy
        ? 'Closed short · bought'
        : 'Closed long · sold'
      : isBuy
        ? 'Long'
        : 'Short',
    limitPrice,
    isImmediate: !stopOrder && (tif === 'FrontendMarket' || tif === 'Ioc'),
    restingText: stopOrder
      ? `${stopOrder.tpsl === 'tp' ? 'Take' : 'Stop'} ${stopOrder.isMarket ? 'Market' : `Limit ${limitPrice}`} ${isBuy ? 'buy' : 'sell'} ${formattedSize} ${assetName} · triggers at ${formatPrice(Number(stopOrder.triggerPx), szDecimals)}`
      : undefined
  })

  // A reduce-only fill closes (part of) a position; it never opens one.
  if (main?.kind === 'filled' && !isReduceOnly) {
    pushNewPosition({
      type: 'oneWay',
      position: {
        coin: selectedAsset,
        entryPx: main.avgPx,
        leverage: isCross
          ? { type: 'cross', value: leverage }
          : { type: 'isolated', value: leverage, rawUsd: '0' },
        liquidationPx: '',
        marginUsed: '',
        maxLeverage: 0,
        positionValue: (Number(main.totalSz) * Number(main.avgPx)).toString(),
        szi: (Number(main.totalSz) * (isBuy ? 1 : -1)).toString(),
        unrealizedPnl: '',
        returnOnEquity: '',
        cumFunding: {
          allTime: '',
          sinceOpen: '',
          sinceChange: ''
        }
      }
    })
  }

  // Optimistic rows for legs that came back with a real resting oid. TP/SL
  // children of a resting entry come back as "waitingForFill" (no oid); the
  // openOrders WS feed adds them a moment later.
  const openOrders: FrontendOpenOrdersResponse = []
  outcome.legs.forEach(({ label, status }, i) => {
    if (status.kind !== 'resting') return
    const order = orders[i]
    const trigger = 'trigger' in order.orderType ? order.orderType.trigger : null
    openOrders.push({
      oid: status.oid,
      children: [],
      cloid: null,
      triggerPx: trigger?.triggerPx ?? '',
      triggerCondition: trigger ? `Triggers at ${trigger.triggerPx}` : 'N/A',
      isTrigger: !!trigger,
      isPositionTpsl: false,
      reduceOnly: order.reduceOnly,
      tif: trigger ? null : tif,
      coin: selectedAsset,
      side: order.isBuy ? 'B' : 'A',
      sz: order.size,
      origSz: order.size,
      limitPx: order.price,
      orderType: trigger
        ? label === 'tp' || trigger.tpsl === 'tp'
          ? trigger.isMarket
            ? 'Take Profit Market'
            : 'Take Profit Limit'
          : trigger.isMarket
            ? 'Stop Market'
            : 'Stop Limit'
        : 'Limit',
      timestamp: Date.now()
    })
  })
  if (openOrders.length) pushNewOpenOrders(openOrders)
}
