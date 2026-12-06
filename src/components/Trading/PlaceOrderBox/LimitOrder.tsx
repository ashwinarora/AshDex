'use client'
import { useEffect, useMemo, useState } from 'react'
import BuyOrSell from './components/BuyOrSell'
import AmountInput from './components/AmountInput'
import LeverageMargin from './components/LeverageMargin'
import TPSL, { TPSLType } from './components/TPSL'
import { IPlaceOrderProps } from '.'
import useIsSpot from '@/hooks/useIsSpot'
import AmountInputSpot from './components/AmountInputSpot'
import SetPrice from './components/SetPrice'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { usePerpTradingAccount } from '@/hooks/usePerpTradingAccount'
import { calculateLiquidationPrice } from '@/utils/utils'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { Toggle } from '@/components/ui/toggle'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import OrderButton from './components/OrderButton'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { IconCheckbox, IconChevronDown, IconInfoCircle, IconSquare } from '@tabler/icons-react'
import { useShallow } from 'zustand/react/shallow'
import Fees from './components/Fees'
import { useTradeUIStore } from '@/store/TradeUIStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import TifSelect from './components/TifSelect'
import type { LimitTif } from '@/utils/orders/price'
import { useAgentApproval } from '@/context/EstablishConnection'

const LimitOrder = ({ selectedAsset, isRTL }: IPlaceOrderProps) => {
  const {
    requestedLimitPrice,
    requestedAssetAmount,
    clearRequestedLimitPrice,
    clearRequestedAssetAmount
  } = useTradeUIStore()
  const [isBuy, setIsBuy] = useState<boolean>(true)
  const [isError, setIsError] = useState<boolean>(false)
  const [limitPrice, setLimitPrice] = useState<string>('')
  const [assetAmount, setAssetAmount] = useState<string>('')
  const [usdAmount, setUsdAmount] = useState<string>('')
  const [isCross, setIsCross] = useState<boolean>(true)
  const [leverage, setLeverage] = useState<number>(1)
  const [tif, setTif] = useState<LimitTif>('Gtc')
  const [isReduceOnly, setIsReduceOnly] = useState<boolean>(false)
  const isSpot = useIsSpot()
  const [tpsl, setTpsl] = useState<TPSLType>({
    isTpsl: false,
    takeProfit: 0,
    stopLoss: 0
  })
  const { clearingHouseState, perpsMeta, spotState, allMids } = useHyperliquidStore(
    useShallow((state) => ({
      clearingHouseState: state.clearingHouseState,
      perpsMeta: state.perpsMeta,
      spotState: state.spotState,
      allMids: state.allMids
    }))
  )
  const { spotKeyToName, data: spotMeta } = useSpotMeta()
  const { isAgentApproved, currentFeeApproval } = useAgentApproval()
  const isTradingEnabled = isAgentApproved && currentFeeApproval > 0

  const perpAccount = usePerpTradingAccount()
  const crossAccountValue = perpAccount.accountValue
  const withdrawable = perpAccount.withdrawable

  // R2-B9: warn when a limit price would cross the spread and fill as
  // taker. We don't have the L2 book in this component, so we use the
  // mid as a proxy: buy strictly above mid or sell strictly below mid
  // very likely crosses. Exact-mid is treated as maker-friendly to avoid
  // false positive warnings (in practice mid is midway between bid and
  // ask, so an order at mid rests without crossing).
  // How far the limit sits through the mid, in % (0 when it doesn't cross).
  // Applies to spot too: a mistyped spot limit fills just as badly.
  const crossPct = useMemo(() => {
    const price = Number(limitPrice)
    const mid = Number(allMids[selectedAsset])
    if (!Number.isFinite(price) || price <= 0) return 0
    if (!Number.isFinite(mid) || mid <= 0) return 0
    const pct = ((isBuy ? price - mid : mid - price) / mid) * 100
    return pct > 0 ? pct : 0
  }, [limitPrice, allMids, selectedAsset, isBuy])
  const wouldCrossSpread = crossPct > 0

  // R3-B15: describe the mismatch when reduce-only is on but the picked
  // direction adds to the existing position. Rendered as a helper line
  // under the Reduce Only toggle.
  const reduceOnlyMismatch = useMemo(() => {
    if (!isReduceOnly || isSpot || !clearingHouseState) return null
    const existing = clearingHouseState.assetPositions?.find(
      (pos) => pos.position.coin === selectedAsset
    )?.position
    if (!existing) return 'You have no open position on this asset — reduce-only will do nothing.'
    const szi = Number(existing.szi)
    if (szi > 0 && isBuy) return 'Reduce-only can only reduce your long — pick Short.'
    if (szi < 0 && !isBuy) return 'Reduce-only can only reduce your short — pick Long.'
    return null
  }, [isReduceOnly, isSpot, clearingHouseState, selectedAsset, isBuy])

  const liquidationPrice = () => {
    if (!limitPrice || !assetAmount || Number(limitPrice) === 0 || Number(assetAmount) === 0) {
      return 0
    }

    const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)
    const maxLeverage = perpsMeta?.universe[assetIndex]?.maxLeverage || 1

    return calculateLiquidationPrice({
      entryPrice: Number(limitPrice),
      positionSize: Number(assetAmount),
      leverage,
      isBuy,
      usdAmount: Number(usdAmount),
      isCross,
      maxLeverage,
      crossAccountValue
    })
  }

  useEffect(() => {
    if (!requestedLimitPrice && !requestedAssetAmount) return

    const price = Number(requestedLimitPrice ?? limitPrice)
    if (!price || Number.isNaN(price)) {
      if (requestedLimitPrice) setLimitPrice(requestedLimitPrice)
      clearRequestedLimitPrice()
      return
    }

    // Determine max tradable size in asset units
    let maxAssetTradable = Infinity

    if (!isSpot) {
      if (clearingHouseState) {
        const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], selectedAsset)
        const szDecimals = assetIndex !== -1 ? perpsMeta?.universe[assetIndex]?.szDecimals || 0 : 0

        let maxAllowedUsd = 0
        if (!isReduceOnly) {
          maxAllowedUsd = withdrawable * leverage
        } else {
          const existingPosition = clearingHouseState.assetPositions.find((pos) => {
            return pos.position.coin === selectedAsset
          })
          if (existingPosition) {
            const szi = Number(existingPosition.position.szi)
            // R3-B15: Reduce-Only means the order can only *reduce* the
            // existing position, not add to it. For a long (szi > 0) that
            // means selling (isBuy=false); for a short (szi < 0) that
            // means buying. Any other combo leaves maxAllowedUsd = 0 so the
            // OrderButton's own guard disables submit.
            const isReducingSide = (szi > 0 && !isBuy) || (szi < 0 && isBuy)
            if (isReducingSide) {
              // The whole position at this price (positionValue is at mark).
              maxAllowedUsd = Math.abs(szi) * price
            }
          }
        }
        maxAssetTradable = maxAllowedUsd / price
        if (Number.isNaN(maxAssetTradable)) maxAssetTradable = 0
        if (szDecimals && Number.isFinite(maxAssetTradable)) {
          maxAssetTradable = Number(maxAssetTradable.toFixed(szDecimals))
        }
      } else {
        maxAssetTradable = 0
      }
    } else {
      // Spot
      const assetName = spotKeyToName.get(selectedAsset) || ''
      const base = assetName.split('/')[0]
      if (spotState && base) {
        if (isBuy) {
          const usdcBal = Number(spotState.balances.find((b) => b.coin === 'USDC')?.total ?? 0)
          const usdcHold = Number(spotState.balances.find((b) => b.coin === 'USDC')?.hold ?? 0)
          const maxUsd = Math.max(usdcBal - usdcHold, 0)
          maxAssetTradable = maxUsd / price
        } else {
          const baseBal = Number(
            spotState.balances.find((b) => b.coin.split('/')[0] === base)?.total ?? 0
          )
          const baseHold = Number(
            spotState.balances.find((b) => b.coin.split('/')[0] === base)?.hold ?? 0
          )
          maxAssetTradable = Math.max(baseBal - baseHold, 0)
        }

        const szDecimals = spotMeta?.tokens.find((t) => t.name.includes(base))?.szDecimals || 0
        if (szDecimals && Number.isFinite(maxAssetTradable)) {
          maxAssetTradable = Number(maxAssetTradable.toFixed(szDecimals))
        }
      } else {
        maxAssetTradable = 0
      }
    }

    // Desired size from orderbook
    const desiredSz = Number(requestedAssetAmount || 0)
    const finalSz = Math.min(desiredSz, maxAssetTradable)

    // Apply values
    setLimitPrice(String(price))
    if (finalSz > 0) {
      setAssetAmount(String(finalSz))
      const nextUsd = finalSz * price
      if (!Number.isNaN(nextUsd)) setUsdAmount(String(nextUsd))
    }

    clearRequestedLimitPrice()
    clearRequestedAssetAmount()
  }, [
    requestedLimitPrice,
    requestedAssetAmount,
    isSpot,
    isReduceOnly,
    leverage,
    clearingHouseState,
    withdrawable,
    perpsMeta,
    spotState,
    selectedAsset
  ])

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
        {!isSpot ? (
          <>
            <LeverageMargin
              selectedAsset={selectedAsset}
              leverage={leverage}
              setLeverage={setLeverage}
              isRTL={isRTL}
            />
            <Separator orientation="horizontal" />
          </>
        ) : (
          <Separator orientation="horizontal" className="bg-transparent" />
        )}
        <div className="flex flex-col items-start rounded-md align-middle gap-2 w-full">
          <div
            className={cn(
              'flex items-center justify-between gap-2 w-full',
              isRTL && 'flex-row-reverse'
            )}
          >
            <p className="font-medium text-white/70 text-xs whitespace-nowrap">
              {'Limit price (USD)'}
            </p>
          </div>
          <SetPrice
            selectedAsset={selectedAsset}
            isRTL={isRTL}
            limitPrice={limitPrice}
            setLimitPrice={setLimitPrice}
            setUsdAmount={setUsdAmount}
            assetAmount={assetAmount}
          />
        </div>
        {isSpot ? (
          <AmountInputSpot
            selectedAsset={selectedAsset}
            assetAmount={assetAmount}
            setAssetAmount={setAssetAmount}
            usdAmount={usdAmount}
            setUsdAmount={setUsdAmount}
            limitPrice={limitPrice}
            isBuy={isBuy}
            setIsError={setIsError}
            isRTL={isRTL}
          />
        ) : (
          <AmountInput
            selectedAsset={selectedAsset}
            assetAmount={assetAmount}
            setAssetAmount={setAssetAmount}
            usdAmount={usdAmount}
            setUsdAmount={setUsdAmount}
            limitPrice={limitPrice}
            leverage={leverage}
            isReduceOnly={isReduceOnly}
            isBuy={isBuy}
            isRTL={isRTL}
            setIsError={setIsError}
          />
        )}
        <Separator orientation="horizontal" />

        <div
          className={cn(
            'flex items-center justify-center h-fit gap-1',
            isRTL && 'flex-row-reverse flex-wrap'
          )}
        >
          {!isSpot && (
            <Toggle
              size={'sm'}
              className="bg-white/10"
              pressed={isReduceOnly}
              onPressedChange={setIsReduceOnly}
            >
              {isReduceOnly ? (
                <IconCheckbox className="size-3" />
              ) : (
                <IconSquare className="size-3" />
              )}
              <p className="text-xs font-semibold">{'Reduce Only'}</p>
              <IconInfoCircle className="size-3" />
            </Toggle>
          )}
          {reduceOnlyMismatch && (
            <p className="text-yellow-500 text-xs w-full" data-testid="reduce-only-mismatch">
              {reduceOnlyMismatch}
            </p>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant={'outline'}
                className={cn(
                  'flex-2 text-xs',
                  tpsl.isTpsl ? 'bg-accent text-accent-foreground' : 'bg-white/10 text-white/70'
                )}
                size={'sm'}
              >
                {'TP/SL'}
                <IconChevronDown className="size-3" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end">
              <TPSL
                limitPrice={limitPrice}
                isBuy={isBuy}
                leverage={leverage}
                tpsl={tpsl}
                setTpsl={setTpsl}
              />
            </PopoverContent>
          </Popover>
          <TifSelect value={tif} onChange={setTif} className={cn(isRTL && 'w-full')} />
        </div>
        <Separator orientation="horizontal" />
        <div className="flex w-full flex-col gap-2 text-xs">
          {!isSpot && (
            <>
              <div className={cn('flex justify-between', isRTL && 'flex-row-reverse')}>
                <p className="text-white/70">{'Liquidation Price'}</p>
                <p className="text-white">{isTradingEnabled ? liquidationPrice() : 'N/A'}</p>
              </div>

              <div className={cn('flex justify-between', isRTL && 'flex-row-reverse')}>
                <p className="text-white/70">{'Margin Required'}</p>
                <p className="text-white">
                  {isTradingEnabled
                    ? `$${((Number(assetAmount) * Number(limitPrice)) / leverage).toFixed(2)}`
                    : 'N/A'}
                </p>
              </div>
            </>
          )}
          <div className={cn('flex justify-between', isRTL && 'flex-row-reverse')}>
            <p className="text-white/70">{'Order Value'}</p>
            <p className="text-white">
              {isTradingEnabled ? `$${Number(usdAmount).toFixed(2)}` : 'N/A'}
            </p>
          </div>
          <Fees isSpot={isSpot} isRTL={isRTL} />
        </div>
      </div>
      <div className="flex flex-col gap-2 h-fit w-full p-2">
        <Separator orientation="horizontal" />
        {/*
          R2-B9: warn (do not block) when the limit price would fill as a
          taker. Users have valid reasons to submit crossable limits (e.g.,
          post-only rejection wanted, or a quick fill-or-kill in the limit
          UI), so this is informational.
        */}
        {wouldCrossSpread && (
          <p
            className={cn(
              'text-xs',
              crossPct > 3 && tif !== 'Alo' ? 'text-red' : 'text-yellow-500'
            )}
            data-testid="marketable-limit-warning"
          >
            {tif === 'Alo'
              ? 'This post-only (ALO) order crosses the spread and will be rejected.'
              : crossPct > 3
                ? `This limit is ${crossPct.toFixed(1)}% ${isBuy ? 'above' : 'below'} the mid price. It fills immediately and can execute up to that price — check for a typo.`
                : 'This limit will fill immediately as a taker (crosses the current spread).'}
          </p>
        )}
        <OrderButton
          isBuy={isBuy}
          selectedAsset={selectedAsset}
          limitPrice={limitPrice}
          assetAmount={assetAmount}
          leverage={leverage}
          isCross={isCross}
          tif={tif}
          isReduceOnly={isSpot ? false : isReduceOnly}
          tpsl={tpsl}
          isError={isError}
          overMax={isError}
        />
      </div>
    </div>
  )
}
export default LimitOrder
