import type { ExchangeClient } from '@nktkas/hyperliquid'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { sendL1Action } from '@/utils/hyperliquid/sendL1Action'
import { buildTrailingStopAction, type Retracement } from '@/utils/orders/trailingStop'

type TrailingStopResponse = { response?: { data?: { oid?: number } } }

/**
 * Place a protocol-native trailing stop (perps only). Hyperliquid triggers a
 * stop-market order once the mark retraces by `retracement` from its best
 * level since activation. The action carries no builder fee.
 */
export async function placeTrailingStop({
  client,
  asset,
  coin,
  isBuy,
  size,
  reduceOnly,
  retracement,
  activationPx,
  szDecimals,
  leverage
}: {
  client: ExchangeClient | null
  asset: number
  coin: string
  isBuy: boolean
  size: string
  reduceOnly: boolean
  retracement: Retracement
  activationPx: number | null
  szDecimals: number
  /** When opening (not reduce-only), apply the chosen leverage first, as other order types do. */
  leverage?: { value: number; isCross: boolean }
}): Promise<number | null> {
  if (!client) return null
  const toastId = toast.loading('Placing trailing stop...')
  try {
    if (leverage && !reduceOnly) {
      await client.updateLeverage({ asset, isCross: leverage.isCross, leverage: leverage.value })
    }
    const action = buildTrailingStopAction({
      asset,
      isBuy,
      size,
      reduceOnly,
      retracement,
      activationPx,
      szDecimals
    })
    const res = await sendL1Action<TrailingStopResponse>(client, action)
    const oid = res.response?.data?.oid ?? null
    const distance =
      retracement.mode === 'pct' ? `${retracement.value}%` : `${retracement.value} USDC`
    toast.success(
      `Trailing stop ${isBuy ? 'buy' : 'sell'} ${size} ${coin} · ${distance}${oid ? ` · #${oid}` : ''}`,
      { id: toastId }
    )
    return oid
  } catch (error) {
    toastSdkError(error, 'Error placing trailing stop', { id: toastId })
    return null
  }
}
