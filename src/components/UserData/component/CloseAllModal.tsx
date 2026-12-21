import React, { useState } from 'react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { formatPrice, getPerpsUniverseIndex } from '@/utils/utils'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { OrderData } from '@/utils/hyperliquid/PlaceOrder'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Button } from '@/components/ui/button'
import HoldButton from '@/components/ui/hold-button'
import { useSettingsStore } from '@/store/SettingsStore'
import { useUserFee } from '@/hooks/useUserFee'
import { useAgentApproval } from '@/context/EstablishConnection'
import { cn } from '@/lib/utils'
import { IconWallet } from '@tabler/icons-react'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useWalletModal } from '@/context/WalletModalContext'
import { normalizeDecimalString } from '@/utils/decimalString'
import { DEFAULT_MARKET_SLIPPAGE_PCT, MARKET_TIF, marketBoundPrice } from '@/utils/orders/price'
import { outcomeOf } from '@/components/Trading/PlaceOrderBox/components/reportOrderOutcome'

interface CloseAllModalProps {
  isOpen: boolean
  onClose: () => void
}

const CloseAllModal: React.FC<CloseAllModalProps> = ({ isOpen, onClose }) => {
  const [selected, setSelected] = useState<'market' | 'limit'>('market')
  const holdToCloseAll = useSettingsStore((st) => st.holdToCloseAll)
  const isRTL = false
  const { clearingHouseState, agentWallet, allMids, sdkL1ActionClient, perpsMeta } =
    useHyperliquidStore(
      useShallow((state) => ({
        clearingHouseState: state.clearingHouseState,
        agentWallet: state.agentWallet,
        allMids: state.allMids,
        sdkL1ActionClient: state.sdkL1ActionClient,
        perpsMeta: state.perpsMeta
      }))
    )
  const { getOrderBuilder } = useUserFee()
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  const handleCloseAll = async () => {
    if (!agentWallet || !clearingHouseState?.assetPositions || !perpsMeta || !sdkL1ActionClient)
      return
    const toastId = toast.loading('Closing all positions...')
    const positions = clearingHouseState.assetPositions.map((p) => p.position)
    const orders: OrderData[] = positions.map((pos) => {
      const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, pos.coin)
      const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
      const szDecimals = perpsMeta.universe[assetIndex].szDecimals
      const isBuy = !(Number(pos.szi) > 0)
      const absSize = Math.abs(Number(pos.szi)).toFixed(szDecimals)
      const mid = allMids[pos.coin]
      // Market: FrontendMarket with Hyperliquid's 8% bound, so an unfilled
      // remainder is cancelled. Limit: a resting GTC order at the mid.
      const price =
        selected === 'market'
          ? marketBoundPrice({
              referencePx: mid,
              isBuy,
              slippagePct: DEFAULT_MARKET_SLIPPAGE_PCT,
              szDecimals
            })
          : formatPrice(Number(mid), szDecimals).toString()
      return {
        assetIndex: assetId,
        isBuy: isBuy,
        reduceOnly: true,
        price,
        size: normalizeDecimalString(absSize),
        orderType: {
          limit: {
            tif: selected === 'market' ? MARKET_TIF : 'Gtc'
          }
        }
      }
    })
    let resultOrError: unknown
    try {
      const builder = getOrderBuilder(true)
      resultOrError = await sdkL1ActionClient.order({
        grouping: 'na',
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
      resultOrError = error
    }
    onClose()
    const outcome = outcomeOf(
      resultOrError,
      positions.map((p) => p.coin)
    )
    if (!outcome) {
      toastSdkError(resultOrError, 'Error closing all positions', { id: toastId })
      return
    }
    // One line per position, so a partial failure is visible per market.
    const failed = outcome.legs.filter((l) => l.status.kind === 'error')
    const done = outcome.legs.length - failed.length
    if (failed.length === 0) {
      toast.success(
        selected === 'market'
          ? `Closed ${done} position${done === 1 ? '' : 's'}`
          : `Placed ${done} close order${done === 1 ? '' : 's'} at mid`,
        { id: toastId }
      )
    } else {
      toast.error(`${failed.length} of ${outcome.legs.length} closes failed`, {
        id: toastId,
        description: failed
          .map((l) => `${l.label}: ${l.status.kind === 'error' ? l.status.message : ''}`)
          .join('\n')
      })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Close All Positions'}</DialogTitle>
        </DialogHeader>
        <DialogDescription className={cn(isRTL && 'text-end')}>
          {'This will close all your positions and cancel their associated TP/SL orders.'}
        </DialogDescription>
        <ToggleGroup
          className="w-full bg-white/10 rounded-md"
          type="single"
          value={selected}
          onValueChange={(value) => {
            if (value === '') {
              return
            }
            setSelected(value as 'market' | 'limit')
          }}
        >
          <ToggleGroupItem value="market" className="w-full rounded-l-md">
            {'Market Close'}
          </ToggleGroupItem>
          <ToggleGroupItem value="limit" className="w-full rounded-r-md">
            {'Limit Close at Mid Price'}
          </ToggleGroupItem>
        </ToggleGroup>
        {!address ? (
          <Button onClick={openConnectWalletModal} size={'sm'} className="flex items-center gap-2">
            <IconWallet className="size-4" />
            <span className="font-semibold">{'Connect Wallet'}</span>
          </Button>
        ) : !isAgentApproved || currentFeeApproval === 0 ? (
          <Button
            onClick={async () => openAgentModal()}
            className="w-full font-semibold cursor-pointer"
          >
            {' '}
            {'Enable Trading'}
          </Button>
        ) : (
          <HoldOrClick
            hold={holdToCloseAll}
            onConfirm={handleCloseAll}
            disabled={!isAgentApproved || currentFeeApproval === 0}
          >
            {selected === 'market' ? 'Confirm Market Close' : 'Confirm Limit Close at Mid Price'}
            {holdToCloseAll ? ' (hold)' : ''}
          </HoldOrClick>
        )}
        <DialogFooter>
          <span className="text-red text-xs text-center w-full">
            {'This will close all your positions and cancel their associated TP/SL orders.'} <br />{' '}
            {'You cannot undo this action.'}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default CloseAllModal

/** The Close All confirm: a plain button, or press-and-hold when Settings asks for it. */
const HoldOrClick = ({
  hold,
  onConfirm,
  disabled,
  children
}: {
  hold: boolean
  onConfirm: () => void
  disabled?: boolean
  children: React.ReactNode
}) =>
  hold ? (
    <HoldButton onConfirm={onConfirm} disabled={disabled} data-testid="close-all-confirm">
      {children}
    </HoldButton>
  ) : (
    <Button onClick={onConfirm} disabled={disabled} data-testid="close-all-confirm">
      {children}
    </Button>
  )
