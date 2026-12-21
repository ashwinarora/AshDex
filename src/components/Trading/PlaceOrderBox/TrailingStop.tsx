'use client'
import { useMemo, useState } from 'react'
import { IPlaceOrderProps } from '.'
import OrderButton from './components/OrderButton'
import LeverageMargin from './components/LeverageMargin'
import AmountInput from './components/AmountInput'
import BuyOrSell from './components/BuyOrSell'
import RetracementInput, { type RetracementMode } from './components/RetracementInput'
import Fees from './components/Fees'
import { placeTrailingStop } from './components/placeTrailingStop'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { IconCheckbox, IconInfoCircle, IconSquare } from '@tabler/icons-react'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/utils'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'
import { isPriceDraft } from '@/utils/orders/trigger'
import {
  initialTrailingTrigger,
  TRAILING_MIN_VALUE_PROBLEM,
  validateTrailingStop,
  type Retracement
} from '@/utils/orders/trailingStop'

/** Trailing stop (perps only): stop-market that follows the best mark price by a fixed distance. */
const TrailingStop = ({ selectedAsset, isRTL }: IPlaceOrderProps) => {
  const { allMids, perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      allMids: state.allMids,
      perpsMeta: state.perpsMeta,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const [isBuy, setIsBuy] = useState(false)
  const [isCross, setIsCross] = useState(true)
  const [leverage, setLeverage] = useState(1)
  const [assetAmount, setAssetAmount] = useState('')
  const [usdAmount, setUsdAmount] = useState('')
  const [isReduceOnly, setIsReduceOnly] = useState(false)
  const [isError, setIsError] = useState(false)
  const [retracementValue, setRetracementValue] = useState('')
  const [retracementMode, setRetracementMode] = useState<RetracementMode>('pct')
  const [useActivation, setUseActivation] = useState(false)
  const [activationPx, setActivationPx] = useState('')

  const markPx = Number(allMids[selectedAsset])
  const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)
  const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
  const szDecimals = perpsMeta?.universe[assetIndex]?.szDecimals ?? 0

  const retracement: Retracement = { mode: retracementMode, value: Number(retracementValue) }
  const activation = useActivation && Number(activationPx) > 0 ? Number(activationPx) : null
  const problem = validateTrailingStop({
    retracement,
    size: Number(assetAmount),
    markPx,
    isBuy,
    activationPx: activation
  })

  // Where the stop sits once active, measured from the activation price (or now).
  const previewTrigger = useMemo(() => {
    const ref = activation ?? markPx
    if (!(ref > 0) || !(retracement.value > 0)) return null
    return initialTrailingTrigger({ isBuy, referencePx: ref, retracement })
  }, [activation, markPx, isBuy, retracement.mode, retracement.value])

  const distanceText = !(retracement.value > 0)
    ? '--'
    : retracementMode === 'pct'
      ? `${retracementValue}%`
      : `${retracementValue} USDC`

  return (
    <div className="flex flex-col w-full h-full justify-between flex-1">
      <div className="flex flex-col gap-2 px-2 h-full w-full flex-1">
        <Separator className="my-1" orientation="horizontal" />
        <BuyOrSell
          isCross={isCross}
          setIsCross={setIsCross}
          isBuy={isBuy}
          setIsBuy={setIsBuy}
          isRTL={isRTL}
          selectedAsset={selectedAsset}
        />
        <LeverageMargin
          selectedAsset={selectedAsset}
          leverage={leverage}
          setLeverage={setLeverage}
          isRTL={isRTL}
        />
        <Separator orientation="horizontal" />
        <RetracementInput
          value={retracementValue}
          onChange={setRetracementValue}
          mode={retracementMode}
          onModeChange={setRetracementMode}
          isRTL={isRTL}
        />
        <AmountInput
          selectedAsset={selectedAsset}
          assetAmount={assetAmount}
          setAssetAmount={setAssetAmount}
          usdAmount={usdAmount}
          setUsdAmount={setUsdAmount}
          limitPrice={allMids[selectedAsset]?.toString() || ''}
          leverage={leverage}
          isReduceOnly={isReduceOnly}
          isBuy={isBuy}
          isRTL={isRTL}
          setIsError={setIsError}
        />
        <div className={cn('flex w-full gap-1', isRTL && 'flex-row-reverse')}>
          <Toggle
            size={'sm'}
            className="bg-white/10 flex-1"
            pressed={isReduceOnly}
            onPressedChange={setIsReduceOnly}
          >
            {isReduceOnly ? <IconCheckbox className="size-3" /> : <IconSquare className="size-3" />}
            <p className="text-xs font-semibold">{'Reduce Only'}</p>
            <IconInfoCircle className="size-3" />
          </Toggle>
          <Toggle
            size={'sm'}
            className="bg-white/10 flex-1"
            pressed={useActivation}
            onPressedChange={setUseActivation}
            data-testid="activation-toggle"
            title="Start trailing only after the mark reaches this price"
          >
            {useActivation ? (
              <IconCheckbox className="size-3" />
            ) : (
              <IconSquare className="size-3" />
            )}
            <p className="text-xs font-semibold">{'Activation Price'}</p>
          </Toggle>
        </div>
        {useActivation && (
          <Input
            type="text"
            inputMode="decimal"
            placeholder="Activation Price (USDC)"
            value={activationPx}
            data-testid="activation-price-input"
            onChange={(e) => {
              if (isPriceDraft(e.target.value)) setActivationPx(e.target.value)
            }}
            className={cn('w-full text-end text-white', isRTL && 'text-start')}
          />
        )}
        <p className="text-[11px] text-white/60" data-testid="trailing-explainer">
          {`${activation ? `Once the mark reaches ${activation}, w` : 'W'}hen it retraces by ${distanceText} from the best price since activation, a stop market ${isBuy ? 'buy' : 'sell'} is placed.`}
          {previewTrigger !== null &&
            ` ${activation ? 'Once active' : 'Starting now'}, the stop would sit near ${previewTrigger.toFixed(Math.max(0, 6 - szDecimals)).replace(/\.?0+$/, '')}.`}
        </p>
        {/* The $10 warning is shown once, by the order button. */}
        {problem &&
          problem !== TRAILING_MIN_VALUE_PROBLEM &&
          retracementValue !== '' &&
          assetAmount !== '' && (
            <p className="text-yellow-500 text-xs" data-testid="trailing-problem">
              {problem}
            </p>
          )}
        <Separator orientation="horizontal" />
        <div className="flex w-full flex-col gap-2 text-xs">
          <div className={cn('flex justify-between', isRTL && 'flex-row-reverse')}>
            <p className="text-white/70">{'Order Value'}</p>
            <p className="text-white">{`$${(Number(usdAmount) || 0).toFixed(2)}`}</p>
          </div>
          <Fees isSpot={false} isRTL={isRTL} />
        </div>
      </div>
      <div className="flex flex-col gap-2 h-fit w-full p-2">
        <Separator orientation="horizontal" />
        <OrderButton
          selectedAsset={selectedAsset}
          isBuy={isBuy}
          isCross={isCross}
          isReduceOnly={isReduceOnly}
          leverage={leverage}
          assetAmount={assetAmount}
          limitPrice={allMids[selectedAsset]?.toString() || ''}
          overMax={isError}
          blocked={!!problem && problem !== TRAILING_MIN_VALUE_PROBLEM}
          label={`Place Trailing ${isBuy ? 'Buy' : 'Sell'}`}
          onSubmit={async () => {
            if ((problem && problem !== TRAILING_MIN_VALUE_PROBLEM) || assetIndex < 0) return
            const oid = await placeTrailingStop({
              client: sdkL1ActionClient,
              asset: assetId,
              coin: selectedAsset,
              isBuy,
              size: normalizeDecimalString(assetAmount),
              reduceOnly: isReduceOnly,
              retracement,
              activationPx: activation,
              szDecimals,
              leverage: { value: leverage, isCross }
            })
            if (oid !== null) {
              setAssetAmount('')
              setUsdAmount('')
            }
          }}
        />
      </div>
    </div>
  )
}

export default TrailingStop
