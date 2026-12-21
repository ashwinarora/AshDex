'use client'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const HOLD_MS = 1000

/**
 * A button that fires only after being held down for a second (Settings →
 * "Hold to confirm Close All"). Releasing early cancels; the fill shows progress.
 */
const HoldButton = ({
  onConfirm,
  children,
  className,
  disabled,
  ...rest
}: {
  onConfirm: () => void
  children: React.ReactNode
  className?: string
  disabled?: boolean
  'data-testid'?: string
}) => {
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }
  useEffect(() => cancel, [])
  return (
    <Button
      {...rest}
      type="button"
      disabled={disabled}
      className={cn('relative overflow-hidden select-none', className)}
      onPointerDown={() => {
        setHolding(true)
        timer.current = setTimeout(() => {
          timer.current = null
          setHolding(false)
          onConfirm()
        }, HOLD_MS)
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      // Keyboard users hold Enter/Space the same way.
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !timer.current) {
          e.preventDefault()
          setHolding(true)
          timer.current = setTimeout(() => {
            timer.current = null
            setHolding(false)
            onConfirm()
          }, HOLD_MS)
        }
      }}
      onKeyUp={cancel}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-white/25"
        style={{
          width: holding ? '100%' : '0%',
          transition: holding ? `width ${HOLD_MS}ms linear` : 'none'
        }}
      />
      <span className="relative">{holding ? 'Keep holding…' : children}</span>
    </Button>
  )
}

export default HoldButton
