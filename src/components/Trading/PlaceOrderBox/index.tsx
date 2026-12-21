'use client'
import LimitOrder from './LimitOrder'
import MarketOrder from './MarketOrder'
import Scale from './Scale'
import StopLimit from './StopLimit'
import StopMarket from './StopMarket'
import Twap from './components/Twap'
import useIsSpot from '@/hooks/useIsSpot'
import ScaleSpot from './ScaleSpot'
import TrailingStop from './TrailingStop'
import Chase from './Chase'
import { useScreenSize } from '@/hooks/useScreenSize'
import Hip3MarketBar from './components/Hip3MarketBar'
import OiCapNotice from './components/OiCapNotice'
import { isHip3Coin } from '@/utils/hip3'
import { useEffect } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { IconChevronDown } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTradeUIStore, type OrderTab } from '@/store/TradeUIStore'

/** OrderTab type now lives in store */

export interface IPlaceOrderProps {
  selectedAsset: string
  isRTL: boolean
}

const PlaceOrder = ({ selectedAsset, isRTL }: IPlaceOrderProps) => {
  const { activeOrderTab, setActiveOrderTab } = useTradeUIStore()
  const isSpot = useIsSpot()
  const { isMobile, isTablet } = useScreenSize()
  // Perp-only order types aren't available on spot; fall back to Market when
  // the route switches to spot with one selected.
  useEffect(() => {
    if (isSpot && !['LIMIT', 'MARKET', 'SCALE', 'TWAP'].includes(activeOrderTab)) {
      setActiveOrderTab('MARKET')
    }
  }, [isSpot, activeOrderTab, setActiveOrderTab])
  const renderTabContent = () => {
    switch (activeOrderTab) {
      case 'LIMIT':
        return <LimitOrder selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'MARKET':
        return <MarketOrder selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'SCALE':
        return isSpot ? (
          <ScaleSpot selectedAsset={selectedAsset} isRTL={isRTL} />
        ) : (
          <Scale selectedAsset={selectedAsset} isRTL={isRTL} />
        )
      case 'STOP_LIMIT':
        return <StopLimit selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'STOP_MARKET':
        return <StopMarket selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'TAKE_LIMIT':
        return <StopLimit key="take" kind="tp" selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'CHASE':
        return <Chase selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'TRAILING_STOP':
        return <TrailingStop selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'TAKE_MARKET':
        return <StopMarket key="take" kind="tp" selectedAsset={selectedAsset} isRTL={isRTL} />
      case 'TWAP':
        return <Twap selectedAsset={selectedAsset} isRTL={isRTL} />
      default:
        return null
    }
  }

  const availableOptions = isSpot
    ? [
        { value: 'SCALE', label: 'Scale' },
        { value: 'TWAP', label: 'TWAP' }
      ]
    : [
        // Chase runs in the browser tab; like Hyperliquid, desktop only.
        ...(isMobile || isTablet ? [] : [{ value: 'CHASE', label: 'Chase' }]),
        { value: 'SCALE', label: 'Scale' },
        { value: 'STOP_LIMIT', label: 'Stop Limit' },
        { value: 'STOP_MARKET', label: 'Stop Market' },
        { value: 'TAKE_LIMIT', label: 'Take Limit' },
        { value: 'TAKE_MARKET', label: 'Take Market' },
        { value: 'TRAILING_STOP', label: 'Trailing Stop' },
        { value: 'TWAP', label: 'TWAP' }
      ]

  return (
    <div className="flex flex-col bg-secondary rounded-md w-full h-[688px] md:h-full overflow-y-auto no-scrollbar items-center justify-start ">
      <div
        className={cn(
          'w-full h-fit px-2 pt-2 flex items-center justify-start',
          isRTL && 'flex-row-reverse'
        )}
      >
        <ToggleGroup
          type="single"
          className={cn(
            'w-2/3',
            isRTL
              ? 'rounded-l-none rounded-r-md flex-row-reverse'
              : 'rounded-l-md rounded-r-none flex-row'
          )}
          value={activeOrderTab}
          onValueChange={(value) => {
            if (value === '') {
              return
            }
            setActiveOrderTab(value as OrderTab)
          }}
        >
          <ToggleGroupItem
            className={cn(
              'w-full data-[state=on]:bg-transparent text-white data-[state=on]:text-primary',
              isRTL ? 'rounded-r-md' : 'rounded-l-md'
            )}
            value="LIMIT"
          >
            {'Limit'}
          </ToggleGroupItem>
          <ToggleGroupItem
            className={cn(
              'w-full data-[state=on]:bg-transparent text-white data-[state=on]:text-primary'
            )}
            value="MARKET"
          >
            {'Market'}
          </ToggleGroupItem>
        </ToggleGroup>
        {availableOptions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <div
                data-testid="advanced-order-trigger"
                className={cn(
                  'text-white transition-colors w-1/3 h-9 flex items-center gap-2 justify-center text-sm',
                  availableOptions.find((option) => option.value === activeOrderTab)
                    ? 'text-primary'
                    : 'text-white',
                  isRTL ? 'rounded-l-md' : 'rounded-r-md'
                )}
              >
                {availableOptions.find((option) => option.value === activeOrderTab)?.label ||
                  'Advanced'}
                <IconChevronDown className="size-3" />
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={isRTL ? 'start' : 'end'}>
              {availableOptions.map((option) => (
                <DropdownMenuItem
                  data-testid={`advanced-order-item-${option.value}`}
                  className="text-white/70 w-28 flex items-center justify-end hover:text-popover-foreground"
                  key={option.value}
                  onClick={() => setActiveOrderTab(option.value as OrderTab)}
                >
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {!isSpot && isHip3Coin(selectedAsset) && <Hip3MarketBar coin={selectedAsset} />}
      {!isSpot && <OiCapNotice coin={selectedAsset} />}
      <div className="flex-1 w-full">{renderTabContent()}</div>
    </div>
  )
}
export default PlaceOrder
