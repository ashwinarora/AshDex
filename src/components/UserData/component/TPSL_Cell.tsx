import React, { useMemo, useState } from 'react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { IconChevronDown } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { validateTpslDirection } from '@/utils/tpslValidation'
import { getFormattedPrice, getPerpsUniverseIndex } from '@/utils/utils'
import { OrderData } from '@/utils/hyperliquid/PlaceOrder'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useUserFee } from '@/hooks/useUserFee'

interface TPSLCellProps {
  asset: string
  tpslAsset?: ClearinghouseStateResponse['assetPositions'][number]['position']
  isOpen: boolean
  onClose: () => void
}

function calculatePnL(
  position: ClearinghouseStateResponse['assetPositions'][number]['position'],
  triggerPrice: number
): { profitPercentage: number; profitAmount: number } {
  const {
    entryPx,
    leverage: { value: lev },
    marginUsed
  } = position

  const delta = Number(triggerPrice) - Number(entryPx)
  const profitPercentage = (delta / Number(entryPx)) * Number(lev)
  const profitAmount = Number(marginUsed) * profitPercentage

  return {
    profitPercentage: Number((profitPercentage * 100).toFixed(2)),
    profitAmount: Number(profitAmount.toFixed(2))
  }
}

function calculateTriggerFromPercentage(
  position: ClearinghouseStateResponse['assetPositions'][number]['position'],
  profitPercentage: number
): { triggerPrice: number; profitAmount: number } {
  const {
    entryPx,
    leverage: { value: lev },
    marginUsed
  } = position

  const deltaPrice = (Number(profitPercentage) * Number(entryPx)) / Number(lev)
  const triggerPrice = Number(entryPx) + Number(deltaPrice)
  const profitAmount = Number(marginUsed) * Number(profitPercentage)

  return { triggerPrice, profitAmount }
}

function calculateTriggerFromAmount(
  position: ClearinghouseStateResponse['assetPositions'][number]['position'],
  profitAmount: number
): { triggerPrice: number; profitPercentage: number } {
  const entryPx = position.entryPx
  const positionSize = Number(position.szi)
  const deltaPrice = profitAmount / positionSize
  const triggerPrice = Number(entryPx) + Number(deltaPrice)
  const profitPercentage = (Number(deltaPrice) / Number(entryPx)) * 100
  return {
    triggerPrice: Number(triggerPrice.toFixed(4)),
    profitPercentage: Number(profitPercentage.toFixed(2))
  }
}

const TPSL_Cell: React.FC<TPSLCellProps> = ({
  asset,
  tpslAsset,
  isOpen,
  onClose
}: TPSLCellProps) => {
  const [tpTriggerPrice, setTpTriggerPrice] = useState('')
  const [slTriggerPrice, setSlTriggerPrice] = useState('')
  const [tpValue, setTpValue] = useState('')
  const [slValue, setSlValue] = useState('')
  const [tpPercent, setTpPercent] = useState('')
  const [slPercent, setSlPercent] = useState('')
  const [tpMode, setTpMode] = useState<'$' | '%'>('%')
  const [slMode, setSlMode] = useState<'$' | '%'>('%')
  const [configureAmount, setConfigureAmount] = useState(false)
  const [amount, setAmount] = useState('')
  const [limitPrice, setLimitPrice] = useState(false)
  const [tpLimitPrice, setTpLimitPrice] = useState('')
  const [slLimitPrice, setSlLimitPrice] = useState('')
  const isRTL = false

  const { perpAssetContext, agentWallet, perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      perpAssetContext: state.perpAssetContext,
      agentWallet: state.agentWallet,
      perpsMeta: state.perpsMeta,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const { getOrderBuilder } = useUserFee()

  const assetCtx = useMemo(() => {
    if (!tpslAsset) return null
    const assetIndex = perpsMeta?.universe.findIndex((item) => item.name === tpslAsset.coin)
    // Same BUG-007 shape: `assetIndex ? ...` treats 0 as "not found" and
    // returns null. Every asset at perps index 0 (SOL on testnet, historically)
    // would fall into the null branch, cascading to `Number(undefined) = NaN`
    // in the Mark Price render (BUG-021). Explicit undefined/negative gate.
    if (assetIndex === undefined || assetIndex < 0) return null
    return perpAssetContext[assetIndex] ?? null
  }, [perpAssetContext, tpslAsset?.coin, perpsMeta])

  const entryPrice = Number(tpslAsset?.entryPx ?? 0)
  // BUG-021: `Number(undefined) = NaN`. Fall back to entry so the dialog
  // is usable even before the live mark tick arrives. The mark cell renders
  // "—" when neither value is finite (see JSX below).
  const rawMark = Number(assetCtx?.markPx)
  const markPrice = Number.isFinite(rawMark) ? rawMark : entryPrice
  const hasLiveMark = Number.isFinite(rawMark)
  const position = Number(tpslAsset?.szi ?? 0)
  const isLong = position > 0
  // R3-B14: direction guard delegated to a pure fn so it's unit-testable.
  // See src/utils/tpslValidation.ts for cases.
  const {
    tpValid: tpDirectionValid,
    slValid: slDirectionValid,
    bothEmpty
  } = validateTpslDirection({
    isLong,
    entryPrice,
    tpTriggerPrice,
    slTriggerPrice
  })
  const canConfirm = !bothEmpty && tpDirectionValid && slDirectionValid

  const handleTpPriceChange = (value: string) => {
    setTpTriggerPrice(value)
    if (value && tpslAsset) {
      const { profitPercentage, profitAmount } = calculatePnL(tpslAsset, Number(value))
      setTpPercent(profitPercentage.toString())
      setTpValue(profitAmount.toString())
    }
  }

  const handleSlPriceChange = (value: string) => {
    setSlTriggerPrice(value)
    if (value && tpslAsset) {
      const { profitPercentage, profitAmount } = calculatePnL(tpslAsset, Number(value))
      setSlPercent(profitPercentage.toString())
      setSlValue(profitAmount.toString())
    }
  }

  const handleTpValueChange = (value: string) => {
    if (tpMode === '%') {
      setTpPercent(value)
      if (value && tpslAsset) {
        const { triggerPrice, profitAmount } = calculateTriggerFromPercentage(
          tpslAsset,
          Number(value) / 100
        )
        setTpValue(profitAmount.toString())
        setTpTriggerPrice(triggerPrice.toString())
      }
    } else {
      setTpValue(value)
      if (value && tpslAsset) {
        const numValue = Number(value)
        const { triggerPrice, profitPercentage } = calculateTriggerFromAmount(tpslAsset, numValue)
        setTpPercent(profitPercentage.toString())
        setTpTriggerPrice(triggerPrice.toString())
      }
    }
  }

  const handleSlValueChange = (value: string) => {
    if (slMode === '%') {
      setSlPercent(value)
      if (value && tpslAsset) {
        const { triggerPrice, profitAmount } = calculateTriggerFromPercentage(
          tpslAsset,
          -Number(value) / 100
        )
        setSlValue(profitAmount.toString())
        setSlTriggerPrice(triggerPrice.toString())
      }
    } else {
      setSlValue(value)
      if (value && tpslAsset) {
        const numValue = Number(value)
        const { triggerPrice, profitPercentage } = calculateTriggerFromAmount(tpslAsset, -numValue)
        setSlPercent(profitPercentage.toString())
        setSlTriggerPrice(triggerPrice.toString())
      }
    }
  }

  const handleTpModeChange = (mode: '$' | '%') => {
    setTpMode(mode)
    if (tpTriggerPrice && tpslAsset) {
      const { profitPercentage, profitAmount } = calculatePnL(tpslAsset, Number(tpTriggerPrice))
      setTpPercent(profitPercentage.toString())
      setTpValue(profitAmount.toString())
    }
  }

  const handleSlModeChange = (mode: '$' | '%') => {
    setSlMode(mode)
    if (slTriggerPrice && tpslAsset) {
      const { profitPercentage, profitAmount } = calculatePnL(tpslAsset, Number(slTriggerPrice))
      setSlPercent(profitPercentage.toString())
      setSlValue(profitAmount.toString())
    }
  }

  const handleClick = async () => {
    if (!agentWallet) return
    if (!perpsMeta) return
    if (!sdkL1ActionClient) return
    if (!tpslAsset) return
    // Prevent placing SL below liquidation price
    if (slTriggerPrice) {
      const slPx = Number(slTriggerPrice)
      const liqPx = Number(tpslAsset.liquidationPx)
      if (!Number.isNaN(slPx) && !Number.isNaN(liqPx) && slPx < liqPx) {
        toast.error('Stop-loss cannot be below liquidation price.')
        return
      }
    }
    const orders: OrderData[] = []
    const universeIndex = getPerpsUniverseIndex(perpsMeta.universe, tpslAsset.coin)
    // Exchange asset id (differs from the universe index for HIP-3 markets).
    const assetIndex = perpsMeta.universe[universeIndex]?.assetId ?? universeIndex
    const isBuyPosition = Number(tpslAsset.szi) > 0
    if (tpTriggerPrice) {
      const multiplier = isBuyPosition ? 0.92 : 1.08
      const price = tpLimitPrice ? tpLimitPrice : (Number(tpTriggerPrice) * multiplier).toString()
      const isMarket = tpLimitPrice ? false : true
      const formattedTriggerPrice = getFormattedPrice({
        price: Number(tpTriggerPrice),
        isSpot: false,
        szDecimals: perpsMeta.universe[universeIndex].szDecimals
      })
      const formattedPrice = getFormattedPrice({
        price: Number(price),
        isSpot: false,
        szDecimals: perpsMeta.universe[universeIndex].szDecimals
      })
      orders.push({
        assetIndex,
        isBuy: !isBuyPosition,
        price: formattedPrice,
        size: Number(amount).toString(),
        reduceOnly: true,
        orderType: {
          trigger: {
            isMarket,
            triggerPx: formattedTriggerPrice,
            tpsl: 'tp'
          }
        }
      })
    }
    if (slTriggerPrice) {
      const multiplier = isBuyPosition ? 0.92 : 1.08
      const price = slLimitPrice ? slLimitPrice : (Number(slTriggerPrice) * multiplier).toString()
      const isMarket = slLimitPrice ? false : true
      const formattedSlTriggerPrice = getFormattedPrice({
        price: Number(slTriggerPrice),
        isSpot: false,
        szDecimals: perpsMeta.universe[universeIndex].szDecimals
      })
      const formattedPrice = getFormattedPrice({
        price: Number(price),
        isSpot: false,
        szDecimals: perpsMeta.universe[universeIndex].szDecimals
      })
      orders.push({
        assetIndex,
        isBuy: !isBuyPosition,
        price: formattedPrice,
        size: Number(amount).toString(),
        reduceOnly: true,
        orderType: {
          trigger: {
            isMarket,
            triggerPx: formattedSlTriggerPrice,
            tpsl: 'sl'
          }
        }
      })
    }
    const toastId = toast.loading('Placing TP/SL order...')
    try {
      const builder = getOrderBuilder()
      await sdkL1ActionClient.order({
        grouping: 'positionTpsl',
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
      onClose()
      toast.success('TP/SL order placed successfully', {
        id: toastId
      })
    } catch (error) {
      onClose()
      toastSdkError(error, 'TP/SL order failed', { id: toastId })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className="flex flex-col gap-4 min-w-4/5 md:min-w-2xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {'TP/SL for'} {tpslAsset?.coin}
          </DialogTitle>
          <DialogDescription>
            {'Set take-profit and stop-loss triggers for your open position.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div
            className={cn(
              'flex w-full items-center justify-between gap-1',
              isRTL && 'flex-row-reverse'
            )}
          >
            <span className="text-xs text-white/70">{'Coin'}</span>
            <span className="text-xs text-white">{asset}</span>
          </div>
          <div
            className={cn(
              'flex w-full items-center justify-between gap-1',
              isRTL && 'flex-row-reverse'
            )}
          >
            <span className="text-xs text-white/70">{'Position'}</span>
            <span className="text-xs text-white">
              {position} {asset}
            </span>
          </div>
          <div
            className={cn(
              'flex w-full items-center justify-between gap-1',
              isRTL && 'flex-row-reverse'
            )}
          >
            <span className="text-xs text-white/70">{'Entry Price'}</span>
            <span className="text-xs text-white">{entryPrice.toLocaleString()}</span>
          </div>
          <div
            className={cn(
              'flex w-full items-center justify-between gap-1',
              isRTL && 'flex-row-reverse'
            )}
          >
            <span className="text-xs text-white/70">{'Mark Price'}</span>
            <span className="text-xs text-white">
              {hasLiveMark ? markPrice.toLocaleString() : '—'}
            </span>
          </div>
        </div>
        <Separator orientation="horizontal" />
        <div className="flex flex-col gap-2 w-full">
          <div className="flex flex-col w-full items-start gap-2">
            <div className="flex items-center w-full justify-between gap-2">
              <span
                className={cn(
                  'flex-1 text-start text-nowrap font-medium text-white text-xs',
                  isRTL && 'text-end'
                )}
              >
                {'TP Price'}
              </span>
            </div>
            <div className={cn('flex items-center gap-2 w-full', isRTL && 'flex-row-reverse')}>
              <Input
                aria-label="Take-profit price"
                value={tpTriggerPrice}
                onChange={(e) => handleTpPriceChange(e.target.value)}
                type="number"
                inputMode="decimal"
                className={cn('text-white text-sm text-end flex-1', isRTL && 'text-end')}
                placeholder="0.00"
              />
              <Input
                aria-label={tpMode === '%' ? 'Take-profit percent' : 'Take-profit amount in USD'}
                value={tpMode === '%' ? tpPercent : tpValue}
                onChange={(e) => handleTpValueChange(e.target.value)}
                type="number"
                className={cn('text-white text-sm text-end flex-1', isRTL && 'text-end')}
                placeholder="0.00"
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant={'outline'}
                    size={'sm'}
                    className={cn(
                      'min-w-28 !p-2 !h-fit flex items-center justify-between gap-1 w-fit'
                    )}
                  >
                    <span className="text-xs ">{tpMode === '%' ? 'TP %' : 'TP $'}</span>
                    <IconChevronDown className="size-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-28" align="end">
                  <DropdownMenuItem onClick={() => handleTpModeChange('$')}>$</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleTpModeChange('%')}>%</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className={cn('text-xs text-white/70 mb-2', isRTL && 'text-end')}>
            {'Expected profit:'}{' '}
            {tpTriggerPrice
              ? tpMode === '%'
                ? `${((Number(tpTriggerPrice) - entryPrice) * position).toFixed(2)} $`
                : `${Number(tpPercent).toFixed(2)}%`
              : '0.00'}
          </div>
          <div className="flex flex-col w-full items-start gap-2">
            <div className="flex items-center w-full justify-between gap-2">
              <span
                className={cn(
                  'flex-1 text-start text-nowrap font-medium text-white text-xs',
                  isRTL && 'text-end'
                )}
              >
                {'SL Price'}
              </span>
            </div>
            <div className={cn('flex items-center gap-2 w-full', isRTL && 'flex-row-reverse')}>
              <Input
                aria-label="Stop-loss price"
                value={slTriggerPrice}
                onChange={(e) => handleSlPriceChange(e.target.value)}
                type="number"
                inputMode="decimal"
                className={cn('text-white text-sm text-end flex-1', isRTL && 'text-end')}
                placeholder="0.00"
              />
              <Input
                aria-label={slMode === '%' ? 'Stop-loss percent' : 'Stop-loss amount in USD'}
                value={slMode === '%' ? slPercent : slValue}
                onChange={(e) => handleSlValueChange(e.target.value)}
                type="number"
                className={cn('text-white text-sm text-end flex-1', isRTL && 'text-end')}
                placeholder="0.00"
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant={'outline'}
                    size={'sm'}
                    className={cn(
                      'min-w-28 !p-2 !h-fit flex items-center justify-between gap-1 w-fit'
                    )}
                  >
                    <span className="text-xs text-white/70">
                      {slMode === '%' ? 'SL %' : 'SL $'}
                    </span>
                    <IconChevronDown className="size-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-28" align="end">
                  <DropdownMenuItem onClick={() => handleSlModeChange('$')}>$</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleSlModeChange('%')}>%</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className={cn('text-xs text-white/70 mb-2', isRTL && 'text-end')}>
            {'Expected loss:'}{' '}
            {slTriggerPrice
              ? slMode === '%'
                ? `${((entryPrice - Number(slTriggerPrice)) * position).toFixed(2)} $`
                : `${Number(slPercent).toFixed(2)}%`
              : '0.00'}
          </div>
        </div>
        <Separator orientation="horizontal" />
        <div className="flex flex-col gap-2">
          <div className={cn('flex items-center gap-2', isRTL && 'flex-row-reverse')}>
            <span className="text-xs text-white/70">{'Configure Amount'}</span>
            <Switch
              checked={configureAmount}
              onCheckedChange={() => setConfigureAmount(!configureAmount)}
            />
          </div>
          <div className={cn('flex items-center gap-2 w-full', isRTL && 'flex-row-reverse')}>
            <Slider
              min={0}
              max={Math.abs(position)}
              disabled={!configureAmount}
              step={Math.abs(position) / 100}
              dir={isRTL ? 'rtl' : 'ltr'}
              value={[Number(amount)]}
              onValueChange={(value) => setAmount(value[0].toString())}
              className="w-full"
            />
            <Input
              aria-label="Amount to protect"
              value={amount.toLocaleString()}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              disabled={!configureAmount}
              className="w-20 text-end"
              type="number"
              inputMode="decimal"
            />
            <span className={cn('text-xs text-white', !configureAmount && 'opacity-50')}>
              {tpslAsset?.coin}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className={cn('flex items-center gap-2', isRTL && 'flex-row-reverse')}>
            <span className="text-xs text-white/70">{'Limit Price'}</span>
            <Switch checked={limitPrice} onCheckedChange={() => setLimitPrice(!limitPrice)} />
          </div>
          <div className={cn('flex items-center gap-2 w-full', isRTL && 'flex-row-reverse')}>
            <Input
              className={cn('w-full text-start', isRTL && 'text-end')}
              disabled={!limitPrice}
              value={tpLimitPrice}
              onChange={(e) => setTpLimitPrice(e.target.value)}
              placeholder={'TP Limit Price'}
              type="number"
            />
            <Input
              className={cn('w-full text-end', isRTL && 'text-start')}
              disabled={!limitPrice}
              value={slLimitPrice}
              onChange={(e) => setSlLimitPrice(e.target.value)}
              placeholder={'SL Limit Price'}
              type="number"
            />
          </div>
        </div>
        <Separator orientation="horizontal" />
        {/*
          R3-B14: inverted TP/SL for a long (TP < entry) would previously
          submit successfully and immediately close the position at a loss
          because the trigger fires the instant the order lands. Block
          Confirm with inline red text pointing at the offending field.
        */}
        {!tpDirectionValid && (
          <p className="text-red text-xs" data-testid="position-tpsl-tp-error">
            {isLong
              ? 'Take-profit must be above the entry price for a long position.'
              : 'Take-profit must be below the entry price for a short position.'}
          </p>
        )}
        {!slDirectionValid && (
          <p className="text-red text-xs" data-testid="position-tpsl-sl-error">
            {isLong
              ? 'Stop-loss must be below the entry price for a long position.'
              : 'Stop-loss must be above the entry price for a short position.'}
          </p>
        )}
        <Button onClick={handleClick} disabled={!canConfirm} data-testid="position-tpsl-confirm">
          {'Confirm'}
        </Button>
        <DialogFooter className="text-xs text-white/70 text-center">
          {
            'Note: By default take-profit and stop-loss orders apply to the entire position. Take-profit and stop-loss automatically cancel after closing the position. A market order is triggered when the stop loss or take profit price is reached. If the order size is configured above, the TP/SL order will be for that size no matter how the position changes in the future.'
          }
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default TPSL_Cell
