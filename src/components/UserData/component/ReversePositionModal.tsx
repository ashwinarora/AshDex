'use client'
import { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '@/store/SettingsStore'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { useUserFee } from '@/hooks/useUserFee'
import { toastSdkError } from '@/lib/toastSdkError'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'
import { DEFAULT_MARKET_SLIPPAGE_PCT, MARKET_TIF, marketBoundPrice } from '@/utils/orders/price'
import { reversePositionSize } from '@/utils/orders/reverse'
import {
  outcomeOf,
  reportOrderOutcome
} from '@/components/Trading/PlaceOrderBox/components/reportOrderOutcome'
import { splitPerpCoin } from '@/utils/hip3'

type Position = ClearinghouseStateResponse['assetPositions'][number]['position']

/**
 * Flip a position: one market order for twice its size in the other
 * direction (closes it, then opens the same size the other way). Sent as
 * FrontendMarket with Hyperliquid's 8% bound, so a thin book can leave the
 * flip partial but never a resting remainder.
 */
const ReversePositionModal = ({
  isOpen,
  onClose,
  position
}: {
  isOpen: boolean
  onClose: () => void
  position?: Position
}) => {
  const { allMids, perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((s) => ({
      allMids: s.allMids,
      perpsMeta: s.perpsMeta,
      sdkL1ActionClient: s.sdkL1ActionClient
    }))
  )
  const { getOrderBuilder } = useUserFee()
  const [busy, setBusy] = useState(false)
  // Settings → "Confirm position reversal" off: reverse as soon as it's asked for.
  const skipConfirm = useSettingsStore((s) => !s.confirmReverse)
  const autoSent = useRef(false)
  const submitRef = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    if (!isOpen) autoSent.current = false
    else if (skipConfirm && position && !autoSent.current) {
      autoSent.current = true
      void submitRef.current()
    }
  }, [isOpen, skipConfirm, position])
  if (!position) return null

  const coin = position.coin
  const isLong = Number(position.szi) > 0
  const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], coin)
  const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
  const szDecimals = perpsMeta?.universe[assetIndex]?.szDecimals ?? 0
  const orderSize = reversePositionSize(position.szi, szDecimals)
  const absSize = normalizeDecimalString(Math.abs(Number(position.szi)).toFixed(szDecimals))

  const submit = async () => {
    // Always close on the way out: with confirmation off the dialog is never
    // shown, and an `isOpen` left true would swallow the next Reverse click.
    if (!sdkL1ActionClient || assetIndex < 0) {
      toast.error('Trading is not ready yet; try again in a moment')
      onClose()
      return
    }
    const price = marketBoundPrice({
      referencePx: allMids[coin],
      isBuy: !isLong,
      slippagePct: DEFAULT_MARKET_SLIPPAGE_PCT,
      szDecimals
    })
    if (!price) {
      toast.error(`No market price for ${splitPerpCoin(coin).base} yet; try again in a moment`)
      onClose()
      return
    }
    setBusy(true)
    const toastId = toast.loading('Reversing position...')
    let resultOrError: unknown
    try {
      resultOrError = await sdkL1ActionClient.order({
        grouping: 'na',
        builder: getOrderBuilder(true),
        orders: [
          {
            a: assetId,
            b: !isLong,
            p: price,
            s: orderSize,
            r: false,
            t: { limit: { tif: MARKET_TIF } }
          }
        ]
      })
    } catch (error) {
      resultOrError = error
    }
    setBusy(false)
    onClose()
    const outcome = outcomeOf(resultOrError, ['main'])
    if (!outcome) {
      toastSdkError(resultOrError, 'Error reversing position', { id: toastId })
      return
    }
    reportOrderOutcome({
      outcome,
      toastId,
      requestedSz: orderSize,
      assetLabel: splitPerpCoin(coin).base,
      sideLabel: isLong ? 'Reversed to short · sold' : 'Reversed to long · bought',
      limitPrice: price,
      isImmediate: true
    })
  }

  submitRef.current = submit

  return (
    <Dialog open={isOpen && !skipConfirm} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Reverse Position'}</DialogTitle>
          <DialogDescription>
            {`Turns your ${absSize} ${coin} ${isLong ? 'long' : 'short'} into a ${absSize} ${coin} ${isLong ? 'short' : 'long'} with one market ${isLong ? 'sell' : 'buy'} of ${orderSize} ${coin}.`}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-white/60">
          {
            'Up to 8% slippage. If the book can’t fill all of it, the rest is cancelled and you may end up partly reversed. TP/SL orders tied to the old position are cancelled by the exchange when it closes.'
          }
        </p>
        <DialogFooter>
          <Button
            className="w-full"
            disabled={busy || !orderSize || Number(orderSize) === 0}
            onClick={submit}
            data-testid="reverse-confirm"
          >
            {`Reverse to ${isLong ? 'Short' : 'Long'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default ReversePositionModal
