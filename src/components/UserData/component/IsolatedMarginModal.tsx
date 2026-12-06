import React, { useState } from 'react'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { usePerpTradingAccount } from '@/hooks/usePerpTradingAccount'
import { useShallow } from 'zustand/react/shallow'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import { getPerpsUniverseIndex } from '@/utils/utils'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { IconChevronDown, IconWallet } from '@tabler/icons-react'
import { useAgentApproval } from '@/context/EstablishConnection'
import { toMicroUsd } from '@/utils/vaults'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useWalletModal } from '@/context/WalletModalContext'
interface IsolatedMarginModalProps {
  isOpen: boolean
  onClose: () => void
  asset?: ClearinghouseStateResponse['assetPositions'][number]['position']
}

const IsolatedMarginModal: React.FC<IsolatedMarginModalProps> = ({ isOpen, onClose, asset }) => {
  const { perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      perpsMeta: state.perpsMeta,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const [amount, setAmount] = useState('')
  const [action, setAction] = useState<'Add' | 'Remove'>('Add')
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  const marginAvailable = usePerpTradingAccount().withdrawable
  // Margin above the position's initial margin at its leverage can come out.
  const removable = asset
    ? Math.max(
        0,
        Number(asset.marginUsed) - Number(asset.positionValue) / Math.max(1, asset.leverage.value)
      )
    : 0
  const available = action === 'Add' ? marginAvailable : removable
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  const handleMarginChange = async () => {
    if (!asset) return
    const isBuy = Number(asset.szi) > 0
    const toastId = toast.loading('Updating margin...')
    // Exact micro-USD from the typed string: Number('2.01') * 1e6 is
    // 2009999.9999999998, which the SDK rejects as not an integer.
    const realAmount = toMicroUsd(amount)
    if (realAmount === null) {
      toast.error('Enter an amount', { id: toastId })
      return
    }
    try {
      if (!sdkL1ActionClient) return
      if (!perpsMeta) return
      const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, asset.coin)
      const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
      await sdkL1ActionClient.updateIsolatedMargin({
        asset: assetId,
        isBuy: isBuy,
        ntli: action === 'Add' ? realAmount : -realAmount
      })
      onClose()
      toast.success('Margin updated successfully', {
        id: toastId
      })
    } catch (error) {
      onClose()
      toastSdkError(error, 'Error updating isolated margin', { id: toastId })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Adjust Margin'}</DialogTitle>
          <DialogDescription>
            {
              'Decrease the chance of liquidation by adding more margin or remove excess margin to use for other positions.'
            }
          </DialogDescription>
        </DialogHeader>
        <Separator />
        <div className="flex flex-col gap-4">
          <div className="flex justify-between items-center text-xs">
            <span className="text-white/70">
              {'Current margin for'} {asset?.coin}-USD
            </span>
            <span className="font-medium text-white">
              {Number(asset?.marginUsed ?? 0).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              })}{' '}
              USD
            </span>
          </div>
          <div className="flex justify-between items-center text-xs">
            <span className="text-white/70">
              {action === 'Add' ? 'Margin available to add' : 'Margin available to remove'}
            </span>
            <span className="font-medium text-white">
              {available.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              })}{' '}
              USD
            </span>
          </div>
        </div>
        <Separator />
        <div className="flex flex-col text-xs text-white/70 w-full gap-2">
          <div className="flex items-center justify-between">
            <span>{'Amount'}</span>
            <Button
              variant={'link'}
              className="p-0 h-fit"
              onClick={() => setAmount((Math.floor(available * 100) / 100).toFixed(2))}
            >
              {'Max'}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              value={amount}
              className="h-10 text-start text-white"
              onChange={(e) => setAmount(e.target.value)}
              placeholder={'Amount'}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant={'outline'} className="w-24">
                  {action}
                  <IconChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-20">
                <DropdownMenuItem onClick={() => setAction('Add')}>{'Add'}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAction('Remove')}>{'Remove'}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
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
          <Button
            onClick={handleMarginChange}
            className="w-full"
            disabled={!isAgentApproved || currentFeeApproval === 0}
          >
            {'Confirm'}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default IsolatedMarginModal
