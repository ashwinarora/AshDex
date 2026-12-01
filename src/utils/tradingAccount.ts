import type { Hex } from 'viem'

export type HyperliquidNetwork = 'mainnet' | 'testnet'

/** A multisig treasury that this browser trades for through its own agent key. */
export type TreasuryTarget = {
  address: Hex
  network: HyperliquidNetwork
}

/**
 * The account whose balances, positions, orders and fills the app shows and
 * trades for. In wallet mode it is the connected wallet. In treasury mode it is
 * the treasury, whose own API wallet key signs its orders; user-signed actions
 * become proposals in hl-tools.
 */
export type TradingAccount = {
  address: Hex | undefined
  mode: 'wallet' | 'treasury'
  treasury?: TreasuryTarget
}

/**
 * Treasury mode applies to a treasury on this build's network, with or without
 * a connected wallet: connecting, switching or disconnecting a wallet doesn't
 * change it. Otherwise the app is in wallet mode, with no account while no
 * wallet is connected.
 */
export const resolveTradingAccount = ({
  wallet,
  treasury,
  network
}: {
  wallet: Hex | undefined
  treasury: TreasuryTarget | null
  network: HyperliquidNetwork
}): TradingAccount => {
  if (treasury && treasury.network === network) {
    return { address: treasury.address, mode: 'treasury', treasury }
  }
  return { address: wallet, mode: 'wallet' }
}
