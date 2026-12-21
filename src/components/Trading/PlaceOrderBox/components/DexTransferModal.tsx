'use client'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useHyperliquidStore, useIsUnified } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { toastSdkError } from '@/lib/toastSdkError'
import { isPriceDraft } from '@/utils/orders/trigger'

/**
 * Move collateral between the account and a HIP-3 dex. Some dexes keep their
 * own balance (their markets show nothing available until funded), so this
 * is the "Transfer to/from {dex}" step. User-signed `sendAsset` to self.
 */
const DexTransferModal = ({
  isOpen,
  onClose,
  dex,
  collateralToken
}: {
  isOpen: boolean
  onClose: () => void
  dex: string
  collateralToken: number
}) => {
  const { sdkUserSignerClient, dexClearingHouseStates, spotState, mainClearingHouseState } =
    useHyperliquidStore(
      useShallow((s) => ({
        sdkUserSignerClient: s.sdkUserSignerClient,
        dexClearingHouseStates: s.dexClearingHouseStates,
        spotState: s.spotState,
        mainClearingHouseState: s.mainClearingHouseState
      }))
    )
  const { data: spotMeta } = useSpotMeta()
  const { address } = useTradingAccount()
  const isUnified = useIsUnified()
  const [direction, setDirection] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const token = spotMeta?.tokens.find((t) => t.index === collateralToken)
  const tokenName = token?.name ?? 'USDC'
  // Unified accounts keep collateral in spot; manual accounts in the main perp dex.
  const sourceAccount = isUnified ? 'spot' : ''

  const available = useMemo(() => {
    if (direction === 'out') return Number(dexClearingHouseStates[dex]?.withdrawable ?? 0)
    if (isUnified) {
      const bal = spotState.balances.find((b) => 'token' in b && b.token === collateralToken)
      return bal ? Number(bal.total) - Number(bal.hold) : 0
    }
    return collateralToken === 0 ? Number(mainClearingHouseState?.withdrawable ?? 0) : 0
  }, [
    direction,
    dexClearingHouseStates,
    dex,
    isUnified,
    spotState,
    collateralToken,
    mainClearingHouseState
  ])

  const submit = async () => {
    if (!sdkUserSignerClient || !address || !token) return
    const value = Number(amount)
    if (!(value > 0) || value > available) return
    setBusy(true)
    const toastId = toast.loading(
      direction === 'in' ? `Moving ${tokenName} to ${dex}...` : `Moving ${tokenName} back...`
    )
    try {
      await sdkUserSignerClient.sendAsset({
        destination: address,
        sourceDex: direction === 'in' ? sourceAccount : dex,
        destinationDex: direction === 'in' ? dex : sourceAccount,
        token: `${token.name}:${token.tokenId}`,
        amount,
        fromSubAccount: ''
      })
      toast.success(
        direction === 'in'
          ? `${amount} ${tokenName} is now available on ${dex}`
          : `${amount} ${tokenName} moved back`,
        { id: toastId }
      )
      setAmount('')
      onClose()
    } catch (error) {
      toastSdkError(error, 'Transfer failed', { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" data-testid="dex-transfer-modal">
        <DialogHeader>
          <DialogTitle>{`Transfer ${tokenName} · ${dex}`}</DialogTitle>
          <DialogDescription>
            {`Markets on ${dex} use their own ${tokenName} balance. Move ${tokenName} in to trade there, or back when you're done.`}
          </DialogDescription>
        </DialogHeader>
        <ToggleGroup
          type="single"
          className="w-full bg-white/10"
          value={direction}
          onValueChange={(v) => v && setDirection(v as 'in' | 'out')}
        >
          <ToggleGroupItem value="in" className="flex-1 text-xs">{`To ${dex}`}</ToggleGroupItem>
          <ToggleGroupItem value="out" className="flex-1 text-xs">{`From ${dex}`}</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-xs text-white/70">
            <span>{'Amount'}</span>
            <button
              type="button"
              className="hover:text-primary"
              onClick={() => setAmount(String(Math.floor(available * 100) / 100))}
            >
              {`Max: ${available.toFixed(2)} ${tokenName}`}
            </button>
          </div>
          <Input
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            data-testid="dex-transfer-amount"
            onChange={(e) => isPriceDraft(e.target.value) && setAmount(e.target.value)}
            className="text-end"
          />
        </div>
        <DialogFooter>
          <Button
            className="w-full"
            disabled={busy || !(Number(amount) > 0) || Number(amount) > available || !token}
            onClick={submit}
            data-testid="dex-transfer-confirm"
          >
            {direction === 'in' ? `Move to ${dex}` : 'Move back'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default DexTransferModal
