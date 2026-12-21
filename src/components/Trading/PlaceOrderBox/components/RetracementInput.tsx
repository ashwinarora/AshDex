'use client'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isPriceDraft } from '@/utils/orders/trigger'

export type RetracementMode = 'pct' | 'px'

/** Retracement distance for a trailing stop, in % or quote (USDC), with 5% / 10% presets. */
const RetracementInput = ({
  value,
  onChange,
  mode,
  onModeChange,
  quote = 'USDC',
  isRTL
}: {
  value: string
  onChange: (value: string) => void
  mode: RetracementMode
  onModeChange: (mode: RetracementMode) => void
  quote?: string
  isRTL: boolean
}) => (
  <div className="flex flex-col gap-1">
    <label htmlFor="retracement" className={cn('text-xs text-white/70', isRTL && 'text-end')}>
      {'Retracement'}
    </label>
    <div className={cn('flex w-full gap-1 items-center', isRTL && 'flex-row-reverse')}>
      <Input
        id="retracement"
        type="text"
        inputMode="decimal"
        placeholder="0"
        value={value}
        data-testid="retracement-input"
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
        size="sm"
        className="text-xs w-16 bg-white/10"
        data-testid="retracement-mode"
        onClick={() => onModeChange(mode === 'pct' ? 'px' : 'pct')}
        title="Switch between percent and absolute distance"
      >
        {mode === 'pct' ? '%' : quote}
      </Button>
      {mode === 'pct' &&
        ['5', '10'].map((preset) => (
          <Button
            key={preset}
            variant="outline"
            size="sm"
            className={cn(
              'text-xs w-12',
              value === preset ? 'bg-primary text-white' : 'bg-white/10'
            )}
            onClick={() => onChange(preset)}
          >
            {`${preset}%`}
          </Button>
        ))}
    </div>
  </div>
)

export default RetracementInput
