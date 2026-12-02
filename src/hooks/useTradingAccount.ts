'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { useConnection } from 'wagmi'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { HYPERLIQUID_NETWORK } from '@/utils/constants'
import { resolveTradingAccount, type TradingAccount } from '@/utils/tradingAccount'

/**
 * The account to read and trade for. Use it for every address-keyed read
 * (balances, positions, orders, fills, fees, agents). User-signed actions
 * (send, withdraw, deposit, approvals) still use the connected wallet from
 * wagmi's `useConnection()`.
 */
export const useTradingAccount = (): TradingAccount => {
  const { address: wallet } = useConnection()
  const treasury = useHyperliquidStore((state) => state.treasury)
  return useMemo(
    () => resolveTradingAccount({ wallet, treasury, network: HYPERLIQUID_NETWORK }),
    [wallet, treasury]
  )
}

const noSubscribe = () => () => {}

/**
 * Whether there is an account to show and trade for: a connected wallet, or a
 * treasury (which needs no wallet, its key signs). Gate account data and
 * trading on this, not on wagmi's `isConnected` alone.
 *
 * Always `false` while hydrating, as on the server. wagmi (no `ssr`) starts
 * reconnecting during its first render and React hydrates in slices, so a
 * wallet can turn connected part-way through hydration; before it does,
 * wagmi already reports the stored address. Either would differ from the
 * server render (a hydration mismatch).
 */
export const useHasTradingAccount = (): boolean => {
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )
  const { isConnected } = useConnection()
  const { mode } = useTradingAccount()
  return hydrated && (isConnected || mode === 'treasury')
}
