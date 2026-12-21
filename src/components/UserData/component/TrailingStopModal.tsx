'use client'
import { useEffect, useState } from 'react'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Toggle } from '@/components/ui/toggle'
import { IconCheckbox, IconSquare } from '@tabler/icons-react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { getPerpsUniverseIndex } from '@/utils/utils'
import { isPriceDraft } from '@/utils/orders/trigger'
import { initialTrailingTrigger, validateTrailingStop } from '@/utils/orders/trailingStop'
import RetracementInput, {
  type RetracementMode
} from '@/components/Trading/PlaceOrderBox/components/RetracementInput'
import { placeTrailingStop } from '@/components/Trading/PlaceOrderBox/components/placeTrailingStop'

type Position = ClearinghouseStateResponse['assetPositions'][number]['position']

/** "Trailing" on a position row: a reduce-only trailing stop that closes the position. */
const TrailingStopModal = ({
  isOpen,
  onClose,
  position
}: {
  isOpen: boolean
  onClose: () => void
  position?: Position
}) => {
  const { allMids, perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((s) => ({
      allMids: s.allMids,
      perpsMeta: s.perpsMeta,
      sdkL1ActionClient: s.sdkL1ActionClient
    }))
  )
  const [retracementValue, setRetracementValue] = useState('')
  const [mode, setMode] = useState<RetracementMode>('pct')
  const [percent, setPercent] = useState(100)
  const [useActivation, setUseActivation] = useState(false)
  const [activationPx, setActivationPx] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setRetracementValue('')
      setPercent(100)
      setUseActivation(false)
      setActivationPx('')
    }
  }, [isOpen])

  if (!position) return null
  const coin = position.coin
  const isLong = Number(position.szi) > 0
  const assetIndex = getPerpsUniverseIndex(perpsMeta?.universe || [], coin)
  const assetId = perpsMeta?.universe[assetIndex]?.assetId ?? assetIndex
  const szDecimals = perpsMeta?.universe[assetIndex]?.szDecimals ?? 0
  const absSize = Math.abs(Number(position.szi))
  const lot = 10 ** szDecimals
  const size = Math.floor(((absSize * percent) / 100) * lot + 1e-9) / lot
  const markPx = Number(allMids[coin])
  const retracement = { mode, value: Number(retracementValue) } as const
  const activation = useActivation && Number(activationPx) > 0 ? Number(activationPx) : null
  // Closing order is reduce-only, so the $10 minimum doesn't apply; check the rest.
  const problem = validateTrailingStop({
    retracement,
    size,
    markPx: 0,
    isBuy: !isLong,
    activationPx: activation
  })
  const preview =
    !problem && markPx > 0
      ? initialTrailingTrigger({ isBuy: !isLong, referencePx: activation ?? markPx, retracement })
      : null

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Set Trailing Stop'}</DialogTitle>
          <DialogDescription>
            {'This closes the position once the price retraces by the amount set.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-1 text-xs">
          <span className="text-white/70">{'Position'}</span>
          <span className="text-end">{`${position.szi} ${coin} (${isLong ? 'Long' : 'Short'})`}</span>
          <span className="text-white/70">{'Entry Price'}</span>
          <span className="text-end">{position.entryPx}</span>
          <span className="text-white/70">{'Mark Price'}</span>
          <span className="text-end">{markPx || '--'}</span>
        </div>
        <RetracementInput
          value={retracementValue}
          onChange={setRetracementValue}
          mode={mode}
          onModeChange={setMode}
          isRTL={false}
        />
        <div className="flex flex-col gap-2">
          <div className="flex justify-between text-xs">
            <span className="text-white/70">{'Size'}</span>
            <span>{`${size} ${coin} (${percent}%)`}</span>
          </div>
          <Slider
            min={1}
            max={100}
            step={1}
            value={[percent]}
            onValueChange={(v) => setPercent(v[0])}
          />
        </div>
        <Toggle
          size="sm"
          className="bg-white/10 w-fit"
          pressed={useActivation}
          onPressedChange={setUseActivation}
        >
          {useActivation ? <IconCheckbox className="size-3" /> : <IconSquare className="size-3" />}
          <span className="text-xs font-semibold">{'Activation Price'}</span>
        </Toggle>
        {useActivation && (
          <Input
            type="text"
            inputMode="decimal"
            placeholder="Activation Price (USDC)"
            value={activationPx}
            onChange={(e) => isPriceDraft(e.target.value) && setActivationPx(e.target.value)}
            className="text-end"
          />
        )}
        <p className="text-xs text-white/60">
          {`When the mark price retraces by ${retracement.value > 0 ? (mode === 'pct' ? `${retracementValue}%` : `${retracementValue} USDC`) : '--'} from the best price recorded since activation, a stop market order is placed.`}
          {preview !== null &&
            ` ${activation ? 'Once active' : 'Starting now'}, the stop would sit near ${Number(preview.toPrecision(6))}.`}
        </p>
        {problem && retracementValue !== '' && <p className="text-yellow-500 text-xs">{problem}</p>}
        <DialogFooter>
          <Button
            className="w-full"
            disabled={!!problem || busy || assetIndex < 0}
            data-testid="trailing-modal-confirm"
            onClick={async () => {
              setBusy(true)
              const oid = await placeTrailingStop({
                client: sdkL1ActionClient,
                asset: assetId,
                coin,
                isBuy: !isLong,
                size: String(size),
                reduceOnly: true,
                retracement,
                activationPx: activation,
                szDecimals
              })
              setBusy(false)
              if (oid !== null) onClose()
            }}
          >
            {'Confirm'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default TrailingStopModal
