import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { getLeverageTicks, getPerpsUniverseIndex } from '@/utils/utils'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ToggleGroupItem } from '@/components/ui/toggle-group'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { IconMinus, IconPlus, IconWallet } from '@tabler/icons-react'
import { Separator } from '@/components/ui/separator'
import { useAgentApproval } from '@/context/EstablishConnection'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useWalletModal } from '@/context/WalletModalContext'
interface LeverageModalProps {
  isOpen: boolean
  onClose: () => void
  asset?: ClearinghouseStateResponse['assetPositions'][number]['position']
}

const LeverageModal = ({ isOpen, onClose, asset }: LeverageModalProps) => {
  const isRTL = false
  const { perpsMeta, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      perpsMeta: state.perpsMeta,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const { isAgentApproved, openModal: openAgentModal, currentFeeApproval } = useAgentApproval()
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  const maxLeverage = useMemo(() => {
    if (!perpsMeta?.universe.length || !asset) return 1
    const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, asset.coin)
    return perpsMeta.universe[assetIndex]?.maxLeverage || 1
  }, [perpsMeta, asset])

  const [leverage, setLeverage] = useState<number>(asset?.leverage.value ?? 1)
  const isCross = asset?.leverage.type !== 'isolated'
  const onlyIsolated = useMemo(() => {
    if (!perpsMeta || !asset) return false
    const meta = perpsMeta.universe[getPerpsUniverseIndex(perpsMeta.universe, asset.coin)] as
      | { onlyIsolated?: boolean; marginMode?: string }
      | undefined
    return (
      !!meta?.onlyIsolated ||
      meta?.marginMode === 'strictIsolated' ||
      meta?.marginMode === 'noCross'
    )
  }, [perpsMeta, asset])

  // BUG-L3: `useState` only reads the initial value on mount. When the modal
  // opens from a position row the `asset` prop can still be loading, so the
  // slider stays at 1x even after the position hydrates. Re-sync when the
  // asset (or its current leverage) changes so the dialog reflects reality.
  useEffect(() => {
    if (asset && typeof asset.leverage.value === 'number') {
      setLeverage(asset.leverage.value)
    }
  }, [asset?.coin, asset?.leverage.value, asset?.leverage.type, isOpen])

  const marks = useMemo(() => [...getLeverageTicks(maxLeverage, 3)], [maxLeverage])

  const handleLeverageChange = async () => {
    if (!asset) return
    const toastId = toast.loading('Updating leverage...')
    try {
      if (!sdkL1ActionClient) return
      if (!perpsMeta) return
      const assetIndex = getPerpsUniverseIndex(perpsMeta.universe, asset.coin)
      const assetId = perpsMeta.universe[assetIndex]?.assetId ?? assetIndex
      await sdkL1ActionClient.updateLeverage({
        asset: assetId,
        isCross: asset.leverage.type === 'cross',
        leverage: leverage
      })
      onClose()
      toast.success(
        `${asset.leverage.type === 'cross' ? 'Cross' : 'Isolated'} ${leverage}x set for ${asset.coin}`,
        {
          id: toastId
        }
      )
    } catch (error) {
      onClose()
      toastSdkError(error, 'Error updating leverage', { id: toastId })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex flex-col gap-4" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{'Leverage & Margin Mode'}</DialogTitle>
          <DialogDescription className={cn(isRTL && 'text-end')}>
            {'Control the leverage used for'} {asset?.coin} {'positions. The maximum leverage is'}{' '}
            {maxLeverage}x. {'Max position size decreases the higher your leverage.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <ToggleGroup
            type="single"
            size="sm"
            className="w-full bg-white/10"
            value={isCross && !onlyIsolated ? 'cross' : 'isolated'}
            data-testid="margin-mode-toggle"
          >
            {/* Hyperliquid rejects margin-mode changes while a position is open,
                and this modal is opened from an open position. */}
            <ToggleGroupItem value="cross" className="flex-1 text-xs" disabled>
              {'Cross'}
            </ToggleGroupItem>
            <ToggleGroupItem value="isolated" className="flex-1 text-xs" disabled>
              {'Isolated'}
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-[11px] text-white/60">
            {onlyIsolated
              ? 'This market only supports isolated margin.'
              : 'Margin mode can only be changed while you have no open position in this market.'}
          </p>
          <div className={cn('flex items-center justify-between', isRTL && 'flex-row-reverse')}>
            <p
              className={cn('text-xs font-medium transition-colors duration-150', 'text-white/70')}
            >
              {'Leverage'}
            </p>
            <div className="flex items-center gap-2">
              <Button
                onClick={() => setLeverage((prev) => Math.max(prev - 1, 1))}
                variant="outline"
                size="icon"
              >
                <IconMinus className="size-4" />
              </Button>
              <Input
                aria-label="Leverage"
                className={cn('w-16 text-white')}
                value={leverage}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value))
                  if (Number.isFinite(n)) setLeverage(Math.min(Math.max(n, 1), maxLeverage))
                }}
              />
              <Button
                onClick={() => setLeverage((prev) => Math.min(prev + 1, maxLeverage))}
                variant="outline"
                size="icon"
              >
                <IconPlus className="size-4" />
              </Button>
            </div>
          </div>
          <div className="flex flex-1 flex-col gap-2 w-full items-center justify-center">
            <Slider
              min={1}
              max={maxLeverage}
              dir={isRTL ? 'rtl' : 'ltr'}
              value={[leverage]}
              onValueChange={(value) => setLeverage(value[0])}
            />
            <ToggleGroup
              size={'sm'}
              className={cn(
                'flex mt-1 items-center bg-white/10 justify-between w-full',
                isRTL && 'flex-row-reverse'
              )}
              type="single"
              value={leverage.toString()}
              onValueChange={(value) => value !== '' && setLeverage(parseInt(value, 10))}
            >
              {marks.map((value, index) => (
                <ToggleGroupItem
                  key={`leverage-tick-${value}-${index}`}
                  value={value.toString()}
                  className={cn(
                    'cursor-pointer text-xs font-semibold transition-colors duration-150 focus:outline-none',
                    leverage === value ? 'bg-primary text-white' : 'bg-transparent text-white/70',
                    isRTL
                      ? 'first:rounded-r-md last:rounded-l-md'
                      : 'first:rounded-l-md last:rounded-r-md'
                  )}
                >
                  {value}x
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        <Separator />
        {!address ? (
          <Button onClick={openConnectWalletModal} size={'sm'} className="flex items-center gap-2">
            <IconWallet className="size-4" />
            <span className="font-semibold">{'Connect Wallet'}</span>
          </Button>
        ) : !isAgentApproved || currentFeeApproval === 0 ? (
          <Button
            onClick={async () => openAgentModal()}
            className="w-full font-semibold cursor-pointer"
          >
            {' '}
            {'Enable Trading'}
          </Button>
        ) : (
          <Button
            onClick={handleLeverageChange}
            className="w-full"
            disabled={!isAgentApproved || currentFeeApproval === 0}
          >
            {'Confirm'}
          </Button>
        )}
        <DialogFooter className="text-xs text-white/70">
          <span className="text-center w-full">
            {'Note that setting a higher leverage increases the risk of liquidation.'}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default LeverageModal
