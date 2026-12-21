import {
  AGENT_PRIVATE_KEY,
  HYPERLIQUID_NETWORK,
  isTestnet,
  WEBSOCKET_MAINNET_URL,
  WEBSOCKET_TESTNET_URL
} from '@/utils/constants'
import { zeroAddress, type Hex, type PrivateKeyAccount, Address, type WalletClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { create } from 'zustand'
import { useSettingsStore } from './SettingsStore'
import { combine } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import * as hl from '@nktkas/hyperliquid'
import {
  removePendingWithdrawal,
  addPendingWithdrawal as addPendingWithdrawalToStorage,
  getPendingWithdrawals,
  type PendingWithdrawal
} from '@/utils/pendingWithdrawals'
import type { TreasuryTarget } from '@/utils/tradingAccount'
import {
  loadTreasuryAgent,
  selectAgentKey,
  setTreasuryAgentValidUntil,
  type TreasuryAgentRecord
} from '@/utils/treasury/agentKey'
import { savePersistedTreasury } from '@/utils/treasury/persist'
import { mergeAssetCtxs, mergePerpMetas, type MergedPerpMeta, type PerpDexInfo } from '@/utils/hip3'
import { agentNonce } from '@/utils/hyperliquid/sendL1Action'

export type AccountAbstractionMode = 'disabled' | 'unifiedAccount' | 'portfolioMargin'

interface HyperliquidState {
  // The account the app reads and trades for: the connected wallet, or the
  // treasury in treasury mode. Components read it through `useTradingAccount()`.
  tradingAddress: Hex
  // Set while trading for a multisig treasury; `null` in plain wallet mode.
  treasury: TreasuryTarget | null
  // Last connected wallet seen by initSdk. It owns the wallet agent slot.
  walletAddress: Hex
  // This browser's stored agent for `treasury`, if any (`null` in wallet mode).
  treasuryAgent: TreasuryAgentRecord | null
  sdkTransport: hl.HttpTransport
  sdkSocketTransport: hl.WebSocketTransport
  sdkUserSignerClient: hl.ExchangeClient | null
  sdkL1ActionClient: hl.ExchangeClient | null
  sdkInfoClient: hl.InfoClient | null
  sdkSubscriptionClient: hl.SubscriptionClient | null
  agentWallet: PrivateKeyAccount | null
  allMids: hl.AllMidsResponse
  clearingHouseState: hl.ClearinghouseStateResponse | null
  /** Merged perp universe: main dex first, then HIP-3 dexes (see utils/hip3). */
  perpsMeta: MergedPerpMeta | null
  perpDexes: PerpDexInfo[]
  /** Raw contexts per source, merged into `perpAssetContext` in universe order. */
  mainPerpCtxs: hl.AssetCtxsWsEvent['ctxs']
  dexPerpCtxs: Record<string, hl.AssetCtxsWsEvent['ctxs']>
  /** Mids for HIP-3 coins (main-dex mids come from the allMids feed). */
  hip3Mids: Record<string, string>
  /** Main-dex clearinghouse state and HIP-3 dex states, merged into `clearingHouseState`. */
  mainClearingHouseState: hl.ClearinghouseStateResponse | null
  dexClearingHouseStates: Record<string, hl.ClearinghouseStateResponse>
  perpAssetContext: hl.AssetCtxsWsEvent['ctxs']
  spotAssetContext: hl.SpotAssetCtxsWsEvent
  spotState: hl.SpotClearinghouseStateResponse
  openOrders: hl.FrontendOpenOrdersResponse
  activeAssetData: hl.ActiveAssetDataWsEvent | null
  ledgerUpdates: hl.UserNonFundingLedgerUpdatesWsEvent['nonFundingLedgerUpdates']
  pendingWithdrawals: PendingWithdrawal[]
  // Active TWAP orders, keyed by twapId. Populated from the WS `twapStates`
  // channel, which pushes the full current-state list every update.
  twapStates: hl.TwapStatesWsEvent['states']
  // `null` until the first successful fetch. `"default"` from the API maps to
  // `"disabled"` — both mean standard/manual account abstraction.
  accountAbstraction: AccountAbstractionMode | null
  // Bumped by the `outcomeMetaUpdates` WS channel whenever a HIP-4 outcome or
  // question is created/settled; `useOutcomeMeta` refetches the catalog on change.
  outcomeMetaVersion: number
  // Outcome ids settled since page load (newest first), for "market settled" toasts.
  recentOutcomeSettlements: number[]
  isWebSocketConnected: boolean
  lastWebSocketUpdate: number
  lastUpdates: {
    allMids: number
    userState: number
    candles: Record<string, number>
  }
  subsManager: {
    allMids?: hl.ISubscription
    // Three user-scoped subs opened together on wallet connect
    // (spotState + clearinghouseState + openOrders — replaces the removed
    // `webData2` subscription).
    userState?: hl.ISubscription[]
    candles?: hl.ISubscription
    activeAssetData: hl.ISubscription[]
    ledgerUpdates?: hl.ISubscription
    assetCtxs?: hl.ISubscription
    allDexsAssetCtxs?: hl.ISubscription
    dexMids?: hl.ISubscription
    spotAssetCtxs?: hl.ISubscription
    twapStates?: hl.ISubscription
    outcomeMetaUpdates?: hl.ISubscription
  }
}

interface HyperliquidActions {
  initSdk: (address: Address, walletClient?: WalletClient) => Promise<void>
  fetchPerpsMeta: () => Promise<void>
  fetchSpotClearinghouseState: (address: Hex) => Promise<void>
  fetchClearinghouseState: (address: Hex) => Promise<void>
  fetchUserAbstraction: (address: Hex) => Promise<void>
  subscribeToAllMids: () => void
  unsubscribeFromAllMids: () => Promise<void>
  subscribeAssetCtxs: () => Promise<void>
  unsubscribeAssetCtxs: () => Promise<void>
  subscribeSpotAssetCtxs: () => Promise<void>
  unsubscribeSpotAssetCtxs: () => Promise<void>
  subscribeUserState: (address: Hex) => void
  unsubscribeUserState: () => Promise<void>
  pushNewOpenOrders: (orders: hl.FrontendOpenOrdersResponse) => void
  pushNewPosition: (position: hl.ClearinghouseStateResponse['assetPositions'][number]) => void
  subscribeToCandle: (
    asset: string,
    interval: hl.CandleWsParameters['interval'],
    callback: (data: hl.CandleWsEvent) => void
  ) => void
  unsubscribeFromCandle: (
    asset: string,
    interval: hl.CandleWsParameters['interval']
  ) => Promise<void>
  subscribeToActiveAssetData: (userAddress: Hex, coinName: string) => void
  unsubscribeFromActiveAssetData: () => Promise<void>
  checkWebSocketStatus: () => void
  getTimeSinceLastUpdate: (channel?: 'allMids' | 'userState' | 'candles') => string
  setTradingAddress: (address: Hex) => void
  setTreasury: (treasury: TreasuryTarget | null) => void
  // Remember the expiry seen in extraAgents, so a later disappearance reads as
  // "removed", and the listed name when the stored record has none yet.
  cacheTreasuryAgentValidUntil: (validUntil: number, listedName?: string) => void
  // Rebuild agentWallet + sdkL1ActionClient for the current wallet/treasury.
  applyAgent: () => void
  subscribeLedgerUpdates: (address: Hex) => void
  unsubscribeLedgerUpdates: () => Promise<void>
  addPendingWithdrawal: (withdrawal: PendingWithdrawal) => void
  loadPendingWithdrawals: (address: string) => void
  getFreshAgentWallet: (address: Address) => PrivateKeyAccount
  subscribeTwapStates: (address: Hex) => Promise<void>
  unsubscribeTwapStates: () => Promise<void>
  /** Realtime mids for one HIP-3 dex (the selected market's), merged into allMids. */
  subscribeDexMids: (dex: string) => Promise<void>
  unsubscribeDexMids: () => Promise<void>
  subscribeOutcomeMetaUpdates: () => Promise<void>
  unsubscribeOutcomeMetaUpdates: () => Promise<void>
}

// Settings → "Transaction delay protection": an agent-signed action that reaches
// the exchange more than this late is rejected instead of executing at a stale moment.
const DELAY_PROTECTION_MS = 10_000
const delayProtectionExpiry = () =>
  (useSettingsStore.getState().transactionDelayProtection
    ? Date.now() + DELAY_PROTECTION_MS
    : undefined) as unknown as number

/** Mid (or mark) per HIP-3 coin from the per-dex context lists, in universe order. */
function hip3MidsFrom(
  universe: MergedPerpMeta['universe'],
  dexPerpCtxs: Record<string, hl.AssetCtxsWsEvent['ctxs']>
): Record<string, string> {
  const mids: Record<string, string> = {}
  const position: Record<string, number> = {}
  for (const u of universe) {
    const dex = u.dex ?? ''
    if (!dex) continue
    const i = position[dex] ?? 0
    position[dex] = i + 1
    const ctx = dexPerpCtxs[dex]?.[i]
    const px = ctx?.midPx ?? ctx?.markPx
    if (px) mids[u.name] = px
  }
  return mids
}

/**
 * The app reads one clearinghouse state: the main dex's margin summary with
 * positions from every dex (HIP-3 positions appended).
 */
function combineClearinghouse(
  main: hl.ClearinghouseStateResponse | null,
  dexStates: Record<string, hl.ClearinghouseStateResponse>
): hl.ClearinghouseStateResponse | null {
  const dexPositions = Object.values(dexStates).flatMap((s) => s.assetPositions)
  if (!main) return null
  if (dexPositions.length === 0) return main
  return { ...main, assetPositions: [...main.assetPositions, ...dexPositions] }
}

// `combine` types `get()` as state only; this lets one action call another.
const actionsOf = (get: () => HyperliquidState) => get() as HyperliquidState & HyperliquidActions

const store = combine<HyperliquidState, HyperliquidActions>(
  {
    tradingAddress: zeroAddress,
    treasury: null,
    walletAddress: zeroAddress,
    treasuryAgent: null,
    sdkTransport: new hl.HttpTransport({
      isTestnet: isTestnet
    }),
    sdkSocketTransport: new hl.WebSocketTransport({
      url: isTestnet ? WEBSOCKET_TESTNET_URL : WEBSOCKET_MAINNET_URL
    }),
    sdkUserSignerClient: null,
    sdkL1ActionClient: null,
    sdkInfoClient: null,
    sdkSubscriptionClient: null,
    agentWallet: null,
    allMids: {},
    clearingHouseState: null,
    perpsMeta: null,
    perpDexes: [],
    mainPerpCtxs: [],
    dexPerpCtxs: {},
    hip3Mids: {},
    mainClearingHouseState: null,
    dexClearingHouseStates: {},
    perpAssetContext: [],
    spotAssetContext: [],
    spotState: { balances: [] },
    openOrders: [],
    activeAssetData: null,
    ledgerUpdates: [],
    pendingWithdrawals: [],
    twapStates: [],
    accountAbstraction: null,
    outcomeMetaVersion: 0,
    recentOutcomeSettlements: [],
    isWebSocketConnected: false,
    lastWebSocketUpdate: Date.now(),
    lastUpdates: {
      allMids: Date.now(),
      userState: Date.now(),
      candles: {}
    },
    subsManager: {
      activeAssetData: []
    }
  },
  (set, get) => ({
    initSdk: async (address: Address, walletClient?: WalletClient) => {
      if (typeof window === 'undefined') return
      // Note: `HyperLiquidInitializer` intentionally calls this with `zeroAddress`
      // before the wallet is connected (to boot up public clients/subscriptions).
      // During wallet connect/disconnect transitions wagmi can briefly produce an
      // undefined address while `walletClient` updates, causing another
      // `initSdk(zeroAddress)` call that would otherwise overwrite `agentWallet`.

      // Always ensure non-user-specific clients exist.
      set((state) => ({
        sdkInfoClient: (state.sdkInfoClient ??
          new hl.InfoClient({
            transport: state.sdkTransport
          })) as hl.InfoClient,
        sdkSubscriptionClient: (state.sdkSubscriptionClient ??
          new hl.SubscriptionClient({
            transport: state.sdkSocketTransport
          })) as hl.SubscriptionClient,
        // Only set signer client when we actually have a walletClient.
        sdkUserSignerClient: walletClient
          ? (new hl.ExchangeClient({
              transport: state.sdkTransport,
              // @ts-expect-error wagmi WalletClient is compatible at runtime
              wallet: walletClient
            }) as hl.ExchangeClient)
          : state.sdkUserSignerClient
      }))

      // If we don't have a real user address yet, stop here (do NOT touch agentWallet).
      if (!address || address === zeroAddress) return

      set({ walletAddress: address })
      // `sdkInfoClient`/`sdkSubscriptionClient`/`sdkUserSignerClient` are handled above.
      actionsOf(get).applyAgent()
    },
    applyAgent: () => {
      const { walletAddress, treasury } = get()
      set({
        treasuryAgent: treasury
          ? loadTreasuryAgent(localStorage, treasury.network, treasury.address)
          : null
      })
      const privateKey = selectAgentKey({
        storage: localStorage,
        walletAddress,
        treasury,
        network: HYPERLIQUID_NETWORK,
        walletSlotKey: AGENT_PRIVATE_KEY + '_' + walletAddress
      })
      if (privateKey === undefined) return
      if (privateKey === null) {
        set({ agentWallet: null, sdkL1ActionClient: null })
        return
      }
      const agentWallet = privateKeyToAccount(privateKey)
      set((state) => ({
        agentWallet,
        sdkL1ActionClient: new hl.ExchangeClient({
          transport: state.sdkTransport,
          wallet: agentWallet,
          defaultExpiresAfter: delayProtectionExpiry,
          nonceManager: agentNonce
        })
      }))
    },
    cacheTreasuryAgentValidUntil: (validUntil: number, listedName?: string) => {
      const { treasury, treasuryAgent } = get()
      if (!treasury || !treasuryAgent) return
      if (treasuryAgent.validUntil === validUntil && (treasuryAgent.name || !listedName)) return
      const record = setTreasuryAgentValidUntil(
        localStorage,
        treasury.network,
        treasury.address,
        validUntil,
        listedName
      )
      set({ treasuryAgent: record })
    },
    fetchPerpsMeta: async () => {
      const { sdkInfoClient } = get()
      if (!sdkInfoClient) return
      try {
        // Main dex first so the app is usable immediately…
        const meta = await sdkInfoClient.meta()
        set((state) =>
          state.perpsMeta && state.perpsMeta.dexes.length > 1
            ? state
            : { perpsMeta: mergePerpMetas([null], [meta]), perpDexes: [] }
        )
      } catch (err) {
        console.error('[fetchPerpsMeta] failed', err)
        return
      }
      try {
        // …then every HIP-3 dex (one call for all metas).
        const [dexes, metas] = await Promise.all([
          sdkInfoClient.perpDexs(),
          sdkInfoClient.allPerpMetas()
        ])
        const merged = mergePerpMetas(dexes as Parameters<typeof mergePerpMetas>[0], metas)
        set((state) => {
          // HIP-3 contexts may have arrived before the dex metas; price them now.
          const hip3Mids = {
            ...state.hip3Mids,
            ...hip3MidsFrom(merged.universe, state.dexPerpCtxs)
          }
          return {
            perpsMeta: merged,
            perpDexes: merged.dexes.slice(1),
            hip3Mids,
            allMids: { ...state.allMids, ...hip3Mids },
            perpAssetContext: mergeAssetCtxs(
              merged.universe,
              state.mainPerpCtxs,
              state.dexPerpCtxs
            ) as hl.AssetCtxsWsEvent['ctxs']
          }
        })
      } catch (err) {
        console.error('[fetchPerpsMeta] HIP-3 dexes failed', err)
      }
    },
    // Cold-load fallbacks so the UI has real values before the WS subs arrive.
    // Only seed the store if the WS hasn't already populated it (empty spot
    // balances / null clearingHouseState); never clobber fresher WS data.
    fetchSpotClearinghouseState: async (address: Hex) => {
      const { sdkInfoClient } = get()
      if (!sdkInfoClient || address === zeroAddress) return
      try {
        const spot = await sdkInfoClient.spotClearinghouseState({ user: address })
        set((state) => (state.spotState.balances.length === 0 ? { spotState: spot } : state))
      } catch (err) {
        console.error('[fetchSpotClearinghouseState] failed', err)
      }
    },
    fetchClearinghouseState: async (address: Hex) => {
      const { sdkInfoClient } = get()
      if (!sdkInfoClient || address === zeroAddress) return
      try {
        const chs = await sdkInfoClient.clearinghouseState({ user: address })
        set((state) =>
          state.clearingHouseState === null
            ? {
                mainClearingHouseState: chs,
                clearingHouseState: combineClearinghouse(chs, state.dexClearingHouseStates)
              }
            : state
        )
      } catch (err) {
        console.error('[fetchClearinghouseState] failed', err)
      }
    },
    fetchUserAbstraction: async (address: Hex) => {
      const { sdkInfoClient } = get()
      if (!sdkInfoClient || address === zeroAddress) return
      try {
        const raw = await sdkInfoClient.userAbstraction({ user: address })
        // API returns "default" for standard-mode accounts that never set the
        // field; normalize to "disabled" so the rest of the app has one flag.
        const mode: AccountAbstractionMode = raw === 'default' ? 'disabled' : raw
        set({ accountAbstraction: mode })
      } catch (err) {
        console.error('[fetchUserAbstraction] failed', err)
      }
    },
    subscribeAssetCtxs: async () => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      const sub = await sdkSubscriptionClient.assetCtxs((data) => {
        set((state) => ({
          mainPerpCtxs: data.ctxs,
          perpAssetContext: (state.perpsMeta
            ? mergeAssetCtxs(state.perpsMeta.universe, data.ctxs, state.dexPerpCtxs)
            : data.ctxs) as hl.AssetCtxsWsEvent['ctxs'],
          lastWebSocketUpdate: Date.now(),
          isWebSocketConnected: true
        }))
      })
      // HIP-3 dexes: one feed for all of them (slower cadence than the main
      // dex's), also the source of HIP-3 mids for lists and pricing.
      const dexSub = await sdkSubscriptionClient
        .allDexsAssetCtxs((data) => {
          const dexPerpCtxs: Record<string, hl.AssetCtxsWsEvent['ctxs']> = {}
          for (const [dex, ctxs] of data.ctxs) {
            if (dex) dexPerpCtxs[dex] = ctxs as hl.AssetCtxsWsEvent['ctxs']
          }
          set((state) => {
            const universe = state.perpsMeta?.universe
            if (!universe) return { dexPerpCtxs }
            const hip3Mids = { ...state.hip3Mids, ...hip3MidsFrom(universe, dexPerpCtxs) }
            return {
              dexPerpCtxs,
              hip3Mids,
              allMids: { ...state.allMids, ...hip3Mids },
              perpAssetContext: mergeAssetCtxs(
                universe,
                state.mainPerpCtxs,
                dexPerpCtxs
              ) as hl.AssetCtxsWsEvent['ctxs']
            }
          })
        })
        .catch((err) => {
          console.error('[subscribeAssetCtxs] HIP-3 feed failed', err)
          return undefined
        })
      set((state) => ({
        subsManager: { ...state.subsManager, assetCtxs: sub, allDexsAssetCtxs: dexSub }
      }))
    },
    unsubscribeAssetCtxs: async () => {
      const { subsManager } = get()
      if (!subsManager.assetCtxs) return
      await subsManager.assetCtxs.unsubscribe()
      await subsManager.allDexsAssetCtxs?.unsubscribe()
      set((state) => ({
        subsManager: { ...state.subsManager, assetCtxs: undefined, allDexsAssetCtxs: undefined }
      }))
    },
    subscribeSpotAssetCtxs: async () => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      const sub = await sdkSubscriptionClient.spotAssetCtxs((data) => {
        set({
          spotAssetContext: data.filter(
            (ctx) => Number(ctx.dayNtlVlm) > 0 || Number(ctx.prevDayPx) > 0
          ),
          lastWebSocketUpdate: Date.now(),
          isWebSocketConnected: true
        })
      })
      set((state) => ({
        subsManager: { ...state.subsManager, spotAssetCtxs: sub }
      }))
    },
    unsubscribeSpotAssetCtxs: async () => {
      const { subsManager } = get()
      if (!subsManager.spotAssetCtxs) return
      await subsManager.spotAssetCtxs.unsubscribe()
      set((state) => ({
        subsManager: { ...state.subsManager, spotAssetCtxs: undefined }
      }))
    },
    subscribeToAllMids: async () => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      const allMidsSub = await sdkSubscriptionClient.allMids((data) => {
        set({
          // The main feed only carries main-dex (and spot/outcome) mids; keep HIP-3 ones.
          allMids: { ...get().hip3Mids, ...data.mids },
          lastUpdates: {
            ...get().lastUpdates,
            allMids: Date.now()
          }
        })
      })
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          allMids: allMidsSub
        }
      }))
    },
    subscribeDexMids: async (dex: string) => {
      const { sdkSubscriptionClient } = get()
      await actionsOf(get).unsubscribeDexMids()
      if (!sdkSubscriptionClient || !dex) return
      try {
        const sub = await sdkSubscriptionClient.allMids({ dex }, (data) => {
          set((state) => {
            const hip3Mids = { ...state.hip3Mids, ...data.mids }
            return { hip3Mids, allMids: { ...state.allMids, ...data.mids } }
          })
        })
        set((state) => ({ subsManager: { ...state.subsManager, dexMids: sub } }))
      } catch (err) {
        console.error('[subscribeDexMids] failed', err)
      }
    },
    unsubscribeDexMids: async () => {
      const { subsManager } = get()
      if (!subsManager.dexMids) return
      const sub = subsManager.dexMids
      set((state) => ({ subsManager: { ...state.subsManager, dexMids: undefined } }))
      await sub.unsubscribe().catch(() => {})
    },
    unsubscribeFromAllMids: async () => {
      const { subsManager } = get()
      if (!subsManager.allMids) return
      await subsManager.allMids.unsubscribe()
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          allMids: undefined
        }
      }))
    },
    subscribeUserState: async (address: Hex) => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      // Hyperliquid removed the `webData2` WS subscription; the SDK marks it
      // deprecated. Open the three documented replacements in parallel — each
      // maps 1:1 to the store field the old callback used to write.
      try {
        const [spotSub, clearingSub, ordersSub] = await Promise.all([
          sdkSubscriptionClient.spotState({ user: address }, (data) => {
            set({
              spotState: data.spotState,
              lastWebSocketUpdate: Date.now(),
              isWebSocketConnected: true,
              lastUpdates: { ...get().lastUpdates, userState: Date.now() }
            })
          }),
          // Every dex in one feed: '' is the main dex (margin summary and
          // positions), the rest are HIP-3 dexes whose positions are merged in.
          sdkSubscriptionClient.allDexsClearinghouseState({ user: address }, (data) => {
            let main: hl.ClearinghouseStateResponse | null = null
            const dexClearingHouseStates: Record<string, hl.ClearinghouseStateResponse> = {}
            for (const [dex, state] of data.clearinghouseStates) {
              if (dex === '') main = state as hl.ClearinghouseStateResponse
              else dexClearingHouseStates[dex] = state as hl.ClearinghouseStateResponse
            }
            set((state) => {
              const mainState = main ?? state.mainClearingHouseState
              return {
                mainClearingHouseState: mainState,
                dexClearingHouseStates,
                clearingHouseState: combineClearinghouse(mainState, dexClearingHouseStates),
                lastWebSocketUpdate: Date.now(),
                isWebSocketConnected: true,
                lastUpdates: { ...get().lastUpdates, userState: Date.now() }
              }
            })
          }),
          // ALL_DEXS: open orders on the main dex and every HIP-3 dex.
          sdkSubscriptionClient.openOrders({ user: address, dex: 'ALL_DEXS' }, (data) => {
            set({
              openOrders: data.orders,
              lastWebSocketUpdate: Date.now(),
              isWebSocketConnected: true,
              lastUpdates: { ...get().lastUpdates, userState: Date.now() }
            })
          })
        ])
        set((state) => ({
          subsManager: {
            ...state.subsManager,
            userState: [spotSub, clearingSub, ordersSub]
          }
        }))
      } catch (err) {
        console.error('[subscribeUserState] failed', err)
      }
    },
    pushNewOpenOrders: (orders) => {
      set((state) => ({
        openOrders: [...state.openOrders, ...orders]
      }))
    },
    pushNewPosition: (position) => {
      set((state) => {
        if (!state.clearingHouseState) {
          return state // Don't update if clearingHouseState is null
        }
        // Only a brand-new position can be guessed from a fill; adding to,
        // reducing or flipping one waits for the next clearinghouse frame.
        const coin = position.position.coin
        if (state.clearingHouseState.assetPositions.some((p) => p.position.coin === coin)) {
          return state
        }
        return {
          clearingHouseState: {
            ...state.clearingHouseState,
            assetPositions: [...state.clearingHouseState.assetPositions, position]
          }
        }
      })
    },
    unsubscribeUserState: async () => {
      const { subsManager } = get()
      if (!subsManager.userState) return
      await Promise.all(subsManager.userState.map((sub) => sub.unsubscribe()))
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          userState: undefined
        }
      }))
    },
    subscribeToCandle: async (asset: string, interval, callback) => {
      const { sdkSubscriptionClient, subsManager } = get()
      if (!sdkSubscriptionClient) return

      const subscriptionKey = `${asset}-${interval}`

      // Unsubscribe from existing subscription if it exists
      if (subsManager.candles) {
        await subsManager.candles.unsubscribe()
      }

      const candleSub = await sdkSubscriptionClient.candle(
        {
          coin: asset,
          interval: interval
        },
        (data) => {
          callback(data)
          set((state) => ({
            lastUpdates: {
              ...state.lastUpdates,
              candles: {
                ...state.lastUpdates.candles,
                [subscriptionKey]: Date.now()
              }
            }
          }))
        }
      )

      set((state) => ({
        subsManager: {
          ...state.subsManager,
          candles: candleSub
        }
      }))
    },
    unsubscribeFromCandle: async (asset: string, interval) => {
      const { subsManager } = get()
      if (!subsManager.candles) return

      const subscriptionKey = `${asset}-${interval}`

      await subsManager.candles.unsubscribe()

      set((state) => {
        const remainingCandles = { ...state.lastUpdates.candles }
        delete remainingCandles[subscriptionKey]
        return {
          lastUpdates: {
            ...state.lastUpdates,
            candles: remainingCandles
          },
          subsManager: {
            ...state.subsManager,
            candles: undefined
          }
        }
      })
    },
    subscribeToActiveAssetData: async (userAddress: Hex, coinName: string) => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      if (userAddress === zeroAddress) return
      const activeAssetDataSub = await sdkSubscriptionClient.activeAssetData(
        {
          user: userAddress,
          coin: coinName
        },
        (data) => {
          set({ activeAssetData: data })
        }
      )
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          activeAssetData: [...state.subsManager.activeAssetData, activeAssetDataSub]
        }
      }))
    },
    unsubscribeFromActiveAssetData: async () => {
      const { subsManager } = get()
      if (!subsManager.activeAssetData) return
      subsManager.activeAssetData.forEach((sub) => {
        sub.unsubscribe()
      })
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          activeAssetData: []
        }
      }))
    },
    checkWebSocketStatus: () => {
      const currentTime = Date.now()
      const { lastUpdates } = get()
      const timeSinceLastUpdate = Math.min(
        currentTime - lastUpdates.allMids,
        currentTime - lastUpdates.userState,
        ...Object.values(lastUpdates.candles).map((time) => currentTime - time)
      )

      // If no updates received in 10 seconds, consider connection lost
      set({ isWebSocketConnected: timeSinceLastUpdate < 10000 })
    },
    getTimeSinceLastUpdate: (channel?: 'allMids' | 'userState' | 'candles') => {
      const currentTime = Date.now()
      const { lastUpdates } = get()

      if (channel === 'candles') {
        // Return the most recent candle update
        const candleTimes = Object.values(lastUpdates.candles)
        if (candleTimes.length === 0) return 'No candle data'
        const mostRecentCandle = Math.max(...candleTimes)
        const timeSinceLastUpdate = currentTime - mostRecentCandle
        return formatTimeSinceUpdate(timeSinceLastUpdate)
      }

      const timeSinceLastUpdate = channel
        ? currentTime - lastUpdates[channel]
        : Math.min(
            currentTime - lastUpdates.allMids,
            currentTime - lastUpdates.userState,
            ...Object.values(lastUpdates.candles).map((time) => currentTime - time)
          )

      return formatTimeSinceUpdate(timeSinceLastUpdate)
    },
    setTradingAddress: (address: Hex) => {
      set({ tradingAddress: address })
    },
    setTreasury: (treasury: TreasuryTarget | null) => {
      const current = get().treasury
      const same =
        current?.network === treasury?.network &&
        current?.address.toLowerCase() === treasury?.address.toLowerCase()
      if (same) return
      // Remember treasury mode across reloads (public identifiers only).
      savePersistedTreasury(localStorage, treasury)
      // Switching accounts: drop the previous account's user data so nothing
      // from it shows under the new one. The initializer re-subscribes and the
      // HTTP fallbacks re-seed, since they only fill empty state.
      set({
        treasury,
        clearingHouseState: null,
        mainClearingHouseState: null,
        dexClearingHouseStates: {},
        spotState: { balances: [] },
        openOrders: [],
        activeAssetData: null,
        ledgerUpdates: [],
        twapStates: [],
        accountAbstraction: null
      })
      // Sign with the treasury's agent (or the wallet's again on exit).
      actionsOf(get).applyAgent()
    },
    subscribeLedgerUpdates: async (address: Hex) => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      if (address === zeroAddress) return
      const ledgerUpdatesSub = await sdkSubscriptionClient.userNonFundingLedgerUpdates(
        { user: address },
        (data) => {
          const activeAddress = get().tradingAddress
          if (data.user.toLowerCase() !== activeAddress.toLowerCase()) {
            ledgerUpdatesSub.unsubscribe()
            return
          }
          if (data.isSnapshot) {
            // Initial historical data
            set({ ledgerUpdates: data.nonFundingLedgerUpdates })
            // Clear any pending withdrawals that are now in the ledger
            data.nonFundingLedgerUpdates.forEach((update) => {
              if (update.delta.type === 'withdraw') {
                removePendingWithdrawal(data.user, update.time)
              }
            })
            // Reload pending withdrawals from localStorage to sync store state
            set({ pendingWithdrawals: getPendingWithdrawals(data.user) })
          } else {
            // Real-time update - prepend new items
            set((state) => ({
              ledgerUpdates: [...data.nonFundingLedgerUpdates, ...state.ledgerUpdates]
            }))
            // Clear pending withdrawal now that it's completed
            data.nonFundingLedgerUpdates.forEach((update) => {
              if (update.delta.type === 'withdraw') {
                removePendingWithdrawal(data.user, update.time)
              }
            })
            // Reload pending withdrawals from localStorage to sync store state
            set({ pendingWithdrawals: getPendingWithdrawals(data.user) })
          }
        }
      )
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          ledgerUpdates: ledgerUpdatesSub
        }
      }))
    },
    unsubscribeLedgerUpdates: async () => {
      const { subsManager } = get()
      if (!subsManager.ledgerUpdates) return
      await subsManager.ledgerUpdates.unsubscribe()
      set((state) => ({
        subsManager: {
          ...state.subsManager,
          ledgerUpdates: undefined
        },
        ledgerUpdates: []
      }))
    },
    addPendingWithdrawal: (withdrawal: PendingWithdrawal) => {
      // Save to localStorage for persistence
      addPendingWithdrawalToStorage(withdrawal)
      // Update store for reactivity
      set((state) => ({
        pendingWithdrawals: [...state.pendingWithdrawals, withdrawal]
      }))
    },
    loadPendingWithdrawals: (address: string) => {
      // Load from localStorage into store
      const pending = getPendingWithdrawals(address)
      set({ pendingWithdrawals: pending })
    },
    subscribeTwapStates: async (address: Hex) => {
      const { sdkSubscriptionClient } = get()
      if (!sdkSubscriptionClient) return
      if (address === zeroAddress) return
      try {
        const sub = await sdkSubscriptionClient.twapStates({ user: address }, (data) => {
          // Full snapshot on every push — no diffing needed.
          set({
            twapStates: data.states,
            lastWebSocketUpdate: Date.now(),
            isWebSocketConnected: true
          })
        })
        set((state) => ({
          subsManager: { ...state.subsManager, twapStates: sub }
        }))
      } catch (err) {
        console.error('[subscribeTwapStates] failed', err)
      }
    },
    unsubscribeTwapStates: async () => {
      const { subsManager } = get()
      if (!subsManager.twapStates) return
      await subsManager.twapStates.unsubscribe()
      set((state) => ({
        subsManager: { ...state.subsManager, twapStates: undefined },
        twapStates: []
      }))
    },
    subscribeOutcomeMetaUpdates: async () => {
      const { sdkSubscriptionClient, subsManager } = get()
      if (!sdkSubscriptionClient || subsManager.outcomeMetaUpdates) return
      try {
        const sub = await sdkSubscriptionClient.outcomeMetaUpdates((data) => {
          // Frames without `updates` arrive where outcomes are unavailable (seen on mainnet).
          const settled = (data.updates ?? []).flatMap((u) =>
            'outcomeSettled' in u ? [u.outcomeSettled.outcome] : []
          )
          set((state) => ({
            outcomeMetaVersion: state.outcomeMetaVersion + 1,
            recentOutcomeSettlements:
              settled.length > 0
                ? [...settled, ...state.recentOutcomeSettlements].slice(0, 50)
                : state.recentOutcomeSettlements,
            lastWebSocketUpdate: Date.now(),
            isWebSocketConnected: true
          }))
        })
        set((state) => ({
          subsManager: { ...state.subsManager, outcomeMetaUpdates: sub }
        }))
      } catch (err) {
        console.error('[subscribeOutcomeMetaUpdates] failed', err)
      }
    },
    unsubscribeOutcomeMetaUpdates: async () => {
      const { subsManager } = get()
      if (!subsManager.outcomeMetaUpdates) return
      await subsManager.outcomeMetaUpdates.unsubscribe()
      set((state) => ({
        subsManager: { ...state.subsManager, outcomeMetaUpdates: undefined }
      }))
    },
    getFreshAgentWallet: (address: Address) => {
      // Generate a new private key
      const newPrivateKey = generatePrivateKey()
      // Save to localStorage (overwriting any existing one)
      const storageKey = AGENT_PRIVATE_KEY + '_' + address
      localStorage.setItem(storageKey, newPrivateKey)
      // Create the new agent wallet
      const newAgentWallet = privateKeyToAccount(newPrivateKey)
      // Re-select the signing agent: the fresh wallet key in wallet mode; the
      // treasury's key stays in charge while trading for a treasury.
      set({ walletAddress: address })
      actionsOf(get).applyAgent()
      return newAgentWallet
    }
  })
)

// Helper function to format time since update
const formatTimeSinceUpdate = (timeSinceLastUpdate: number): string => {
  if (timeSinceLastUpdate < 1000) {
    return timeSinceLastUpdate + 'ms ago'
  } else if (timeSinceLastUpdate < 60000) {
    return `${Math.floor(timeSinceLastUpdate / 1000)}s ago`
  } else {
    return `${Math.floor(timeSinceLastUpdate / 60000)}m ago`
  }
}

export const useHyperliquidStore = create(store)

// True for users whose spot balance is the source of truth for trading equity
// (unified account or portfolio margin). Returns false while the mode hasn't
// been fetched yet, which keeps the standard-mode code path as the safe default.
export const useIsUnified = () =>
  useHyperliquidStore(
    (state) =>
      state.accountAbstraction === 'unifiedAccount' ||
      state.accountAbstraction === 'portfolioMargin'
  )

export const useAccountAbstraction = () => useHyperliquidStore((state) => state.accountAbstraction)

export const useInitHyperliquid = () => {
  return useHyperliquidStore(
    useShallow((state) => ({
      sdkSubscriptionClient: state.sdkSubscriptionClient,
      sdkInfoClient: state.sdkInfoClient,
      initSdk: state.initSdk,
      fetchPerpsMeta: state.fetchPerpsMeta,
      fetchSpotClearinghouseState: state.fetchSpotClearinghouseState,
      fetchClearinghouseState: state.fetchClearinghouseState,
      fetchUserAbstraction: state.fetchUserAbstraction,
      subscribeToAllMids: state.subscribeToAllMids,
      unsubscribeFromAllMids: state.unsubscribeFromAllMids,
      subscribeAssetCtxs: state.subscribeAssetCtxs,
      unsubscribeAssetCtxs: state.unsubscribeAssetCtxs,
      subscribeSpotAssetCtxs: state.subscribeSpotAssetCtxs,
      unsubscribeSpotAssetCtxs: state.unsubscribeSpotAssetCtxs,
      subscribeUserState: state.subscribeUserState,
      unsubscribeUserState: state.unsubscribeUserState,
      subscribeToCandle: state.subscribeToCandle,
      unsubscribeFromCandle: state.unsubscribeFromCandle,
      checkWebSocketStatus: state.checkWebSocketStatus,
      getTimeSinceLastUpdate: state.getTimeSinceLastUpdate,
      setTradingAddress: state.setTradingAddress,
      subscribeLedgerUpdates: state.subscribeLedgerUpdates,
      unsubscribeLedgerUpdates: state.unsubscribeLedgerUpdates,
      loadPendingWithdrawals: state.loadPendingWithdrawals,
      subscribeTwapStates: state.subscribeTwapStates,
      unsubscribeTwapStates: state.unsubscribeTwapStates,
      subscribeOutcomeMetaUpdates: state.subscribeOutcomeMetaUpdates,
      unsubscribeOutcomeMetaUpdates: state.unsubscribeOutcomeMetaUpdates
    }))
  )
}
