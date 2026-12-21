import * as hl from '@nktkas/hyperliquid'
import { isTestnet, WEBSOCKET_MAINNET_URL, WEBSOCKET_TESTNET_URL } from '@/utils/constants'

/**
 * A second WebSocket used only for full-precision (ungrouped) l2Book feeds.
 *
 * The SDK delivers l2Book frames to every listener of a coin, whatever
 * grouping each listener asked for (frames carry no grouping info). The order
 * book panel subscribes with price grouping on the main socket, so sharing
 * that socket would mix grouped and exact frames for both sides. Keeping exact
 * books on their own connection keeps chase pricing and slippage estimates on
 * real levels, and the order book panel on the grouping the user picked.
 */
let client: hl.SubscriptionClient | null = null

export function exactBookClient(): hl.SubscriptionClient {
  if (!client) {
    client = new hl.SubscriptionClient({
      transport: new hl.WebSocketTransport({
        url: isTestnet ? WEBSOCKET_TESTNET_URL : WEBSOCKET_MAINNET_URL
      })
    })
  }
  return client
}
