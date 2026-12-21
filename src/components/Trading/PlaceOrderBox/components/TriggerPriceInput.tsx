'use client'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import {
  firesImmediately,
  isPriceDraft,
  triggerDirection,
  type TriggerKind
} from '@/utils/orders/trigger'

/**
 * Trigger price for stop / take orders. Keeps the raw string so partially
 * typed decimals ("0.") survive, and explains which way the mark must move.
 */
const TriggerPriceInput = ({
  label,
  value,
  onChange,
  selectedAsset,
  isBuy,
  kind,
  isRTL
}: {
  label: string
  value: string
  onChange: (value: string) => void
  selectedAsset: string
  isBuy: boolean
  kind: TriggerKind
  isRTL: boolean
}) => {
  const markPx = useHyperliquidStore((s) => Number(s.allMids[selectedAsset]))
  const triggerPx = Number(value)
  const direction = triggerDirection(isBuy, kind)
  const immediate = firesImmediately({ isBuy, kind, triggerPx, markPx })

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="triggerPrice" className={cn('text-xs text-white/70', isRTL && 'text-end')}>
        {label}
      </label>
      <div className={cn('flex w-full gap-3 items-center', isRTL && 'flex-row-reverse')}>
        <Input
          id="triggerPrice"
          type="text"
          inputMode="decimal"
          placeholder="0"
          value={value}
          data-testid="trigger-price-input"
          onChange={(e) => {
            if (isPriceDraft(e.target.value)) onChange(e.target.value)
          }}
          className={cn(
            'w-full flex-1 text-end text-white placeholder:text-white',
            isRTL && 'text-start'
          )}
        />
        <Button
          variant="outline"
          size={'sm'}
          className="text-xs w-16 bg-transparent"
          disabled={!(markPx > 0)}
          onClick={() => onChange(String(markPx))}
        >
          {'Mid'}
        </Button>
      </div>
      {triggerPx > 0 && (
        <p
          className={cn('text-[11px]', immediate ? 'text-yellow-500' : 'text-white/50')}
          data-testid="trigger-direction-hint"
        >
          {immediate
            ? `The mark is already ${direction} ${value}, so this triggers immediately.`
            : `Triggers when the mark price ${direction === 'above' ? 'rises to' : 'falls to'} ${value}.`}
        </p>
      )}
    </div>
  )
}

export default TriggerPriceInput
