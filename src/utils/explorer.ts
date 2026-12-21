import { isTestnet } from '@/utils/constants'

/** Hyperliquid explorer page for a transaction hash. */
export const explorerTxUrl = (hash: string) =>
  `${isTestnet ? 'https://app.hyperliquid-testnet.xyz' : 'https://app.hyperliquid.xyz'}/explorer/tx/${hash}`

/** A real transaction hash, not the 0x000… placeholder some rows carry. */
export const hasTxHash = (hash: string | undefined): hash is string =>
  !!hash && /^0x[0-9a-f]{64}$/i.test(hash) && !/^0x0+$/.test(hash)
