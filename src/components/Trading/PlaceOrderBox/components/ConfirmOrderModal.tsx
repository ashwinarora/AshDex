'use client'
import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { IconCheckbox, IconSquare } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '@/store/SettingsStore'

/** Opt-in "Confirm Order" step (Settings → Open Order Confirmation). */
const ConfirmOrderModal = ({
  isOpen,
  onClose,
  onConfirm,
  action,
  isBuy,
  size,
  price
}: {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  action: string
  isBuy: boolean
  size: string
  price: string
}) => {
  const setSetting = useSettingsStore((s) => s.set)
  const [dontShowAgain, setDontShowAgain] = useState(false)
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" data-testid="confirm-order-modal">
        <DialogHeader>
          <DialogTitle>{'Confirm Order'}</DialogTitle>
          <DialogDescription>{'Check the details before the order is sent.'}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-y-1 text-sm">
          <span className="text-white/70">{'Action'}</span>
          <span className={cn('text-end', isBuy ? 'text-green' : 'text-red')}>{action}</span>
          <span className="text-white/70">{'Size'}</span>
          <span className="text-end">{size}</span>
          <span className="text-white/70">{'Price'}</span>
          <span className="text-end">{price}</span>
        </div>
        <Toggle
          size="sm"
          className="w-fit bg-white/10"
          pressed={dontShowAgain}
          onPressedChange={setDontShowAgain}
        >
          {dontShowAgain ? <IconCheckbox className="size-3" /> : <IconSquare className="size-3" />}
          <span className="text-xs">{"Don't show this again"}</span>
        </Toggle>
        <DialogFooter>
          <Button
            className={cn(
              'w-full',
              isBuy ? 'bg-green hover:bg-green/80' : 'bg-red hover:bg-red/80'
            )}
            data-testid="confirm-order-submit"
            onClick={() => {
              if (dontShowAgain) setSetting('confirmOpenOrder', false)
              onConfirm()
            }}
          >
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default ConfirmOrderModal
