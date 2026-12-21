'use client'
import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { IconArrowsDownUp, IconChevronDown } from '@tabler/icons-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { useUserFee } from '@/hooks/useUserFee'
import { useAgentApproval } from '@/context/EstablishConnection'
import { placeSpotOrder } from '@/components/Trading/PlaceOrderBox/components/placeSpotOrder'
import { SWAP_MAX_SLIPPAGE_PCT, swapOrder, swapTokens } from '@/utils/swap'
import { useL2Book } from '@/hooks/useL2Book'
import { estimateMarketFill } from '@/utils/orders/slippage'

const USDC = 'USDC'

/**
 * Swap between USDC and a stablecoin, like Hyperliquid's "Swap Stablecoins":
 * one side is always USDC, and it's a market order that leaves anything
 * beyond 1% from the mid unfilled. Sent without a builder fee.
 */
const StableSwapModal = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
  const { allMids, spotState, sdkL1ActionClient, pushNewOpenOrders } = useHyperliquidStore(
    useShallow((s) => ({
      allMids: s.allMids,
      spotState: s.spotState,
      sdkL1ActionClient: s.sdkL1ActionClient,
      pushNewOpenOrders: s.pushNewOpenOrders
    }))
  )
  const { data: spotMeta, spotKeyToName } = useSpotMeta()
  const { data: fees } = useUserFee()
  const { isAgentApproved, openModal: openAgentModal } = useAgentApproval()
  const tokens = useMemo(() => swapTokens(spotMeta), [spotMeta])

  // The non-USDC side, and which way the swap goes.
  const [stableLabel, setStableLabel] = useState<string | null>(null)
  const [sellUsdc, setSellUsdc] = useState(true)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const stable = tokens.find((t) => t.label === stableLabel) ?? tokens[0]
  const sellLabel = sellUsdc ? USDC : stable?.label
  const buyLabel = sellUsdc ? stable?.label : USDC
  const options = [USDC, ...tokens.map((t) => t.label)]

  const balanceOf = (token: string) => {
    const b = spotState.balances.find((x) => x.coin === token)
    return b ? Math.max(0, Number(b.total) - Number(b.hold)) : 0
  }
  const available = stable ? balanceOf(sellUsdc ? USDC : stable.token) : 0
  const mid = stable ? Number(allMids[stable.pair]) : NaN
  const amountNum = Number(amount)
  const order =
    stable && Number.isFinite(mid)
      ? swapOrder({ sellUsdc, amount: amountNum, mid, szDecimals: stable.szDecimals })
      : null
  const notional = order ? (sellUsdc ? amountNum : order.receive) : 0
  // How much of it the live book can fill within the 1% bound.
  const book = useL2Book(stable?.pair, isOpen)
  const fillable = useMemo(() => {
    if (!order || !book) return null
    const [bids, asks] = book.levels
    return estimateMarketFill({
      levels: order.isBuy ? asks : bids,
      size: Number(order.size),
      isBuy: order.isBuy,
      referencePx: mid,
      boundPx: Number(order.limitPx)
    }).filledSz
  }, [order, book, mid])
  const takerRate = Number(fees?.userSpotCrossRate ?? NaN)
  const fee = order && Number.isFinite(takerRate) ? notional * takerRate : null

  // Rules Hyperliquid enforces are warnings; it decides.
  const warning =
    amountNum > available + 1e-9
      ? `That's more than your ${sellLabel} balance`
      : order && notional < 10
        ? 'Hyperliquid usually refuses orders under $10'
        : fillable === 0
          ? `Nothing on the ${stable?.label}/USDC book within ${SWAP_MAX_SLIPPAGE_PCT}% of the mid: this swap won't fill`
          : order && fillable !== null && fillable < Number(order.size)
            ? `Only part of this can fill within ${SWAP_MAX_SLIPPAGE_PCT}%; the rest is left unfilled`
            : null

  const pick = (side: 'sell' | 'buy', label: string) => {
    if (label === USDC) {
      // USDC on this side: the stablecoin moves to the other one.
      setSellUsdc(side === 'sell')
    } else {
      setStableLabel(label)
      setSellUsdc(side === 'buy')
    }
    setAmount('')
  }

  const submit = async () => {
    if (!order || !stable || !spotMeta) return
    setBusy(true)
    try {
      await placeSpotOrder({
        sdkL1ActionClient,
        spotMeta,
        selectedAsset: stable.pair,
        isBuy: order.isBuy,
        limitPrice: order.limitPx,
        assetAmount: order.size,
        tif: 'FrontendMarket',
        builder: undefined,
        spotKeyToName,
        pushNewOpenOrders
      })
      setAmount('')
    } finally {
      setBusy(false)
    }
  }

  const tokenMenu = (side: 'sell' | 'buy', current: string | undefined) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-between bg-white/5"
          data-testid={`swap-${side}`}
        >
          <span className="text-white/50 text-xs">{side === 'sell' ? 'Sell' : 'Buy'}</span>
          <span className="flex items-center gap-1 text-white">
            {current}
            <IconChevronDown className="size-3" />
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {options.map((o) => (
          <DropdownMenuItem key={o} onClick={() => pick(side, o)}>
            {o}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-3" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{'Swap Stablecoins'}</DialogTitle>
        </DialogHeader>
        {tokens.length === 0 ? (
          <p className="text-sm text-white/60">
            {'No stablecoin pairs with USDC on this network.'}
          </p>
        ) : (
          <>
            {tokenMenu('sell', sellLabel)}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-white/60">
                <span>{'Amount'}</span>
                <button
                  type="button"
                  className="hover:text-primary"
                  data-testid="swap-max"
                  onClick={() => setAmount(String(Math.floor(available * 100) / 100))}
                >
                  {`Max: ${available.toFixed(2)} ${sellLabel}`}
                </button>
              </div>
              <Input
                inputMode="decimal"
                placeholder="0.00"
                aria-label={`Amount of ${sellLabel} to swap`}
                data-testid="swap-amount"
                value={amount}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === '' || /^\d*\.?\d*$/.test(v)) setAmount(v)
                }}
              />
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="self-center"
              aria-label="Swap sides"
              data-testid="swap-flip"
              onClick={() => {
                setSellUsdc(!sellUsdc)
                setAmount('')
              }}
            >
              <IconArrowsDownUp className="size-4" />
            </Button>
            {tokenMenu('buy', buyLabel)}
            <div className="flex flex-col gap-1 text-xs text-white/70">
              <div className="flex justify-between">
                <span>{'You receive approx.'}</span>
                <span data-testid="swap-receive" className="text-white">
                  {order
                    ? `${order.receive.toLocaleString(undefined, { maximumFractionDigits: sellUsdc ? stable.szDecimals : 2 })} ${buyLabel}`
                    : `0 ${buyLabel}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{'Estimated fee'}</span>
                <span data-testid="swap-fee">{fee === null ? '—' : `$${fee.toFixed(4)}`}</span>
              </div>
            </div>
            {warning && (
              <p className="text-xs text-yellow-500" data-testid="swap-warning">
                {warning}
              </p>
            )}
            {isAgentApproved ? (
              <Button data-testid="swap-submit" disabled={!order || busy} onClick={submit}>
                {busy ? 'Swapping…' : `Swap ${sellLabel} for ${buyLabel}`}
              </Button>
            ) : (
              <Button onClick={() => openAgentModal()}>{'Enable Trading'}</Button>
            )}
            <p className="text-[11px] text-white/50 text-center">
              {`A market order on the ${stable.label}/USDC book. Anything more than ${SWAP_MAX_SLIPPAGE_PCT}% from the mid is left unfilled.`}
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default StableSwapModal
