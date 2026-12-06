import React, { useState, useEffect, useMemo } from 'react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { trimDecimals } from '@/utils/format'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import { Button } from '@/components/ui/button'
import { IconChevronDown, IconWallet } from '@tabler/icons-react'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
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
import { DEFAULT_MARKET_SLIPPAGE_PCT, MARKET_TIF, marketBoundPrice } from '@/utils/orders/price'
import {
  outcomeOf,
  reportOrderOutcome
} from '@/components/Trading/PlaceOrderBox/components/reportOrderOutcome'
import { splitPerpCoin } from '@/utils/hip3'
interface MarketCloseModalProps {
  isOpen: boolean
  onClose: () => void
  closingAsset: string
}

const MarketCloseModal: React.FC<MarketCloseModalProps> = ({ isOpen, onClose, closingAsset }) => {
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
  const [size, setSize] = useState<string>('')
  const [sizeType, setSizeType] = useState<'asset' | 'usd'>('asset')
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  const [position, setPosition] = useState<
    ClearinghouseStateResponse['assetPositions'][number]['position'] | null
  >(null)
  const [percent, setPercent] = useState<number>(100)
  const [lastChanged, setLastChanged] = useState<'percent' | 'size' | null>(null)
  const { getOrderBuilder } = useUserFee()
  const isRTL = false
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  useEffect(() => {
    if (clearingHouseState?.assetPositions && closingAsset && perpsMeta) {
      const pos = clearingHouseState.assetPositions.find((p) => p.position.coin === closingAsset)
      if (pos) {
        setPosition(pos.position)
        // BUG-053: trim raw szi to szDecimals here too — otherwise a
        // Float32-quantised value like "0.10000000149011612" leaks into the
        // input on mount (before the percent-change effect gets a chance
        // to rewrite it).
        const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, closingAsset)
        const szDecimals = perpsMeta.universe[assetIndex]?.szDecimals ?? 0
        setSize(trimDecimals(Math.abs(Number(pos.position.szi)).toString(), szDecimals))
      }
    }
  }, [clearingHouseState, closingAsset, perpsMeta])

  useEffect(() => {
    if (lastChanged === 'percent' && position) {
      if (!perpsMeta) return
      const absSzi = Math.abs(Number(position.szi))
      const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, position.coin)
      const szDecimals = perpsMeta.universe[assetIndex].szDecimals
      if (sizeType === 'asset') {
        const newSize = (percent / 100) * absSzi
        setSize(trimDecimals(newSize.toString(), szDecimals))
      } else if (sizeType === 'usd' && allMids[position.coin]) {
        const px = allMids[position.coin]
        const usdValue = (percent / 100) * absSzi * Number(px)
        setSize(trimDecimals(usdValue.toString(), szDecimals))
      }
    }
  }, [percent, position, sizeType, allMids, lastChanged, perpsMeta])

  useEffect(() => {
    if (lastChanged === 'size' && position) {
      if (!perpsMeta) return
      const absSzi = Math.abs(Number(position.szi))
      if (sizeType === 'asset') {
        const sizeNum = parseFloat(size)
        const newPercent = absSzi > 0 ? Math.min(100, Math.max(0, (sizeNum / absSzi) * 100)) : 0
        setPercent(Number.isNaN(newPercent) ? 0 : newPercent)
      } else if (sizeType === 'usd' && allMids[position.coin]) {
        const px = allMids[position.coin]
        const usdNum = parseFloat(size)
        const newPercent =
          absSzi > 0 && Number(px) > 0
            ? Math.min(100, Math.max(0, (usdNum / (absSzi * Number(px))) * 100))
            : 0
        setPercent(Number.isNaN(newPercent) ? 0 : newPercent)
      }
    }
  }, [size, position, sizeType, allMids, lastChanged])

  // Calculate estimated closed PnL with useMemo
  const estPnl = useMemo(() => {
    if (position && size && allMids[position.coin]) {
      const closeSize = parseFloat(size)
      const entryPx = position.entryPx
      const closePx = allMids[position.coin]
      const isLong = Number(position.szi) > 0
      const pnlPerUnit = isLong
        ? Number(closePx) - Number(entryPx)
        : Number(entryPx) - Number(closePx)
      return closeSize * pnlPerUnit
    }
    return null
  }, [position, size, allMids])

  const handleClosePosition = async () => {
    if (!agentWallet || !position || !perpsMeta) return

    const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, position.coin)
    const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
    const szDecimals = perpsMeta.universe[assetIndex].szDecimals
    const isBuy = !(Number(position.szi) > 0)
    const mid = allMids[position.coin]
    // Worst acceptable price, sent as FrontendMarket: whatever can't fill
    // within it is cancelled instead of resting on the book.
    const price = marketBoundPrice({
      referencePx: mid,
      isBuy,
      slippagePct: DEFAULT_MARKET_SLIPPAGE_PCT,
      szDecimals
    })
    let finalSize = size
    if (sizeType === 'usd') {
      // USD → coin uses the expected fill (mid), not the slippage bound.
      finalSize = (parseFloat(size) / Number(mid)).toFixed(szDecimals)
    } else {
      finalSize = parseFloat(size).toFixed(szDecimals)
    }
    const requestedSz = normalizeDecimalString(finalSize)

    const toastId = toast.loading('Closing position...')
    if (!sdkL1ActionClient || !price) {
      toast.dismiss(toastId)
      return
    }
    let resultOrError: unknown
    try {
      const builder = getOrderBuilder(true)
      resultOrError = await sdkL1ActionClient.order({
        grouping: 'na',
        builder,
        orders: [
          {
            a: assetId,
            b: isBuy,
            p: price,
            s: requestedSz,
            r: true,
            t: { limit: { tif: MARKET_TIF } }
          }
        ]
      })
    } catch (error) {
      resultOrError = error
    }
    onClose()
    const outcome = outcomeOf(resultOrError, ['main'])
    if (!outcome) {
      toastSdkError(resultOrError, 'Error closing position', { id: toastId })
      return
    }
    reportOrderOutcome({
      outcome,
      toastId,
      requestedSz,
      assetLabel: splitPerpCoin(position.coin).base,
      sideLabel: 'Closed',
      limitPrice: price,
      isImmediate: true
    })
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Market Close'}</DialogTitle>
          <DialogDescription>
            {'Close your position at the current market price.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className={cn('text-xs text-start text-white/70', isRTL && 'text-end')}>
              {'Size'}
            </h1>
            <div className={cn('flex w-full items-center gap-2', isRTL && 'flex-row-reverse')}>
              <Input
                type="number"
                value={size}
                className={cn('text-white flex-1 text-start h-9', isRTL && 'text-end')}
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
                    <span>USD</span>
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
          <span className="text-xs text-white/70">{'Estimated closed PnL (without fees):'}</span>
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

export default MarketCloseModal
