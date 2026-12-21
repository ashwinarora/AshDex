import { ApiRequestError, type ExchangeClient } from '@nktkas/hyperliquid'
import { signL1Action } from '@nktkas/hyperliquid/signing'

// Nonces must be unique per signer. The agent ExchangeClient is created with
// `nonceManager: agentNonce` too, so SDK calls and the actions sent here draw
// from one counter and can't collide within the same millisecond.
let lastNonce = 0
export const agentNonce = () => {
  lastNonce = Math.max(Date.now(), lastNonce + 1)
  return lastNonce
}

/**
 * Sign and send an L1 action the SDK has no method for yet (e.g. `trailingStop`
 * on SDK 0.33.3). Uses the client's agent wallet, vault address and expiry so
 * it behaves exactly like the SDK's own methods, and throws `ApiRequestError`
 * on any error response, like they do.
 */
export async function sendL1Action<T = unknown>(
  client: ExchangeClient,
  action: Record<string, unknown>
): Promise<T> {
  const config = client.config_ as {
    transport: {
      isTestnet: boolean
      request: (endpoint: 'exchange', payload: unknown) => Promise<unknown>
    }
    wallet?: Parameters<typeof signL1Action>[0]['wallet']
    defaultVaultAddress?: `0x${string}`
    defaultExpiresAfter?: number | (() => number | Promise<number>)
  }
  if (!config.wallet) throw new Error('This action needs a single-wallet (agent) client')

  const nonce = agentNonce()
  const vaultAddress = config.defaultVaultAddress
  const expiresAfter =
    typeof config.defaultExpiresAfter === 'function'
      ? await config.defaultExpiresAfter()
      : config.defaultExpiresAfter
  const signature = await signL1Action({
    wallet: config.wallet,
    action,
    nonce,
    isTestnet: config.transport.isTestnet,
    vaultAddress,
    expiresAfter
  })
  const response = (await config.transport.request('exchange', {
    action,
    signature,
    nonce,
    ...(vaultAddress ? { vaultAddress } : {}),
    ...(expiresAfter ? { expiresAfter } : {})
  })) as { status?: string; response?: unknown }

  if (response?.status === 'err') {
    throw new ApiRequestError(response as never, String(response.response))
  }
  const status = (response?.response as { data?: { status?: unknown } } | undefined)?.data?.status
  if (status && typeof status === 'object' && 'error' in status) {
    throw new ApiRequestError(response as never, String((status as { error: unknown }).error))
  }
  return response as T
}
