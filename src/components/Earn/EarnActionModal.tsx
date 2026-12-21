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
import { useSpotDustingOptOut } from '@/hooks/useSpotDusting'
import {
  dustRemainderWarning,
  earnAmountProblem,
  type EarnOperation,
  type EarnRow
} from '@/utils/earn'

const TITLES: Record<EarnOperation, string> = {
  supply: 'Supply',
  withdraw: 'Withdraw',
  borrow: 'Borrow',
  repay: 'Repay'
}

const trim = (n: number, decimals: number) => {
  const f = Math.floor(n * 10 ** decimals) / 10 ** decimals
  return f.toFixed(decimals).replace(/\.?0+$/, '')
}

/** Supply / Withdraw / Borrow / Repay one Earn asset (`borrowLend`, signed by the agent). */
const EarnActionModal = ({
  op,
  row,
  walletBalance,
  onClose
}: {
  op: EarnOperation | null
  row: EarnRow | null
  /** Spot balance free to move, for Supply and Repay. */
  walletBalance: number
  onClose: () => void
}) => {
  const queryClient = useQueryClient()
  const client = useHyperliquidStore((s) => s.sdkL1ActionClient)
  const { data: optedOut } = useSpotDustingOptOut()
  const { isAgentApproved, openModal: openAgentModal } = useAgentApproval()
  const [amount, setAmount] = useState('')
  // "Max" on Withdraw / Repay means everything, including interest that accrues
  // before the signature lands: sent as `amount: null`, not a rounded number.
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!op || !row) return null

  const decimals = Math.min(row.decimals, 8)
  const max =
    op === 'supply'
      ? walletBalance
      : op === 'withdraw'
        ? row.supplied
        : op === 'repay'
          ? Math.min(row.borrowed, walletBalance)
          : null
  const problem = earnAmountProblem(op, amount, max, row.oraclePx)
  const dustingOn = optedOut === false
  const dust = dustRemainderWarning(op, Number(amount), walletBalance, row.oraclePx, dustingOn)
  const isAll = all && (op === 'withdraw' || (op === 'repay' && row.borrowed <= walletBalance))

  const submit = async () => {
    if (!client || !isAgentApproved) {
      openAgentModal()
      return
    }
    setBusy(true)
    const toastId = toast.loading(`${TITLES[op]}ing ${row.name}…`)
    try {
      await client.borrowLend({ operation: op, token: row.token, amount: isAll ? null : amount })
      toast.success(`${TITLES[op]} ${isAll ? 'all' : amount} ${row.name} done`, { id: toastId })
      void queryClient.invalidateQueries({ queryKey: ['earnUserState'] })
      void queryClient.invalidateQueries({ queryKey: ['earnReserves'] })
      setAmount('')
      setAll(false)
      onClose()
    } catch (error) {
      toastSdkError(error, `${TITLES[op]} failed`, { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (o) return
        setAmount('')
        setAll(false)
        onClose()
      }}
    >
      <DialogContent className="flex flex-col gap-3" data-testid="earn-dialog">
        <DialogHeader>
          <DialogTitle>{`${TITLES[op]} ${row.name}`}</DialogTitle>
          <DialogDescription>
            {op === 'supply'
              ? row.ltv === null
                ? `Earn ${(row.supplyApy * 100).toFixed(2)}% a year, paid by borrowers.`
                : `Use ${row.name} as collateral: borrow up to ${(row.ltv * 100).toFixed(0)}% of its value.`
              : op === 'borrow'
                ? `Pay ${(row.borrowApy * 100).toFixed(2)}% a year. Collateral stays locked until you repay.`
                : op === 'repay'
                  ? `You owe ${trim(row.borrowed, decimals)} ${row.name}.`
                  : `You have ${trim(row.supplied, decimals)} ${row.name} supplied.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            inputMode="decimal"
            aria-label={`${TITLES[op]} amount`}
            placeholder="0.0"
            value={amount}
            onChange={(e) => {
              if (!/^\d*\.?\d*$/.test(e.target.value)) return
              setAmount(e.target.value)
              setAll(false)
            }}
            data-testid="earn-amount"
          />
          {max !== null && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAmount(trim(max, decimals))
                setAll(true)
              }}
            >
              {'Max'}
            </Button>
          )}
        </div>
        {max !== null && (
          <p className="text-xs text-white/60">{`Available: ${trim(max, decimals)} ${row.name}`}</p>
        )}
        {amount && problem && <p className="text-xs text-red">{problem}</p>}
        {!problem && dust && (
          <p className="text-xs text-yellow-500" data-testid="earn-dust-warning">
            {dust}
          </p>
        )}
        <Button disabled={!!problem || busy} onClick={submit} data-testid="earn-submit">
          {TITLES[op]}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

export default EarnActionModal
