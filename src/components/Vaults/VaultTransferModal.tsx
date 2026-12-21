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
import { useAgentApproval } from '@/context/EstablishConnection'
import { toastSdkError } from '@/lib/toastSdkError'
import { toMicroUsd, vaultTransferProblem } from '@/utils/vaults'

/** Deposit into or withdraw from a vault (`vaultTransfer`, amounts in micro-USD). */
const VaultTransferModal = ({
  kind,
  vault,
  available,
  lockupDays,
  lockupUntil,
  onClose
}: {
  kind: 'deposit' | 'withdraw' | null
  vault: { address: `0x${string}`; name: string }
  available: number
  /** Lock-up after a deposit (HLP 4 days, user vaults 1 day). */
  lockupDays: number
  lockupUntil?: number
  onClose: () => void
}) => {
  const client = useHyperliquidStore((s) => s.sdkL1ActionClient)
  const { isAgentApproved, openModal } = useAgentApproval()
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  if (!kind) return null
  const problem = vaultTransferProblem(kind, amount, { available, lockupUntil })
  const close = () => {
    setAmount('')
    onClose()
  }

  const submit = async () => {
    const usd = toMicroUsd(amount)
    if (!client || !isAgentApproved) return openModal()
    if (usd === null) return
    setBusy(true)
    const toastId = toast.loading(kind === 'deposit' ? 'Depositing…' : 'Withdrawing…')
    try {
      await client.vaultTransfer({
        vaultAddress: vault.address,
        isDeposit: kind === 'deposit',
        usd
      })
      toast.success(
        `${kind === 'deposit' ? 'Deposited' : 'Withdrew'} $${amount} ${kind === 'deposit' ? 'into' : 'from'} ${vault.name}`,
        {
          id: toastId
        }
      )
      void queryClient.invalidateQueries({ queryKey: ['vaultDetails'] })
      void queryClient.invalidateQueries({ queryKey: ['vaultEquities'] })
      close()
    } catch (error) {
      toastSdkError(error, kind === 'deposit' ? 'Deposit failed' : 'Withdrawal failed', {
        id: toastId
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex flex-col gap-3" data-testid="vault-transfer-dialog">
        <DialogHeader>
          <DialogTitle>{`${kind === 'deposit' ? 'Deposit into' : 'Withdraw from'} ${vault.name}`}</DialogTitle>
          <DialogDescription>
            {kind === 'deposit'
              ? `Deposits are locked for ${lockupDays} day${lockupDays === 1 ? '' : 's'}; after that you can withdraw at any time.`
              : 'Withdrawals come back to your perps balance. The vault may close positions to pay you out.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            inputMode="decimal"
            aria-label="Amount in USDC"
            placeholder="0.00"
            value={amount}
            onChange={(e) => /^\d*\.?\d{0,6}$/.test(e.target.value) && setAmount(e.target.value)}
            data-testid="vault-amount"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAmount((Math.floor(available * 1e6) / 1e6).toString())}
          >
            {'Max'}
          </Button>
        </div>
        <p className="text-xs text-white/60">{`Available: $${available.toFixed(2)}`}</p>
        {amount && problem && <p className="text-xs text-red">{problem}</p>}
        <Button disabled={!!problem || busy} onClick={submit} data-testid="vault-submit">
          {kind === 'deposit' ? 'Deposit' : 'Withdraw'}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

export default VaultTransferModal
