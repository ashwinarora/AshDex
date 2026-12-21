'use client'
import { useState } from 'react'
import { IconArrowsExchange, IconInfoCircle } from '@tabler/icons-react'
import { useHyperliquidStore, useIsUnified } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { useHasTradingAccount } from '@/hooks/useTradingAccount'
import { isIsolatedOnly, splitPerpCoin } from '@/utils/hip3'
import DeployerDisclaimerModal from '@/components/Outcomes/DeployerDisclaimerModal'
import DexTransferModal from './DexTransferModal'

/**
 * Shown above the order form on HIP-3 markets: who deployed it, the
 * collateral available on that dex, and a Transfer button (some dexes keep
 * their own balance). Also gates the market behind the deployer disclaimer.
 */
const Hip3MarketBar = ({ coin }: { coin: string }) => {
  const { perpsMeta, activeAssetData } = useHyperliquidStore(
    useShallow((s) => ({ perpsMeta: s.perpsMeta, activeAssetData: s.activeAssetData }))
  )
  const isConnected = useHasTradingAccount()
  // Unified accounts pool collateral across dexes, so moving it in does nothing;
  // manual accounts keep a separate balance per dex.
  const isUnified = useIsUnified()
  const [transferOpen, setTransferOpen] = useState(false)
  const { dex } = splitPerpCoin(coin)
  const entry = perpsMeta?.universe.find((u) => u.name === coin)
  const dexInfo = perpsMeta?.dexes.find((d) => d.name === dex)
  const available =
    activeAssetData?.coin === coin
      ? Math.max(
          Number(activeAssetData.availableToTrade[0]),
          Number(activeAssetData.availableToTrade[1])
        )
      : null
  const feeScale = Number(entry?.deployerFeeScale ?? 1)

  return (
    <div className="w-full px-2 pt-2 flex flex-col gap-1 text-[11px]" data-testid="hip3-market-bar">
      <DeployerDisclaimerModal venue={dex} kind="perp" />
      <div className="flex items-center justify-between gap-2 rounded-md bg-white/5 px-2 py-1">
        <span className="text-white/70 flex items-center gap-1">
          <IconInfoCircle className="size-3" />
          {`Deployed by ${dexInfo?.fullName ?? dex}`}
          {isIsolatedOnly(entry) && <span className="text-yellow-500">{'· isolated only'}</span>}
          {feeScale !== 1 && <span>{`· fees ×${feeScale}`}</span>}
        </span>
        {isConnected && !isUnified && (
          <button
            type="button"
            className="text-primary flex items-center gap-1 hover:underline"
            onClick={() => setTransferOpen(true)}
            data-testid="hip3-transfer"
          >
            <IconArrowsExchange className="size-3" />
            {'Transfer'}
          </button>
        )}
      </div>
      {isConnected && available !== null && available <= 0 && (
        <p className="text-yellow-500" data-testid="hip3-unfunded">
          {isUnified
            ? `Nothing is available to trade on ${dex}. Its deployer may limit who can trade here.`
            : `Nothing available to trade on ${dex}. This dex keeps its own collateral: use Transfer to move some in.`}
        </p>
      )}
      <DexTransferModal
        isOpen={transferOpen}
        onClose={() => setTransferOpen(false)}
        dex={dex}
        collateralToken={dexInfo?.collateralToken ?? 0}
      />
    </div>
  )
}

export default Hip3MarketBar
