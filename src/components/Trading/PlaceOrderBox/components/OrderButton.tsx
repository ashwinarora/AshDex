'use client'
import { useWalletModal } from '@/context/WalletModalContext'
import { useHasTradingAccount } from '@/hooks/useTradingAccount'
import { TPSLType } from './TPSL'
import { useAgentApproval } from '@/context/EstablishConnection'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { IconLoader2, IconWallet } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import useIsSpot from '@/hooks/useIsSpot'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useShallow } from 'zustand/react/shallow'
import { placePerpOrder } from './placePerpOrder'
import { placeSpotOrder } from './placeSpotOrder'
import { useUserFee } from '@/hooks/useUserFee'
import { getMaxAllowedLeverageForNotional } from '@/utils/hyperliquid/marginTables'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { toast } from 'sonner'
import { normalizeDecimalString } from '@/utils/decimalString'
import { MARKET_TIF, type LimitTif } from '@/utils/orders/price'
import { useSettingsStore } from '@/store/SettingsStore'
import { orderProblem } from '@/utils/orders/validate'
import ConfirmOrderModal from './ConfirmOrderModal'

export type StopOrder = {
  isMarket: boolean
  triggerPx: number
  tpsl: 'sl' | 'tp'
}

type OrderButtonProps = {
  selectedAsset: string
  isBuy: boolean
  assetAmount: string
  limitPrice: string
  leverage: number
  isCross: boolean
  /** Time-in-force for limit orders. Market orders always send `FrontendMarket`. */
  tif?: LimitTif
  isReduceOnly: boolean
  tpsl?: TPSLType
  stopOrder?: StopOrder
  isMarket?: boolean
  /** Replaces the default order submit (e.g. trailing stops use their own action). */
  onSubmit?: () => Promise<void>
  /** Button text override. */
  label?: string
  /** The size is above the account's max: a warning, the order can still be sent. */
  overMax?: boolean
  /** The form can't build a valid order (e.g. a missing chase distance). */
  blocked?: boolean
  /** A form-specific warning (e.g. nothing to fill against); the order can still be sent. */
  blockReason?: string | null
}

const OrderButton = ({
  selectedAsset,
  isBuy,
  assetAmount,
  limitPrice,
  leverage,
  isCross,
  tif = 'Gtc',
  isReduceOnly,
  tpsl,
  stopOrder,
  isMarket,
  onSubmit,
  label,
  overMax = false,
  blocked = false,
  blockReason = null
}: OrderButtonProps) => {
  const isConnected = useHasTradingAccount()
  const {
    agentWallet,
    sdkL1ActionClient,
    perpsMeta,
    pushNewOpenOrders,
    pushNewPosition,
    clearingHouseState
  } = useHyperliquidStore(
    useShallow((state) => ({
      agentWallet: state.agentWallet,
      sdkL1ActionClient: state.sdkL1ActionClient,
      perpsMeta: state.perpsMeta,
      pushNewOpenOrders: state.pushNewOpenOrders,
      pushNewPosition: state.pushNewPosition,
      clearingHouseState: state.clearingHouseState
    }))
  )
  const { data: spotMeta, spotKeyToName } = useSpotMeta()
  const { openConnectWalletModal } = useWalletModal()
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  const isSpot = useIsSpot()
  const { getOrderBuilder } = useUserFee()
  // R2-B12: submit-lock so a rapid double-click can't fire two /exchange
  // POSTs. Cleared in the finally of handlePlaceOrder.
  const [isPending, setIsPending] = useState(false)
  const confirmOpenOrder = useSettingsStore((s) => s.confirmOpenOrder)
  const [isConfirming, setIsConfirming] = useState(false)

  // Validation logic moved from parent components
  const isInvalid = useMemo(() => {
    if (isSpot) {
      const formattedLimitPrice = normalizeDecimalString(limitPrice)
      const formattedAssetAmount = normalizeDecimalString(assetAmount)

      return (
        formattedLimitPrice === '0' ||
        formattedLimitPrice === '' ||
        formattedAssetAmount === '0' ||
        formattedAssetAmount === ''
      )
    } else {
      const formattedLimitPrice = normalizeDecimalString(limitPrice)
      const formattedAssetAmount = normalizeDecimalString(assetAmount)

      // Check if TPSL is enabled and both values are empty/zero
      const isTpslInvalid =
        tpsl?.isTpsl && Number(tpsl.takeProfit) === 0 && Number(tpsl.stopLoss) === 0

      const isTriggerMissing = !!stopOrder && !(Number(stopOrder.triggerPx) > 0)

      return (
        formattedLimitPrice === '0' ||
        formattedLimitPrice === '' ||
        formattedAssetAmount === '0' ||
        formattedAssetAmount === '' ||
        isTpslInvalid ||
        isTriggerMissing
      )
    }
  }, [limitPrice, assetAmount, tpsl, isSpot, stopOrder])

  if (!isConnected) {
    return (
      <Button onClick={openConnectWalletModal} className="w-full font-semibold cursor-pointer">
        <IconWallet className="w-4 h-4" /> {'Connect Wallet'}
      </Button>
    )
  }
  if (!isAgentApproved || currentFeeApproval === 0) {
    return (
      <Button
        onClick={async () => openAgentModal()}
        className="w-full font-semibold cursor-pointer"
      >
        {' '}
        {'Enable Trading'}
      </Button>
    )
  }

  const handlePlaceOrder = async () => {
    if (!agentWallet) return
    if (isInvalid) return
    if (isPending) return
    setIsPending(true)
    try {
      if (onSubmit) {
        await onSubmit()
        return
      }
      const builder = getOrderBuilder(isMarket)
      const orderTif = isMarket ? MARKET_TIF : tif
      if (isSpot) {
        if (!spotMeta) return
        await placeSpotOrder({
          sdkL1ActionClient,
          spotMeta,
          selectedAsset,
          isBuy,
          limitPrice,
          assetAmount,
          tif: orderTif,
          tpsl,
          builder,
          spotKeyToName,
          pushNewOpenOrders
        })
      } else {
        if (!perpsMeta) return

        // Preflight: validate leverage against margin tiers using the *updated* notional
        // (existing position + this order) to avoid placing an order that would be rejected.
        const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, selectedAsset)
        const assetUniverse = perpsMeta.universe[assetIndex]

        if (assetUniverse) {
          const formattedLimitPrice = normalizeDecimalString(limitPrice)
          const formattedAssetAmount = normalizeDecimalString(assetAmount)
          const px = Number(formattedLimitPrice)
          const sz = Number(formattedAssetAmount)

          if (
            Number.isFinite(px) &&
            px > 0 &&
            Number.isFinite(sz) &&
            sz > 0 &&
            clearingHouseState
          ) {
            const existingPosition = clearingHouseState.assetPositions?.find(
              (p) => p.position.coin === selectedAsset
            )?.position
            const existingSzi = Number(existingPosition?.szi ?? 0)
            const deltaSzi = sz * (isBuy ? 1 : -1)
            const updatedSzi = existingSzi + deltaSzi
            const updatedNotionalUsd = Math.abs(updatedSzi) * px

            const maxAllowedLeverage = getMaxAllowedLeverageForNotional({
              perpsMeta,
              assetUniverse,
              notional: updatedNotionalUsd
            })

            if (maxAllowedLeverage && leverage > maxAllowedLeverage) {
              toast.error('Leverage exceeds max allowed for your position size', {
                description: `Selected: ${leverage}x • Max: ${maxAllowedLeverage}x • Updated notional: $${updatedNotionalUsd.toLocaleString()}`
              })
              return
            }
          }
        }

        await placePerpOrder({
          sdkL1ActionClient,
          selectedAsset,
          isCross,
          leverage,
          perpsMeta,
          tif: orderTif,
          stopOrder,
          isBuy,
          assetAmount,
          limitPrice,
          isReduceOnly,
          tpsl,
          builder,
          pushNewOpenOrders,
          pushNewPosition
        })
      }
    } finally {
      setIsPending(false)
    }
  }

  // Rules Hyperliquid enforces ($10 minimum, max size, nothing to fill against)
  // are warnings: every well-formed order is sent and the exchange decides.
  const positionSize = Math.abs(
    Number(
      clearingHouseState?.assetPositions?.find((p) => p.position.coin === selectedAsset)?.position
        .szi ?? 0
    )
  )
  const problem = orderProblem({
    size: assetAmount,
    price: limitPrice,
    isReduceOnly,
    positionSize: isSpot ? 0 : positionSize,
    overMax
  })
  // Incomplete forms are the only thing that blocks the button.
  const formReason =
    tpsl?.isTpsl && !(Number(tpsl.takeProfit) > 0) && !(Number(tpsl.stopLoss) > 0)
      ? 'Enter a take-profit or stop-loss price, or clear TP/SL'
      : stopOrder && !(Number(stopOrder.triggerPx) > 0) && Number(assetAmount) > 0
        ? 'Enter a trigger price'
        : null
  // Live testnet: a limit above the max is refused ("Insufficient margin"), but
  // a market order above it fills what the margin allows and cancels the rest.
  const warning =
    overMax && isMarket
      ? 'Above your max: Hyperliquid fills only what your margin allows'
      : (problem ?? blockReason)
  const isDisabled = isInvalid || isPending || blocked
  const priceText = stopOrder
    ? `${stopOrder.isMarket ? 'Market' : limitPrice} when mark ${stopOrder.tpsl === 'tp' ? 'takes profit' : 'stops'} at ${stopOrder.triggerPx}`
    : isMarket
      ? 'Market'
      : limitPrice
  return (
    <>
      <ConfirmOrderModal
        isOpen={isConfirming}
        onClose={() => setIsConfirming(false)}
        onConfirm={() => {
          setIsConfirming(false)
          handlePlaceOrder()
        }}
        action={label ?? (isSpot ? (isBuy ? 'Buy' : 'Sell') : isBuy ? 'Long' : 'Short')}
        isBuy={isBuy}
        size={`${assetAmount} ${selectedAsset}`}
        price={priceText}
      />
      <Button
        onClick={() => (confirmOpenOrder ? setIsConfirming(true) : handlePlaceOrder())}
        className={cn(
          'w-full font-semibold text-white cursor-pointer',
          isDisabled
            ? 'bg-white/10 hover:cursor-not-allowed '
            : isBuy
              ? 'bg-green hover:bg-green/80 '
              : 'bg-red hover:bg-red/80 '
        )}
        disabled={isDisabled}
        variant={isInvalid ? 'destructive' : 'default'}
        data-testid="preorder-submit"
      >
        {/*
        R2-B12: show a spinner while the /exchange POST is in flight so the
        user gets feedback and the button self-disables against double-clicks.
      */}
        {isPending && <IconLoader2 className="size-4 animate-spin" />}
        {label ?? (isSpot ? (isBuy ? 'Buy' : 'Sell') : isBuy ? 'Long' : 'Short')}
      </Button>
      {formReason ? (
        <p className="w-full text-center text-xs text-red" data-testid="order-problem">
          {formReason}
        </p>
      ) : warning ? (
        <p className="w-full text-center text-xs text-yellow-500" data-testid="order-problem">
          {warning}
        </p>
      ) : null}
    </>
  )
}
export default OrderButton
