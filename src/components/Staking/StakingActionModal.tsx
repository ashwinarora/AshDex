'use client'
import { useState } from 'react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { toastSdkError } from '@/lib/toastSdkError'
import { stakingProblem, toWei, type StakingAction } from '@/utils/staking'

const COPY: Record<StakingAction, { title: string; body: string; done: string }> = {
  toStaking: {
    title: 'Transfer HYPE to staking',
    body: 'Moves HYPE from your spot balance to your staking balance, ready to delegate.',
    done: 'Moved to staking'
  },
  toSpot: {
    title: 'Transfer HYPE to spot',
    body: 'Undelegated staking HYPE returns to spot after the unstaking queue (7 days on mainnet).',
    done: 'Unstaking started'
  },
  delegate: {
    title: 'Delegate',
    body: 'Delegated HYPE earns staking rewards. It stays with this validator until a short lock-up ends (1 day on mainnet).',
    done: 'Delegated'
  },
  undelegate: {
    title: 'Undelegate',
    body: 'Undelegated HYPE stays in your staking balance; move it to spot separately.',
    done: 'Undelegated'
  }
}

/** Staking transfers and delegations: wallet-signed (`cDeposit`, `cWithdraw`, `tokenDelegate`). */
const StakingActionModal = ({
  action,
  validator,
  available,
  lockedUntil,
  onClose
}: {
  action: StakingAction | null
  validator?: { address: string; name: string }
  available: number
  lockedUntil?: number | null
  onClose: () => void
}) => {
  const client = useHyperliquidStore((s) => s.sdkUserSignerClient)
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  if (!action) return null
  const copy = COPY[action]
  const problem = stakingProblem(action, amount, { available, lockedUntil })
  const close = () => {
    setAmount('')
    onClose()
  }

  const submit = async () => {
    const wei = toWei(amount)
    if (!client || wei === null) return
    setBusy(true)
    const toastId = toast.loading('Confirm in your wallet…')
    try {
      if (action === 'toStaking') await client.cDeposit({ wei })
      else if (action === 'toSpot') await client.cWithdraw({ wei })
      else
        await client.tokenDelegate({
          validator: validator!.address as `0x${string}`,
          wei,
          isUndelegate: action === 'undelegate'
        })
      toast.success(`${copy.done}: ${amount} HYPE${validator ? ` · ${validator.name}` : ''}`, {
        id: toastId
      })
      void queryClient.invalidateQueries({ queryKey: ['staking'] })
      close()
    } catch (error) {
      toastSdkError(error, `${copy.title} failed`, { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex flex-col gap-3" data-testid="staking-dialog">
        <DialogHeader>
          <DialogTitle>{validator ? `${copy.title} · ${validator.name}` : copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            inputMode="decimal"
            aria-label="Amount in HYPE"
            placeholder="0.0"
            value={amount}
            onChange={(e) => /^\d*\.?\d{0,8}$/.test(e.target.value) && setAmount(e.target.value)}
            data-testid="staking-amount"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAmount((Math.floor(available * 1e8) / 1e8).toString())}
          >
            {'Max'}
          </Button>
        </div>
        <p className="text-xs text-white/60">{`Available: ${available} HYPE`}</p>
        {amount && problem && <p className="text-xs text-red">{problem}</p>}
        {!client && (
          <p className="text-xs text-yellow-500">{'Connect a wallet to sign staking actions.'}</p>
        )}
        <Button
          disabled={!!problem || busy || !client}
          onClick={submit}
          data-testid="staking-submit"
        >
          {copy.title}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

export default StakingActionModal
