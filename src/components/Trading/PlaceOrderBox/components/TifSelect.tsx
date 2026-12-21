'use client'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { IconChevronDown } from '@tabler/icons-react'
import type { LimitTif } from '@/utils/orders/price'

const TIF_OPTIONS: { value: LimitTif; label: string; hint: string }[] = [
  {
    value: 'Gtc',
    label: 'GTC',
    hint: 'Good til cancelled: rests on the book until filled or cancelled'
  },
  {
    value: 'Ioc',
    label: 'IOC',
    hint: 'Immediate or cancel: fills what it can now, cancels the rest'
  },
  {
    value: 'Alo',
    label: 'ALO',
    hint: 'Add liquidity only (post only): rejected if it would fill immediately'
  }
]

export const tifLabel = (tif: LimitTif) => TIF_OPTIONS.find((o) => o.value === tif)?.label ?? tif

/** Time-in-force picker. `options` narrows the list (Scale only allows GTC / ALO). */
const TifSelect = ({
  value,
  onChange,
  options = ['Gtc', 'Ioc', 'Alo'],
  className
}: {
  value: LimitTif
  onChange: (tif: LimitTif) => void
  options?: LimitTif[]
  className?: string
}) => {
  const current = TIF_OPTIONS.find((o) => o.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={'outline'}
          size={'sm'}
          className={cn('bg-white/10 text-xs text-white/70 gap-1', className)}
          data-testid="tif-select"
          title={current?.hint}
        >
          <span className="text-white/50">{'TIF'}</span>
          <span className="text-white font-semibold">{current?.label ?? value}</span>
          <IconChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {TIF_OPTIONS.filter((o) => options.includes(o.value)).map((option) => (
          <DropdownMenuItem
            key={option.value}
            data-testid={`tif-option-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex flex-col items-start gap-0.5',
              option.value === value && 'text-primary'
            )}
          >
            <span className="text-xs font-semibold">{option.label}</span>
            <span className="text-[11px] text-white/60 whitespace-normal">{option.hint}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default TifSelect
