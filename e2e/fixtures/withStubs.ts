/**
 * Playwright fixture that makes specs hermetic against Hyperliquid.
 *
 * Import from this file instead of '@playwright/test':
 *   import { test, expect } from '../fixtures/withStubs'
 *
 * Every test that uses `page` from this fixture gets:
 *   1. REST /info intercepted -> replayed from rest.*.json (or overridden per-test)
 *   2. REST /exchange intercepted -> default ok response, override per-test via
 *      `exchangeStub`
 *   3. WebSocket /ws intercepted -> replayed from ws.snapshots.json
 *   4. window.ethereum shimmed so wagmi thinks an injected wallet exists;
 *      signing methods return a deterministic 65-byte hex — the server is
 *      stubbed so no signature is actually verified
 *
 * Opt-in helpers for order-lifecycle specs:
 *   - `installAgentApproval(page)` seeds a known agent private key in
 *     localStorage and swaps in stub responses for `extraAgents` /
 *     `maxBuilderFee` so `useAgentApproval()` returns true.
 */
import { expect, test as base, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Playwright loads spec/fixture files as CJS so we can't use import.meta.url.
// It always runs with cwd = project root (where playwright.config.ts lives),
// so a cwd-relative path is reliable.
const FIXTURES_DIR = join(process.cwd(), 'e2e', 'fixtures')

const loadJson = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(FIXTURES_DIR, name), 'utf-8')) as T

// Map POST body `type` -> fixture file. If the app calls /info with a `type`
// not listed here, the route replies 500 so the missing capture is loud.
const REST_TYPE_TO_FIXTURE: Record<string, string> = {
  meta: 'rest.meta.json',
  spotMeta: 'rest.spotMeta.json',
  metaAndAssetCtxs: 'rest.metaAndAssetCtxs.json',
  spotMetaAndAssetCtxs: 'rest.spotMetaAndAssetCtxs.json',
  clearinghouseState: 'rest.clearinghouseState.json',
  spotClearinghouseState: 'rest.spotClearinghouseState.json',
  userAbstraction: 'rest.userAbstraction.json',
  l2Book: 'rest.l2Book.BTC.json',
  // HIP-3: one builder-deployed dex ("xyz") with two markets (hand-written, minimal).
  perpDexs: 'rest.perpDexs.json',
  // Chart: funding view and fill markers (hand-written, minimal).
  fundingHistory: 'rest.fundingHistory.json',
  userFills: 'rest.userFills.json',
  perpsAtOpenInterestCap: 'rest.perpsAtOpenInterestCap.json',
  allPerpMetas: 'rest.allPerpMetas.json',
  // HIP-4 outcome markets (captured by capture-outcomes.ts)
  outcomeMeta: 'rest.outcomeMeta.json',
  outcomeTemplates: 'rest.outcomeTemplates.json',
  settledOutcome: 'rest.settledOutcome.json'
}

// Coin-keyed overrides: an outcome side (`#enc`) gets the outcome book/candles
// instead of the BTC ones. Anything else keeps the default table above.
const restFixtureFor = (
  type: string | undefined,
  body: { coin?: string; req?: { coin?: string } } | null
): string | undefined => {
  if (!type) return undefined
  const coin = body?.coin ?? body?.req?.coin
  if (type === 'l2Book' && coin?.startsWith('#')) return 'rest.l2Book.outcome.json'
  if (type === 'candleSnapshot') {
    if (coin?.startsWith('#')) return 'rest.candleSnapshot.outcome.json'
    // Synthetic hourly BTC bars around the stub's 79,487 mid (chart specs).
    return coin === 'BTC' ? 'rest.candleSnapshot.BTC.json' : undefined
  }
  return REST_TYPE_TO_FIXTURE[type]
}

type WsSnapshots = {
  allMids: { channel: 'allMids'; data: { mids: Record<string, string> } }
  'l2Book.BTC': { channel: 'l2Book'; data: { coin: string; time: number; levels: unknown[][] } }
}
const wsSnapshots = loadJson<WsSnapshots>('ws.snapshots.json')

// Match both mainnet + testnet REST and WS URLs so the fixture works no matter
// which network the env var points at.
const REST_URL_PATTERN = /api\.hyperliquid(-testnet)?\.xyz\/info/
const EXCHANGE_URL_PATTERN = /api\.hyperliquid(-testnet)?\.xyz\/exchange/
const WS_URL_PATTERN = /wss:\/\/api\.hyperliquid(-testnet)?\.xyz\/ws/

// --- Exchange stub types ----------------------------------------------------

/**
 * Body shape the Hyperliquid SDK POSTs to /exchange. We only look at
 * `action.type` — the rest is signature + timestamp we don't need to verify.
 */
export type ExchangeBody = {
  action?: { type?: string } & Record<string, unknown>
  nonce?: number
  signature?: unknown
}

/**
 * Per-spec override for how /exchange should respond. Return either a full
 * fulfil descriptor (status + body) or shorthand `null` to fall back to the
 * default success reply.
 */
export type ExchangeStub = (
  body: ExchangeBody
) =>
  | { status?: number; body: unknown; headers?: Record<string, string> }
  | Promise<{ status?: number; body: unknown; headers?: Record<string, string> }>
  | null

// Default: mimic a successful order fill (resting order at oid 42), or a
// successful cancel/withdraw/transfer/etc. depending on the action type.
const defaultExchangeReply = (body: ExchangeBody) => {
  const type = body.action?.type
  if (type === 'order') {
    return {
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ resting: { oid: 42 } }] }
      }
    }
  }
  if (type === 'cancel') {
    return {
      status: 'ok',
      response: { type: 'cancel', data: { statuses: ['success'] } }
    }
  }
  if (
    type === 'usdClassTransfer' ||
    type === 'usdSend' ||
    type === 'spotSend' ||
    type === 'sendAsset' ||
    type === 'withdraw3'
  ) {
    return { status: 'ok', response: { type: 'default' } }
  }
  if (type === 'approveAgent' || type === 'approveBuilderFee') {
    return { status: 'ok', response: { type: 'default' } }
  }
  // HIP-4 share conversions (split / merge / negate) reply with a bare default.
  if (type === 'userOutcome') {
    return { status: 'ok', response: { type: 'default' } }
  }
  // Fall through: reply generic ok. Spec-specific behaviour should override.
  return { status: 'ok', response: { type: 'default' } }
}

/**
 * Per-spec WebSocket feed for subscriptions the shared fixtures don't cover
 * (openOrders, trades, …). Return the `data` to push for a subscription, or
 * null to fall through to the defaults.
 */
export type WsStub = (sub: {
  type?: string
  coin?: string
  user?: string
  dex?: string
}) => unknown | null

// Every stubbed socket per page (the app may open more than one), so a spec
// can push a frame later with `pushWs`.
const openSockets = new WeakMap<Page, { send: (message: string) => void }[]>()

/** Push a WS frame to every socket the page has open (e.g. a later book update). */
export function pushWs(page: Page, channel: string, data: unknown) {
  for (const ws of openSockets.get(page) ?? []) ws.send(JSON.stringify({ channel, data }))
}

async function installStubs(
  page: Page,
  exchangeStub?: ExchangeStub,
  wsStub?: WsStub
): Promise<void> {
  // ---- REST /info -----------------------------------------------------------
  await page.route(REST_URL_PATTERN, async (route) => {
    const body = route.request().postDataJSON() as {
      type?: string
      coin?: string
      req?: { coin?: string }
    } | null
    const type = body?.type
    // The testnet faucet has no capture: it's a live, once-per-address side
    // effect. Default to the success shape (empty body); specs that want a
    // refusal layer one on with `installDripResponse`.
    if (type === 'claimDrip') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify('')
      })
      return
    }
    const file = restFixtureFor(type, body)
    if (!file) {
      console.warn(`[stubs] no REST fixture for /info type=${type ?? '<null>'}`)
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'no fixture', type })
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: readFileSync(join(FIXTURES_DIR, file), 'utf-8')
    })
  })

  // ---- REST /exchange -------------------------------------------------------
  // The SDK POSTs signed actions here. We don't verify the signature (the
  // window.ethereum shim below returns a canned one). Default: reply success
  // matching the action type. Specs override by passing `exchangeStub`.
  await page.route(EXCHANGE_URL_PATTERN, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as ExchangeBody
    const override = await Promise.resolve(exchangeStub?.(body) ?? null)
    const reply = override ?? {
      status: 200 as number | undefined,
      body: defaultExchangeReply(body)
    }
    await route.fulfill({
      status: reply.status ?? 200,
      contentType: 'application/json',
      headers: reply.headers,
      body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
    })
  })

  // ---- WebSocket ------------------------------------------------------------
  // Docs footgun: once we attach onMessage, Playwright stops forwarding
  // frames to the real server. We WANT full mock, so we never call
  // connectToServer() — the app talks to us and only us.
  await page.routeWebSocket(WS_URL_PATTERN, (ws) => {
    const sockets = openSockets.get(page) ?? []
    sockets.push(ws)
    openSockets.set(page, sockets)
    ws.onMessage((message) => {
      let frame: {
        method?: string
        subscription?: { type?: string; coin?: string; user?: string; dex?: string }
      }
      try {
        frame = typeof message === 'string' ? JSON.parse(message) : {}
      } catch {
        return
      }
      // Ack (un)subscribes the way the server does. Without the ack the SDK
      // times the request out after 10 s and drops the listener, so anything
      // pushed later (see `pushWs`) would never reach the app.
      if (frame.method === 'subscribe' || frame.method === 'unsubscribe') {
        ws.send(
          JSON.stringify({
            channel: 'subscriptionResponse',
            data: { method: frame.method, subscription: frame.subscription }
          })
        )
      }
      if (frame.method !== 'subscribe') return
      const sub = frame.subscription
      const custom = sub ? wsStub?.(sub) : null
      if (sub && custom !== null && custom !== undefined) {
        ws.send(JSON.stringify({ channel: sub.type, data: custom }))
        return
      }
      if (sub?.type === 'allMids') {
        ws.send(JSON.stringify(wsSnapshots.allMids))
      } else if (sub?.type === 'l2Book' && sub.coin === 'BTC') {
        ws.send(JSON.stringify(wsSnapshots['l2Book.BTC']))
      } else if (sub?.type === 'l2Book' && sub.coin?.startsWith('#')) {
        // Outcome side book: replay the REST capture as a WS frame (same shape).
        ws.send(JSON.stringify({ channel: 'l2Book', data: loadJson('rest.l2Book.outcome.json') }))
      } else if (
        sub?.type === 'outcomeMetaUpdates' ||
        sub?.type === 'candle' ||
        sub?.type === 'activeAssetCtx'
      ) {
        // Change feeds with no snapshot semantics — silence is a valid replay.
      } else if (sub?.type === 'assetCtxs') {
        // Reuse the REST [meta, ctxs] tuple — WS pushes the same ctxs shape.
        const [, ctxs] = loadJson<[unknown, unknown]>('rest.metaAndAssetCtxs.json')
        ws.send(JSON.stringify({ channel: 'assetCtxs', data: { ctxs } }))
      } else if (sub?.type === 'allDexsAssetCtxs') {
        // Contexts for the stub's one HIP-3 dex (mainnet-like TSLA numbers).
        const ctx = (midPx: string, markPx: string) => ({
          funding: '0.0000125',
          openInterest: '1000.0',
          prevDayPx: '400.0',
          dayNtlVlm: '6000000.0',
          premium: '0.0',
          oraclePx: markPx,
          markPx,
          midPx,
          impactPxs: [midPx, midPx],
          dayBaseVlm: '15000.0'
        })
        ws.send(
          JSON.stringify({
            channel: 'allDexsAssetCtxs',
            data: { ctxs: [['xyz', [ctx('26807.0', '26807.0'), ctx('409.05', '409.0')]]] }
          })
        )
      } else if (sub?.type === 'spotAssetCtxs') {
        const [, ctxs] = loadJson<[unknown, unknown]>('rest.spotMetaAndAssetCtxs.json')
        ws.send(JSON.stringify({ channel: 'spotAssetCtxs', data: ctxs }))
      } else {
        console.warn(`[stubs] no WS fixture for subscription: ${JSON.stringify(sub)}`)
      }
    })
  })

  // ---- window.ethereum ------------------------------------------------------
  // Minimal EIP-1193 shim: enough for wagmi to detect an injected wallet.
  // Signing methods return a deterministic 65-byte hex — the /exchange stub
  // above doesn't verify signatures. Fixed address matches capture.ts's
  // FIXTURE_USER (the zero address), so clearinghouseState fixtures line up.
  await page.addInitScript(() => {
    // Non-zero so the app treats it as a real user: HyperliquidStore skips
    // agent-wallet creation and cold-load state fetches for the zero address.
    const account = '0x1111111111111111111111111111111111111111'
    // 65 bytes: r (32) || s (32) || v (1). Any deterministic value works since
    // the /exchange stub doesn't verify. Recovery byte 27 = valid ECDSA v.
    const stubSignature = '0x' + '11'.repeat(32) + '22'.repeat(32) + '1b'
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
    const provider = {
      isMetaMask: false,
      request: async ({ method }: { method: string; params?: unknown }) => {
        if (method === 'eth_chainId') return '0x3e6' // 998 = Hyperliquid testnet
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account]
        if (method === 'wallet_switchEthereumChain') return null
        if (method === 'wallet_addEthereumChain') return null
        if (
          method === 'eth_signTypedData_v4' ||
          method === 'eth_sign' ||
          method === 'personal_sign'
        ) {
          return stubSignature
        }
        throw new Error(`[stub-ethereum] unsupported method: ${method}`)
      },
      on: (event: string, fn: (...args: unknown[]) => void) => {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
        return provider
      },
      removeListener: (event: string, fn: (...args: unknown[]) => void) => {
        const list = listeners.get(event) ?? []
        listeners.set(
          event,
          list.filter((h) => h !== fn)
        )
        return provider
      }
    }
    Object.defineProperty(window, 'ethereum', {
      value: provider,
      writable: false,
      configurable: true
    })

    // Skip the first-run onboarding modal — otherwise it renders a full-viewport
    // overlay that intercepts every click. Set before any script runs so the
    // OnboardingModal's mount-time localStorage read sees it.
    window.localStorage.setItem('onboarded', 'true')
  })
}

// --- Opt-in: seed agent-approval state --------------------------------------

/**
 * Fixed agent private key used across all e2e specs that opt into
 * `installAgentApproval`. Its public key (below) is what the extraAgents
 * stub returns so `useAgentApproval()` sees a match.
 *
 * NEVER put a real key here — this is for a stubbed HL server that verifies
 * nothing.
 */
const STUB_AGENT_PRIVATE_KEY = '0x1111111111111111111111111111111111111111111111111111111111111111'
// Derived from the private key above via viem privateKeyToAccount, hardcoded
// so this fixture doesn't need to import viem.
const STUB_AGENT_PUBLIC_ADDRESS = '0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A'
const STUB_USER_ADDRESS = '0x1111111111111111111111111111111111111111'

/**
 * Preload agent-approval state and info-endpoint stubs so the app renders
 * as if the user has already gone through the Establish Connection flow.
 *
 * Call this at the top of any spec that needs to place, cancel, close, or
 * TP/SL an order:
 *
 *     import { test, installAgentApproval } from './fixtures/withStubs'
 *     test('places an order', async ({ page }) => {
 *       await installAgentApproval(page)
 *       await page.goto('/')
 *       ...
 *     })
 *
 * Adds routes that return `extraAgents` = [our stub agent] and
 * `maxBuilderFee` = 0.1 (matching the app's BUILDER_FEE constant), and seeds
 * the stored agent key so HyperliquidStore reuses it on hydration.
 */
export async function installAgentApproval(page: Page): Promise<void> {
  await page.addInitScript(
    ({ userAddr, key }) => {
      // Store constant: `agentPrivateKey_<userAddress>` — see src/utils/constants.ts.
      window.localStorage.setItem(`agentPrivateKey_${userAddr}`, key)
    },
    { userAddr: STUB_USER_ADDRESS, key: STUB_AGENT_PRIVATE_KEY }
  )

  // Layer the approval responses on top of the base /info route. Playwright
  // resolves the most-recently-added handler first, so this shadows the
  // default file-based handler for these two request types only.
  await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string } | null
    const type = body?.type
    if (type === 'extraAgents') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { address: STUB_AGENT_PUBLIC_ADDRESS, name: 'ashdex_agent', validUntil: 4000000000000 }
        ])
      })
      return
    }
    if (type === 'maxBuilderFee') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '10' // basis points; anything > 0 passes the app's `currentFeeApproval > 0` guard
      })
      return
    }
    await route.fallback()
  })
}

/**
 * Preload a `unifiedAccount` response for `userAbstraction` so the app renders
 * as if the connected wallet is in unified account abstraction mode. Layer
 * this on top of `installStubs` (already applied to `page` by the fixture)
 * before navigating.
 *
 *     import { test, installUnifiedMode } from './fixtures/withStubs'
 *     test('unified layout', async ({ page }) => {
 *       await installUnifiedMode(page)
 *       await page.goto('/')
 *       ...
 *     })
 */
export async function installUnifiedMode(page: Page): Promise<void> {
  await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string } | null
    if (body?.type === 'userAbstraction') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify('unifiedAccount')
      })
      return
    }
    await route.fallback()
  })
}

/**
 * Replace the (empty) zero-address spot state with a real captured account that
 * holds HIP-4 outcome shares, so the Outcomes positions tab has rows to render.
 *
 *     import { test, installOutcomeBalances } from './fixtures/withStubs'
 *     test('positions', async ({ page }) => {
 *       await installOutcomeBalances(page)
 *       await page.goto('/outcomes/<id>/yes')
 *     })
 */
export async function installOutcomeBalances(page: Page): Promise<void> {
  await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string } | null
    if (body?.type === 'spotClearinghouseState') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: readFileSync(join(FIXTURES_DIR, 'rest.spotClearinghouseState.outcomes.json'), 'utf-8')
      })
      return
    }
    await route.fallback()
  })
}

/**
 * Make the shimmed provider look like MetaMask so wagmi's `injected({ target:
 * 'metaMask' })` connector auto-connects on mount (the shim answers
 * `eth_accounts` with the zero address). Call BEFORE `page.goto`, then
 * `expectWalletConnected(page)` after navigation. Opt-in so the baseline specs
 * keep exercising the disconnected UI.
 */
export async function installConnectedWallet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const eth = (window as unknown as { ethereum?: { isMetaMask?: boolean } }).ethereum
    if (eth) eth.isMetaMask = true
  })
}

/** Resolve once no "Connect Wallet" call-to-action remains on the page. */
export async function expectWalletConnected(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Connect Wallet' })).toHaveCount(0, {
    timeout: 15_000
  })
}

/**
 * Pre-acknowledge the HIP-4 deployer disclaimer for the given venues so specs
 * that trade on a venue-deployed market are not blocked by the modal overlay.
 * Writes the same zustand-persist payload `OutcomesUIStore` reads back.
 */
export async function installVenueAcknowledged(page: Page, venues: string[]): Promise<void> {
  await page.addInitScript((list: string[]) => {
    window.localStorage.setItem(
      'outcomes-ui',
      JSON.stringify({
        state: {
          acknowledgedVenues: { dataType: 'Set', value: list },
          favorites: { dataType: 'Set', value: [] },
          category: 'All',
          venue: 'All'
        },
        version: 0
      })
    )
  }, venues)
}

/**
 * Extend the base `test` so every spec that imports from here gets a `page`
 * with the stubs already installed. Downstream:
 *
 *   import { test, expect } from '../fixtures/withStubs'
 *   test('...', async ({ page }) => { await page.goto('/') })
 *
 * Specs that need /exchange to reply with specific errors (e.g. min-notional
 * rejection), or a WS feed the shared fixtures don't cover, declare a
 * per-test option. The handler is wrapped in an object because Playwright
 * treats a bare function passed to `test.use` as a fixture definition:
 *
 *   test.use({ exchangeStub: { reply: (body) => ({ status: 200, body: { status: 'err', response: 'Order must have minimum value of $10' } }) } })
 *   test.use({ wsStub: { push: (sub) => (sub.type === 'trades' ? [...] : null) } })
 */
type StubsFixtures = {
  exchangeStub?: { reply: ExchangeStub }
  wsStub?: { push: WsStub }
}

export const test = base.extend<StubsFixtures>({
  exchangeStub: [undefined, { option: true }],
  wsStub: [undefined, { option: true }],
  page: async ({ page, exchangeStub, wsStub }, use) => {
    await installStubs(page, exchangeStub?.reply, wsStub?.push)
    await use(page)
  }
})
export { expect }

/**
 * Override what the testnet faucet (`/info` type `claimDrip`) replies with.
 *
 * Pass the raw body Hyperliquid would send: `''` for a successful drip, or
 * the refusal string (e.g. `'Drip already claimed'`). Call before `goto`.
 */
export async function installDripResponse(page: Page, body: string): Promise<void> {
  await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const req = route.request().postDataJSON() as { type?: string } | null
    if (req?.type !== 'claimDrip') {
      await route.fallback()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body)
    })
  })
}

/** The testnet 2-of-3 treasury the treasury specs trade for. */
export const STUB_TREASURY = {
  address: '0x146432842836ef7381187dfc5a279edaa668233e',
  threshold: 2,
  signers: [
    '0x7b676e8794d69c2e92656daa0c6b4b4bd9c3496e',
    '0x79ae9d67957fdde545b82d5a8e0e80932527ed16',
    '0x6fe84d5d7e49931ec42e21a55163b4d73c369abd'
  ]
} as const

export type StubExtraAgent = { address: string; name: string; validUntil: number | null }

/**
 * Make `STUB_TREASURY` a multisig and answer `extraAgents` for it with
 * whatever `agents()` returns at request time, so a spec can "approve" a key
 * mid-test by changing what it returns. Other users get no agents. Call
 * before `page.goto`.
 */
export async function installTreasury(
  page: Page,
  agents: () => StubExtraAgent[] = () => []
): Promise<void> {
  await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string; user?: string } | null
    const isTreasury = body?.user?.toLowerCase() === STUB_TREASURY.address
    if (body?.type === 'userToMultiSigSigners') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          isTreasury
            ? { authorizedUsers: STUB_TREASURY.signers, threshold: STUB_TREASURY.threshold }
            : null
        )
      })
      return
    }
    if (body?.type === 'extraAgents') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isTreasury ? agents() : [])
      })
      return
    }
    await route.fallback()
  })
}
