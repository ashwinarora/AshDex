'use client'

import { useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getAddress } from 'viem'
import { IconCash, IconCopy } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTradingAccount } from '@/hooks/useTradingAccount'

/**
 * Wallet mode: renders `children` (the Deposit button). Treasury mode:
 * "Fund this treasury", a dialog on sending it USDC. A deposit isn't a
 * multisig action and a bridge deposit credits the sender, so there is
 * nothing to propose in hl-tools.
 */
export const DepositOrFundTreasury = ({
  children,
  className,
  variant = 'default'
}: {
  children: ReactNode
  className?: string
  variant?: ComponentProps<typeof Button>['variant']
}) => {
  const { mode, treasury } = useTradingAccount()
  const [isOpen, setIsOpen] = useState(false)
  if (mode !== 'treasury' || !treasury) return <>{children}</>
  const address = getAddress(treasury.address)
  return (
    <>
      <Button
        variant={variant}
        className={className}
        onClick={() => setIsOpen(true)}
        data-testid="treasury-fund"
      >
        <IconCash className="size-4" />
        {'Fund this treasury'}
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-testid="treasury-fund-note">
          <DialogHeader>
            <DialogTitle>{'Fund this treasury'}</DialogTitle>
            <DialogDescription>
              {'Send USDC to this address on Hyperliquid, from any Hyperliquid account.'}
            </DialogDescription>
          </DialogHeader>
          <code
            className="break-all rounded bg-white/10 p-2 font-mono text-xs text-white"
            data-testid="treasury-fund-address"
          >
            {address}
          </code>
          <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              navigator.clipboard.writeText(address)
              toast.success('Address copied')
            }}
            data-testid="treasury-fund-copy"
          >
            <IconCopy className="size-3" />
            {'Copy'}
          </Button>
          <p className="text-xs text-amber-200">
            {'Sending to it on Arbitrum does not reach Hyperliquid.'}
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
