import React, { useState, useEffect, useMemo } from 'react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { formatPrice, getPerpsUniverseIndex } from '@/utils/utils'
import { trimDecimals } from '@/utils/format'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { IconChevronDown, IconRefresh, IconWallet } from '@tabler/icons-react'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Slider } from '@/components/ui/slider'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { useUserFee } from '@/hooks/useUserFee'
import { useAgentApproval } from '@/context/EstablishConnection'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useWalletModal } from '@/context/WalletModalContext'
import { normalizeDecimalString } from '@/utils/decimalString'
interface LimitCloseModalProps {
  isOpen: boolean
  onClose: () => void
  closingAsset: string
}

const LimitCloseModal: React.FC<LimitCloseModalProps> = ({ isOpen, onClose, closingAsset }) => {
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
  const [price, setPrice] = useState<string>('')
  const [size, setSize] = useState<string>('')
  const [sizeType, setSizeType] = useState<'asset' | 'usd'>('asset')
  const [position, setPosition] = useState<
    ClearinghouseStateResponse['assetPositions'][number]['position'] | null
  >(null)
  const [percent, setPercent] = useState<number>(100)
  const [lastChanged, setLastChanged] = useState<'percent' | 'size' | null>(null)
  const { getOrderBuilder } = useUserFee()
  const isRTL = false
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  useEffect(() => {
    if (clearingHouseState?.assetPositions && closingAsset) {
      const pos = clearingHouseState.assetPositions.find((p) => p.position.coin === closingAsset)
      if (pos) {
        setPosition(pos.position)
        setPrice((prev) => {
          if (prev === '' || prev === undefined) {
            const mid = allMids[closingAsset]
            return mid ? mid.toString() : ''
          }
          return prev
        })
        // BUG-053: trim raw szi on mount too (same gap as MarketCloseModal).
        const assetIndex = perpsMeta ? getPerpsUniverseIndex(perpsMeta.universe, closingAsset) : -1
        const szDecimals = assetIndex >= 0 ? (perpsMeta?.universe[assetIndex]?.szDecimals ?? 0) : 0
        setSize(trimDecimals(Math.abs(Number(pos.position.szi)).toString(), szDecimals))
      }
    }
  }, [clearingHouseState, closingAsset, allMids, perpsMeta])

  // Update size when percent changes
  useEffect(() => {
    if (lastChanged === 'percent' && position) {
      if (!perpsMeta) return
      const absSzi = Math.abs(Number(position.szi))
      const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, position.coin)
      const szDecimals = perpsMeta.universe[assetIndex].szDecimals
      if (sizeType === 'asset') {
        const newSize = (percent / 100) * absSzi
        setSize(trimDecimals(newSize.toString(), szDecimals))
      } else if (sizeType === 'usd' && price) {
        const px = parseFloat(price)
        const usdValue = (percent / 100) * absSzi * px
        setSize(trimDecimals(usdValue.toString(), szDecimals))
      }
    }
  }, [percent, position, sizeType, price, lastChanged, perpsMeta])

  // Update percent when size changes
  useEffect(() => {
    if (lastChanged === 'size' && position) {
      const absSzi = Math.abs(Number(position.szi))
      if (sizeType === 'asset') {
        const sizeNum = parseFloat(size)
        const newPercent = absSzi > 0 ? Math.min(100, Math.max(0, (sizeNum / absSzi) * 100)) : 0
        setPercent(Number.isNaN(newPercent) ? 0 : newPercent)
      } else if (sizeType === 'usd' && price) {
        const px = parseFloat(price)
        const usdNum = parseFloat(size)
        const newPercent =
          absSzi > 0 && px > 0 ? Math.min(100, Math.max(0, (usdNum / (absSzi * px)) * 100)) : 0
        setPercent(Number.isNaN(newPercent) ? 0 : newPercent)
      }
    }
  }, [size, position, sizeType, price, lastChanged])

  // Calculate estimated closed PnL with useMemo
  const estPnl = useMemo(() => {
    if (position && price && size) {
      const closeSize = parseFloat(size)
      const entryPx = position.entryPx
      const closePx = parseFloat(price)
      const isLong = Number(position.szi) > 0
      const pnlPerUnit = isLong
        ? Number(closePx) - Number(entryPx)
        : Number(entryPx) - Number(closePx)
      return closeSize * pnlPerUnit
    }
    return null
  }, [position, price, size])

  const handleClosePosition = async () => {
    if (!agentWallet || !position || !perpsMeta) return

    const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, position.coin)
    const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
    const szDecimals = perpsMeta.universe[assetIndex].szDecimals
    const tif = 'Gtc'
    const isBuy = !(Number(position.szi) > 0)

    let finalSize = size
    if (sizeType === 'usd') {
      const priceNum = parseFloat(price)
      const sizeNum = parseFloat(size)
      finalSize = (sizeNum / priceNum).toFixed(szDecimals)
    } else {
      finalSize = parseFloat(size).toFixed(szDecimals)
    }

    const toastId = toast.loading('Placing limit close...')
    try {
      if (!sdkL1ActionClient) return
      const builder = getOrderBuilder()
      const order = await sdkL1ActionClient.order({
        grouping: 'na',
        builder,
        orders: [
          {
            a: assetId,
            b: isBuy,
            p: formatPrice(Number(price), szDecimals).toString(),
            s: normalizeDecimalString(finalSize),
            r: true,
            t: {
              limit: {
                tif: tif
              }
            }
          }
        ]
      })
      const status = order.response.data.statuses[0]
      if (typeof status === 'object' && 'error' in status) {
        onClose()
        toastSdkError(status.error, 'Close position error', { id: toastId })
      } else if (typeof status === 'object' && 'filled' in status) {
        onClose()
        toast.success(
          `Closed ${status.filled.totalSz} ${position.coin} at avg ${status.filled.avgPx}`,
          {
            id: toastId
          }
        )
      } else if (typeof status === 'object' && 'resting' in status) {
        const resting = status.resting
        if (resting) {
          onClose()
          toast.success(
            `Limit close resting: ${isBuy ? 'buy' : 'sell'} ${normalizeDecimalString(finalSize)} ${position.coin} @ ${price} · #${resting.oid}`,
            { id: toastId }
          )
        }
      }
    } catch (error) {
      onClose()
      toastSdkError(error, 'Error closing position', { id: toastId })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Limit Close'}</DialogTitle>
          <DialogDescription>{'Close your position at a specific price.'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className={cn('text-xs text-start text-white/70', isRTL && 'text-end')}>
              {'Price'}
            </h1>
            <div className={cn('flex w-full items-center gap-2', isRTL && 'flex-row-reverse')}>
              <Input
                type="number"
                value={price}
                className={cn('text-white flex-1 text-start h-9', isRTL && 'text-end')}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={'Enter price'}
              />
              <Button
                onClick={() => {
                  const mid = allMids[closingAsset]
                  if (mid) {
                    setPrice(mid.toString())
                  }
                }}
                variant="outline"
                size="icon"
              >
                <IconRefresh className="size-4" />
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <h1 className={cn('text-xs text-start text-white/70', isRTL && 'text-end')}>
              {'Size'}
            </h1>
            <div className={cn('flex w-full items-center gap-2', isRTL && 'flex-row-reverse')}>
              <Input
                type="number"
                value={size}
                className="text-white flex-1 text-start h-9"
                onChange={(e) => {
                  if (!perpsMeta) return
                  const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, closingAsset)
                  const szDecimals = perpsMeta.universe[assetIndex].szDecimals
                  setSize(trimDecimals(e.target.value, szDecimals))
                  setLastChanged('size')
                }}
                placeholder={'Enter Size'}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-20">
                    <span>{sizeType === 'asset' ? closingAsset : 'USD'}</span>
                    <IconChevronDown className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-20">
                  <DropdownMenuItem onClick={() => setSizeType('asset')}>
                    <span>{closingAsset}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setSizeType('usd')}>
                    <span>{'USD'}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className={cn('flex w-full items-center gap-2 mt-1', isRTL && 'flex-row-reverse')}>
              <Slider
                min={0}
                max={100}
                step={0.01}
                value={[percent]}
                dir={isRTL ? 'rtl' : 'ltr'}
                onValueChange={(value) => {
                  setPercent(Math.round(value[0]))
                  setLastChanged('percent')
                }}
                className="flex-1"
              />
              <div className="flex p-2 rounded-md w-16 items-center justify-center gap-2">
                <span className="text-xs text-white/70">{percent.toFixed(2)}%</span>
              </div>
            </div>
          </div>
        </div>
        <div className={cn('flex items-center gap-2', isRTL && 'flex-row-reverse')}>
          <span className={cn('text-xs text-start text-white/70')}>
            {'Estimated closed PnL (without fees):'}
          </span>
          <span
            className={cn(
              'text-xs text-white/70',
              estPnl
                ? estPnl > 0
                  ? 'text-green'
                  : estPnl < 0
                    ? 'text-red'
                    : 'text-white'
                : 'text-white/70'
            )}
          >
            {estPnl ? (estPnl > 0 ? '+' : '') : ''}$
            {estPnl
              ? estPnl.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })
              : '0.00'}
          </span>
        </div>
        <Separator />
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
            onClick={handleClosePosition}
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

export default LimitCloseModal
