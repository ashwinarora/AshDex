'use client'
import { useMemo, useState } from 'react'
import { IPlaceOrderProps } from '.'
import OrderButton from './components/OrderButton'
import LeverageMargin from './components/LeverageMargin'
import AmountInput from './components/AmountInput'
import BuyOrSell from './components/BuyOrSell'
import Fees from './components/Fees'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useChaseStore } from '@/store/ChaseStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useUserFee } from '@/hooks/useUserFee'
import { useL2Book } from '@/hooks/useL2Book'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { IconCheckbox, IconInfoCircle, IconSquare } from '@tabler/icons-react'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/utils'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { isPriceDraft } from '@/utils/orders/trigger'
import { chaseTarget, priceTick } from '@/utils/chase/pricing'
import { isLive, MAX_ACTIVE_CHASES } from '@/utils/chase/state'
import { chaseEngine } from '@/lib/chaseEngine'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'

/**
 * Chase (perps): a post-only limit that keeps re-pricing to the top of the
 * book until it fills. Runs in this browser tab, like Hyperliquid's.
 */
const Chase = ({ selectedAsset, isRTL }: IPlaceOrderProps) => {
  const { perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      perpsMeta: state.perpsMeta,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const { address } = useTradingAccount()
  const { getOrderBuilder } = useUserFee()
  const liveCount = useChaseStore((s) => s.chases.filter(isLive).length)
  const [isBuy, setIsBuy] = useState(true)
  const [isCross, setIsCross] = useState(true)
  const [leverage, setLeverage] = useState(1)
  const [assetAmount, setAssetAmount] = useState('')
  const [usdAmount, setUsdAmount] = useState('')
  const [isReduceOnly, setIsReduceOnly] = useState(false)
  const [isError, setIsError] = useState(false)
  const [useMaxDistance, setUseMaxDistance] = useState(false)
  const [maxDistance, setMaxDistance] = useState('')

  const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)

  const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
  const szDecimals = perpsMeta?.universe[assetIndex]?.szDecimals ?? 0
  const book = useL2Book(selectedAsset)

  // The price the chase would start at right now.
  const chasePrice = useMemo(() => {
    if (!book) return null
    const [bids, asks] = book.levels
    const ref = Number((isBuy ? bids[0] : asks[0])?.px)
    const tick = priceTick(ref, szDecimals)
    if (!(tick > 0)) return null
    return (
      chaseTarget({ isBuy, bids, asks, own: null, tick, startPx: null, maxDistance: null })?.px ??
      null
    )
  }, [book, isBuy, szDecimals])

  const distance = useMaxDistance && Number(maxDistance) > 0 ? Number(maxDistance) : null
  const atLimit = liveCount >= MAX_ACTIVE_CHASES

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
        <div className={cn('flex justify-between text-xs', isRTL && 'flex-row-reverse')}>
          <span className="text-white/70">{'Chase Price'}</span>
          <span className={isBuy ? 'text-green' : 'text-red'} data-testid="chase-price">
            {chasePrice ?? '--'}
          </span>
        </div>
        <AmountInput
          selectedAsset={selectedAsset}
          assetAmount={assetAmount}
          setAssetAmount={setAssetAmount}
          usdAmount={usdAmount}
          setUsdAmount={setUsdAmount}
          limitPrice={chasePrice ? String(chasePrice) : ''}
          leverage={leverage}
          isReduceOnly={isReduceOnly}
          isBuy={isBuy}
          isRTL={isRTL}
          setIsError={setIsError}
        />
        <div className={cn('flex w-full gap-1', isRTL && 'flex-row-reverse')}>
          <Toggle
            size="sm"
            className="bg-white/10 flex-1"
            pressed={isReduceOnly}
            onPressedChange={setIsReduceOnly}
          >
            {isReduceOnly ? <IconCheckbox className="size-3" /> : <IconSquare className="size-3" />}
            <p className="text-xs font-semibold">{'Reduce Only'}</p>
          </Toggle>
          <Toggle
            size="sm"
            className="bg-white/10 flex-1"
            pressed={useMaxDistance}
            onPressedChange={setUseMaxDistance}
            data-testid="chase-max-distance-toggle"
            title="Stop re-pricing once the order is this far from where it started"
          >
            {useMaxDistance ? (
              <IconCheckbox className="size-3" />
            ) : (
              <IconSquare className="size-3" />
            )}
            <p className="text-xs font-semibold">{'Max Chase Distance'}</p>
          </Toggle>
        </div>
        {useMaxDistance && (
          <div className="flex items-center gap-2">
            <Input
              type="text"
              inputMode="decimal"
              placeholder="Distance"
              value={maxDistance}
              data-testid="chase-max-distance"
              onChange={(e) => isPriceDraft(e.target.value) && setMaxDistance(e.target.value)}
              className="text-end"
            />
            <span className="text-xs text-white/70">{'USDC'}</span>
          </div>
        )}
        <p className="text-[11px] text-white/60 flex gap-1">
          <IconInfoCircle className="size-3 shrink-0 mt-0.5" />
          {`Posts a post-only order one tick inside the best ${isBuy ? 'bid' : 'ask'} and keeps it there until it fills${distance ? `, moving at most ${distance} USDC from where it starts` : ''}. Runs in this tab: closing or reloading it, or switching account, stops the chase and leaves the order on the book as a limit.`}
        </p>
        {atLimit && (
          <p className="text-yellow-500 text-xs">{`${MAX_ACTIVE_CHASES} chases are already running. Wait for one to finish or terminate it.`}</p>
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
          limitPrice={chasePrice ? String(chasePrice) : ''}
          overMax={isError}
          blocked={atLimit || (useMaxDistance && !distance)}
          label={`Chase ${isBuy ? 'Buy' : 'Sell'}`}
          onSubmit={async () => {
            if (!address || assetIndex < 0 || !sdkL1ActionClient) return
            if (!isReduceOnly) {
              try {
                await sdkL1ActionClient.updateLeverage({ asset: assetId, isCross, leverage })
              } catch (error) {
                toastSdkError(error, 'Error updating leverage')
                return
              }
            }
            const ok = await chaseEngine.start({
              account: address,
              coin: selectedAsset,
              assetId,
              szDecimals,
              isBuy,
              size: Number(assetAmount),
              reduceOnly: isReduceOnly,
              maxDistance: distance,
              builder: getOrderBuilder(false)
            })
            if (ok) {
              toast.success(`Chasing ${isBuy ? 'buy' : 'sell'} ${assetAmount} ${selectedAsset}`)
              setAssetAmount('')
              setUsdAmount('')
            }
          }}
        />
      </div>
    </div>
  )
}

export default Chase
