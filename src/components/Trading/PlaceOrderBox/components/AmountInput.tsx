'use client'

import { getPerpsUniverseIndex } from '@/utils/utils'
import { useEffect, useMemo, useState } from 'react'

import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { isHip3Coin, splitPerpCoin } from '@/utils/hip3'
import { usePerpTradingAccount } from '@/hooks/usePerpTradingAccount'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { IconChevronDown, IconPercentage } from '@tabler/icons-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ToggleGroupItem } from '@/components/ui/toggle-group'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { Slider } from '@/components/ui/slider'
import { useShallow } from 'zustand/react/shallow'
import { normalizeDecimalString } from '@/utils/decimalString'
interface AmountInputProps {
  selectedAsset: string
  assetAmount: string
  setAssetAmount: React.Dispatch<React.SetStateAction<string>>
  usdAmount: string
  setUsdAmount: React.Dispatch<React.SetStateAction<string>>
  limitPrice: string
  leverage: number
  isReduceOnly: boolean
  isBuy: boolean
  isRTL: boolean
  setIsError: React.Dispatch<React.SetStateAction<boolean>>
}

const AmountInput = ({
  selectedAsset,
  assetAmount,
  setAssetAmount,
  usdAmount,
  setUsdAmount,
  limitPrice,
  leverage,
  isReduceOnly,
  isBuy,
  isRTL,
  setIsError
}: AmountInputProps) => {
  const [usdPercent, setUsdPercent] = useState(0)
  const [isInputUsd, setIsInputUsd] = useState(false)
  const [percentInputStr, setPercentInputStr] = useState('')
  const [isPercentFocused, setIsPercentFocused] = useState(false)

  // Debounce percent input - update after 1 second of no typing
  useEffect(() => {
    if (!isPercentFocused) return
    const timer = setTimeout(() => {
      const parsed = parseFloat(percentInputStr)
      if (!Number.isNaN(parsed)) {
        handleUsdPercentChange(parsed)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [percentInputStr, isPercentFocused])

  const { clearingHouseState, perpsMeta, activeAssetData } = useHyperliquidStore(
    useShallow((state) => ({
      clearingHouseState: state.clearingHouseState,
      perpsMeta: state.perpsMeta,
      activeAssetData: state.activeAssetData
    }))
  )
  // Under unified/portfolio-margin the perp `withdrawable` is 0 because the
  // collateral lives in spot. Route through the hook so both modes work.
  const { withdrawable: accountWithdrawable } = usePerpTradingAccount()
  // HIP-3 dexes keep collateral apart from the main dex (whether it is shared
  // depends on the dex and account mode), so take the exchange's own
  // per-market figure for them.
  const withdrawable = useMemo(() => {
    if (!isHip3Coin(selectedAsset)) return accountWithdrawable
    if (activeAssetData?.coin !== selectedAsset) return 0
    return Number(activeAssetData.availableToTrade[isBuy ? 0 : 1]) || 0
  }, [selectedAsset, accountWithdrawable, activeAssetData, isBuy])

  // HIP-3 coins (`xyz:TSLA`) show their base symbol as the size unit.
  const unitLabel = splitPerpCoin(selectedAsset).base

  const szDecimals = useMemo(() => {
    const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)
    if (assetIndex === -1) return 0
    return perpsMeta?.universe[assetIndex].szDecimals || 0
  }, [perpsMeta, selectedAsset])

  const maxAllowedUsd = useMemo(() => {
    if (!clearingHouseState) return 0
    if (!isReduceOnly) return withdrawable * leverage
    const existingPosition = clearingHouseState.assetPositions.find((pos) => {
      return pos.position.coin === selectedAsset
    })
    if (!existingPosition) return 0
    if (Number(existingPosition.position.szi) > 0 && isBuy) return 0
    if (Number(existingPosition.position.szi) < 0 && !isBuy) return 0
    // The whole position at this order's price. (positionValue is at mark, so
    // scaling it by price/entry fell short of the size whenever the position
    // was at a loss, and a full close showed as over 100%.)
    return Math.abs(Number(existingPosition.position.szi)) * parseFloat(limitPrice)
  }, [isReduceOnly, clearingHouseState, selectedAsset, isBuy, limitPrice, leverage, withdrawable])

  useEffect(() => {
    if (!clearingHouseState) return
    if (usdAmount === '') return
    if (maxAllowedUsd === 0) return
    const newPercent = (parseFloat(usdAmount) / maxAllowedUsd) * 100
    setUsdPercent(newPercent)
    setIsError(newPercent > 100) // Update error state when max changes
  }, [clearingHouseState, usdAmount, maxAllowedUsd, setIsError])

  // Typing is never dropped while the account loads; the % and over-max check
  // need the account, and the effect above fills them in once it arrives.
  const handleAssetChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value

    // Allow empty input or just a decimal point
    if (!input || input === '.') {
      setAssetAmount(input)
      setUsdAmount('')
      setUsdPercent(0)
      setIsError(false) // Empty is not an error, just incomplete
      return
    }

    // Allow numeric input with at most one decimal point
    if (!/^[0-9]*\.?[0-9]*$/.test(input)) {
      // Don't update state for invalid input, just reject it
      return
    }

    // Check if input has more decimal places than allowed
    const parts = input.split('.')
    if (parts.length > 1 && parts[1].length > szDecimals) {
      // Don't update state for invalid input, just reject it
      return
    }

    setAssetAmount(input)
    const numValue = parseFloat(input)
    if (!isNaN(numValue)) {
      const newUsdAmount = numValue * parseFloat(limitPrice)
      setUsdAmount(newUsdAmount.toString())
      if (!clearingHouseState) return
      const newPercent = (newUsdAmount / maxAllowedUsd) * 100
      setUsdPercent(newPercent)
      setIsError(newPercent > 100) // Error if exceeds 100%
    }
  }

  const handleUSDChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value

    // Allow empty input or just a decimal point
    if (!input || input === '.') {
      setUsdAmount(input)
      setAssetAmount('')
      setUsdPercent(0)
      setIsError(false) // Empty is not an error, just incomplete
      return
    }

    // Only allow numeric input with at most one decimal point
    if (!/^[0-9]*\.?[0-9]*$/.test(input)) {
      // Don't update state for invalid input, just reject it
      return
    }

    setUsdAmount(input)
    if (parseFloat(limitPrice) > 0) {
      const newAmount = parseFloat(input) / parseFloat(limitPrice)
      const formattedAmount = normalizeDecimalString(newAmount.toFixed(szDecimals))
      setAssetAmount(formattedAmount)
    } else {
      setAssetAmount('')
    }
    if (!clearingHouseState) return
    const newPercent = (parseFloat(input) / maxAllowedUsd) * 100
    setUsdPercent(newPercent)
    setIsError(newPercent > 100) // Error if exceeds 100%
  }

  const handleUsdPercentChange = (newUsdPercent: number) => {
    if (!clearingHouseState) return
    setUsdPercent(newUsdPercent)
    setIsError(newUsdPercent > 100) // Error if exceeds 100%
    const rawAmount = (newUsdPercent * maxAllowedUsd) / 100 / parseFloat(limitPrice)
    const roundedAmount = normalizeDecimalString(rawAmount.toFixed(szDecimals))
    setAssetAmount(roundedAmount)
    setUsdAmount(((newUsdPercent * maxAllowedUsd) / 100).toString())
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={cn('flex items-center justify-between gap-2', isRTL && 'flex-row-reverse')}>
        <label
          htmlFor="preorder-size"
          className="font-medium text-white/70 text-xs whitespace-nowrap"
        >
          {'Position Size'}
        </label>
        <label className="block font-medium text-white/20 text-xs whitespace-nowrap">
          {'Max'} ={' '}
          {(() => {
            if (isInputUsd) return `${maxAllowedUsd.toFixed(2)} USD`
            // Guard against divide-by-zero when limitPrice is still initializing
            // (empty / "0" / NaN). Without this, "Max = Infinity BTC" briefly
            // flashes on Futures load before the first mid arrives.
            const px = parseFloat(limitPrice)
            if (!Number.isFinite(px) || px <= 0) return `— ${unitLabel}`
            return `${(maxAllowedUsd / px).toFixed(szDecimals)} ${unitLabel}`
          })()}
        </label>
      </div>
      <div className={cn('flex items-center gap-2', isRTL && 'flex-row-reverse')}>
        <Input
          type="text"
          placeholder="0"
          value={(() => {
            const val = isInputUsd ? usdAmount : assetAmount
            return val === 'NaN' || Number.isNaN(Number(val)) ? '' : val
          })()}
          onChange={isInputUsd ? handleUSDChange : handleAssetChange}
          id="preorder-size"
          aria-label={isInputUsd ? 'Order size in USD' : `Order size in ${unitLabel}`}
          className={cn('flex-1 text-white shrink-0', isRTL ? 'text-start' : 'text-end')}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size={'sm'}
              className="text-xs w-16 flex items-center justify-start"
              // className="flex items-center gap-1 ml-auto font-medium text-xs align-middle cursor-pointer"
            >
              <p className="text-xs flex-1 w-full">{isInputUsd ? 'USD' : unitLabel}</p>
              <IconChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-fit" align="end">
            <DropdownMenuItem onClick={() => setIsInputUsd(true)}>
              <p className="text-xs w-10 text-center">USD</p>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setIsInputUsd(false)}>
              <p className="text-xs w-10 text-center">{unitLabel}</p>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex flex-1 flex-col gap-2 mt-2 w-full items-center justify-center">
        <div
          className={cn(
            'w-full flex items-center justify-center gap-2',
            isRTL && 'flex-row-reverse'
          )}
        >
          <Slider
            min={0}
            max={100}
            dir={isRTL ? 'rtl' : 'ltr'}
            value={[usdPercent]}
            onValueChange={(value) => handleUsdPercentChange(value[0])}
            className="flex-1 w-full"
          />
          <div
            className={cn(
              'flex !w-16 shrink-0 items-center pr-2 justify-center text-white/70 rounded-md gap-2',
              isRTL && 'flex-row-reverse pr-0 pl-2',
              usdPercent > 100 && 'bg-red/20 rounded-md'
            )}
          >
            <label htmlFor="preorder-size-percent" className="sr-only">
              {'Order size percent of max'}
            </label>
            <Input
              className={cn(
                'flex-1 p-0 !text-[10px] text-end text-white bg-transparent border-none',
                isRTL && 'text-start',
                usdPercent > 100 && 'text-red-500'
              )}
              value={
                isPercentFocused
                  ? percentInputStr
                  : Number.isNaN(usdPercent)
                    ? ''
                    : // Cap the displayed value at 100 so an order size that
                      // exceeds max doesn't render as e.g. "70000.00" (Round-2
                      // B3). Underlying state stays uncapped so the red
                      // "over-max" warning and the disabled submit still fire.
                      Math.min(100, usdPercent).toFixed(2)
              }
              id="preorder-size-percent"
              aria-label="Order size percent of max"
              onChange={(e) => setPercentInputStr(e.target.value)}
              onFocus={() => {
                setIsPercentFocused(true)
                setPercentInputStr(Number.isNaN(usdPercent) ? '' : usdPercent.toFixed(2))
              }}
              onBlur={() => {
                setIsPercentFocused(false)
                const parsed = parseFloat(percentInputStr)
                if (!Number.isNaN(parsed)) {
                  handleUsdPercentChange(parsed)
                }
              }}
            />
            <IconPercentage className={cn('size-3', usdPercent > 100 && 'text-red-500')} />
          </div>
        </div>
        <ToggleGroup
          size={'sm'}
          className={cn(
            'flex mt-1 items-center h-8 justify-between w-full',
            isRTL && 'flex-row-reverse'
          )}
          type="single"
          value={usdPercent.toString()}
          onValueChange={(value) => value !== '' && handleUsdPercentChange(parseInt(value, 10))}
        >
          <ToggleGroupItem
            value={'25'}
            className={cn(
              'cursor-pointer text-xs font-semibold data-[state=on]:bg-transparent transition-colors duration-150 focus:outline-none',
              usdPercent === 25
                ? 'bg-accent text-accent-foreground'
                : 'bg-transparent text-white/70'
              // isRTL ? 'rounded-r-md' : 'rounded-l-md'
            )}
          >
            25%
          </ToggleGroupItem>
          <ToggleGroupItem
            value={'50'}
            className={cn(
              'cursor-pointer text-xs font-semibold data-[state=on]:bg-transparent transition-colors duration-150 focus:outline-none',
              usdPercent === 50
                ? 'bg-accent text-accent-foreground'
                : 'bg-transparent text-white/70'
            )}
          >
            50%
          </ToggleGroupItem>
          <ToggleGroupItem
            value={'75'}
            className={cn(
              'cursor-pointer text-xs font-semibold data-[state=on]:bg-transparent transition-colors duration-150 focus:outline-none',
              usdPercent === 75
                ? 'bg-accent text-accent-foreground'
                : 'bg-transparent text-white/70'
            )}
          >
            75%
          </ToggleGroupItem>
          <ToggleGroupItem
            value={'100'}
            className={cn(
              'cursor-pointer text-xs font-semibold data-[state=on]:bg-transparent transition-colors duration-150 focus:outline-none',
              usdPercent === 100
                ? 'bg-accent text-accent-foreground'
                : 'bg-transparent text-white/70'
            )}
          >
            100%
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  )
}

export default AmountInput
