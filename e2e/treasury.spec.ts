import type { Page } from '@playwright/test'
import { privateKeyToAccount } from 'viem/accounts'
import { getAddress, type Hex } from 'viem'
import {
  expect,
  expectWalletConnected,
  installConnectedWallet,
  installTreasury,
  STUB_TREASURY,
  test,
  type StubExtraAgent
} from './fixtures/withStubs'

// Treasury mode: trade for a multisig through an API wallet (agent) key. The
// treasury's co-signers approve it in hl-tools, which makes the key and hands
// it to AshDex in a link (`/treasury?…&agent=…#key=…`).

const SETUP_URL = `/treasury?network=testnet&treasury=${STUB_TREASURY.address}`
const SLOT = `treasuryAgent_testnet_${STUB_TREASURY.address}`
const DAY = 24 * 60 * 60 * 1000

const KEY = `0x${'33'.repeat(32)}` as Hex
const AGENT = privateKeyToAccount(KEY).address.toLowerCase()
const OLD_KEY = `0x${'44'.repeat(32)}` as Hex
const OLD_AGENT = privateKeyToAccount(OLD_KEY).address.toLowerCase()
// hl-tools' contract name: "ashdex" + the first 6 hex of the proposer's address.
const NAME = 'ashdex 7b676e'

const handoffUrl = ({
  key = KEY,
  agent = AGENT,
  network = 'testnet'
}: { key?: string; agent?: string; network?: string } = {}) =>
  `/treasury?network=${network}&treasury=${STUB_TREASURY.address}&agent=${agent}#key=${key}`

// React Query re-reads on visibilitychange (its focus signal): the same thing
// a user returning from the hl-tools tab triggers.
const returnToTab = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

const readSlot = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), SLOT)

/** Seed the treasury slot before the app loads, as an earlier visit would have left it. */
const seedSlot = (page: Page, record: Record<string, unknown>) =>
  page.addInitScript(({ slot, record }) => localStorage.setItem(slot, JSON.stringify(record)), {
    slot: SLOT,
    record
  })

const seedTreasuryMode = (page: Page) =>
  page.addInitScript((treasury) => {
    localStorage.setItem('ashdexTreasuryMode', JSON.stringify({ network: 'testnet', treasury }))
  }, STUB_TREASURY.address)

/** Every request URL and body the page sends, to check the key never leaves. */
const recordRequests = (page: Page) => {
  const sent: string[] = []
  page.on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`))
  return sent
}

/** The link's key is gone from the address bar (and so from history and Referer). */
const expectCleanUrl = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => window.location.href)).not.toContain('#')
  expect(page.url()).not.toContain('key=')
}

test.describe('Treasury handoff from hl-tools', () => {
  test('a handoff link stores the key, cleans the URL and is ready', async ({ page }) => {
    const validUntil = Date.now() + 6 * DAY + 60_000
    await installTreasury(page, () => [
      { address: AGENT, name: `${NAME} valid_until ${validUntil}`, validUntil }
    ])
    const sent = recordRequests(page)
    await page.goto(handoffUrl())

    await expect(page.getByTestId('treasury-state-ready')).toContainText(
      "We have this treasury's trading key. You're set to trade."
    )
    await expectCleanUrl(page)
    expect(await readSlot(page)).toMatchObject({
      privateKey: KEY,
      address: privateKeyToAccount(KEY).address,
      name: NAME,
      validUntil,
      source: 'hltools'
    })
    await expect(page.getByTestId('treasury-handoff-same')).toHaveCount(0)
    await expect(page.getByTestId('treasury-handoff-replaced')).toHaveCount(0)
    // The key went to no server.
    expect(sent.filter((s) => s.toLowerCase().includes(KEY.slice(2)))).toEqual([])

    // A reload (the URL no longer has the key) still finds it ready.
    await page.reload()
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
  })

  test('a handoff on a fresh browser shows no welcome tour over setup', async ({ page }) => {
    const validUntil = Date.now() + 6 * DAY
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    // The stubs mark onboarding done; this browser has never seen AshDex.
    await page.addInitScript(() => localStorage.removeItem('onboarded'))
    await page.goto(handoffUrl())

    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await expect(page.getByText('Welcome to AshDex.')).toHaveCount(0)

    // The tour still greets them on the trading screen.
    await page.getByTestId('treasury-start').click()
    await expect(page.getByText('Welcome to AshDex.')).toBeVisible()
  })

  test('a key not listed yet waits, then turns ready and picks up its name', async ({ page }) => {
    let listed: StubExtraAgent[] = []
    await installTreasury(page, () => listed)
    await page.goto(handoffUrl())

    const pending = page.getByTestId('treasury-state-pending')
    await expect(pending).toContainText(
      "hl-tools handed over this key, but Hyperliquid doesn't list it yet."
    )
    // hl-tools proposed it already: no second approval link.
    await expect(page.getByTestId('treasury-ask')).toHaveCount(0)
    await expectCleanUrl(page)
    expect(await readSlot(page)).toMatchObject({
      address: privateKeyToAccount(KEY).address,
      name: ''
    })

    listed = [{ address: AGENT, name: NAME, validUntil: Date.now() + 7 * DAY }]
    await returnToTab(page)
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await expect.poll(async () => (await readSlot(page)).name).toBe(NAME)
  })

  test('a malformed key is not stored and the URL is cleaned', async ({ page }) => {
    await installTreasury(page)
    await page.goto(handoffUrl({ key: `0x${'33'.repeat(31)}` }))

    await expect(page.getByTestId('treasury-handoff-invalid')).toHaveText(
      "This link's trading key is not valid. Nothing was saved. Open the link again from hl-tools."
    )
    await expectCleanUrl(page)
    await expect(page.getByTestId('treasury-state-noKey')).toBeVisible()
    expect(await readSlot(page)).toBeNull()
  })

  test("a key that isn't agent= is not stored", async ({ page }) => {
    await installTreasury(page)
    await page.goto(handoffUrl({ agent: OLD_AGENT }))

    await expect(page.getByTestId('treasury-handoff-invalid')).toHaveText(
      "This link's trading key doesn't match the API wallet it names. Nothing was saved. Open the link again from hl-tools."
    )
    await expectCleanUrl(page)
    await expect(page.getByTestId('treasury-state-noKey')).toContainText(
      'This browser has no trading key for this treasury yet.'
    )
    expect(await readSlot(page)).toBeNull()
  })

  test('a link for the other network drops the key', async ({ page }) => {
    await installTreasury(page)
    const sent = recordRequests(page)
    await page.goto(handoffUrl({ network: 'mainnet' }))

    await expect(page.getByTestId('treasury-handoff-other-network')).toHaveText(
      'This link is for mainnet: open it again from hl-tools.'
    )
    await expectCleanUrl(page)
    expect(new URL(page.url()).pathname).toBe('/treasury')
    expect(await readSlot(page)).toBeNull()
    expect(sent.filter((s) => s.toLowerCase().includes(KEY.slice(2)))).toEqual([])
  })

  test('the same key again says it is already set up', async ({ page }) => {
    const validUntil = Date.now() + 7 * DAY
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await seedSlot(page, {
      privateKey: KEY,
      address: privateKeyToAccount(KEY).address,
      name: NAME,
      validUntil,
      createdAt: 1,
      source: 'hltools'
    })
    await page.goto(handoffUrl())

    await expect(page.getByTestId('treasury-handoff-same')).toHaveText('Already set up.')
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await expectCleanUrl(page)
    expect((await readSlot(page)).createdAt).toBe(1)
  })

  test('a different key replaces the stored one and says the old one stays approved', async ({
    page
  }) => {
    const validUntil = Date.now() + 7 * DAY
    await installTreasury(page, () => [
      { address: OLD_AGENT, name: 'ashdex 4f3c', validUntil },
      { address: AGENT, name: NAME, validUntil }
    ])
    await seedSlot(page, {
      privateKey: OLD_KEY,
      address: privateKeyToAccount(OLD_KEY).address,
      name: 'ashdex 4f3c',
      validUntil,
      createdAt: 1
    })
    await page.goto(handoffUrl())

    const replaced = page.getByTestId('treasury-handoff-replaced')
    await expect(replaced).toContainText(
      'The old key stays approved on Hyperliquid until it expires or is removed.'
    )
    const remove = new URL((await replaced.getByTestId('treasury-remove').getAttribute('href'))!)
    expect(Object.fromEntries(remove.searchParams)).toEqual({
      network: 'testnet',
      treasury: STUB_TREASURY.address,
      kind: 'removeAgent',
      agent: 'ashdex 4f3c'
    })
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await expectCleanUrl(page)
    expect(await readSlot(page)).toMatchObject({ privateKey: KEY, name: NAME })
  })
})

test.describe('Treasury mode', () => {
  test('a pending key made by an earlier AshDex → ready → trading for the treasury', async ({
    page
  }) => {
    // Keys made by AshDex before hl-tools took over key making keep the old
    // approve prefill link (with hl-tools' default days; there is no picker).
    const legacyName = `ashdex ${AGENT.slice(2, 6)}`
    let listed: StubExtraAgent[] = []
    await installConnectedWallet(page)
    await installTreasury(page, () => listed)
    await seedSlot(page, {
      privateKey: KEY,
      address: privateKeyToAccount(KEY).address,
      name: legacyName,
      validUntil: null,
      createdAt: 1
    })
    await page.goto(SETUP_URL)
    await expectWalletConnected(page)

    await expect(page.getByTestId('treasury-threshold')).toHaveText('2 of 3 signers')
    // Full signer addresses.
    await expect(page.getByTestId('treasury-signer-list').getByRole('listitem')).toHaveText([
      ...STUB_TREASURY.signers
    ])
    // The stub wallet (0x1111…) is not one of the treasury's signers.
    await expect(page.getByTestId('treasury-signer-status')).toContainText("You're not a signer")

    await expect(page.getByTestId('treasury-state-pending')).toContainText(
      'Waiting for the signers to approve it'
    )
    await expect(page.getByTestId('treasury-days')).toHaveCount(0)
    // Pending keys can be exported.
    await expect(page.getByTestId('treasury-export')).toContainText('Export this private key')
    await expect(page.getByTestId('treasury-export')).toContainText(
      'Whoever has this key can trade for the treasury until it expires or is removed.'
    )
    const ask = new URL((await page.getByTestId('treasury-ask').getAttribute('href'))!)
    expect(ask.pathname).toBe('/multisig/propose')
    expect(Object.fromEntries(ask.searchParams)).toEqual({
      network: 'testnet',
      treasury: STUB_TREASURY.address,
      kind: 'approveAgent',
      agentAddress: privateKeyToAccount(KEY).address,
      agentName: legacyName,
      agentDays: '7'
    })

    // The co-signers approve it in hl-tools; the trader comes back to the tab.
    listed = [{ address: AGENT, name: legacyName, validUntil: Date.now() + 6 * DAY + 60_000 }]
    await returnToTab(page)

    // Ready → treasury mode on the trading screen
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await page.getByTestId('treasury-start').click()
    await expect(page).toHaveURL(/\/$/)
    const banner = page.getByTestId('treasury-banner')
    await expect(banner).toHaveText(
      'Trading for 0x1464...233e (2 of 3) · your API wallet expires in 6 days'
    )
    await expect(banner).toHaveAttribute('data-tone', 'normal')
    const pill = page.getByTestId('account-pill')
    await expect(pill).toHaveAttribute('data-mode', 'treasury')
    await expect(pill).toHaveText('Treasury 0x1464...233e')
    // The faucet would pay the wallet, not the treasury.
    await expect(page.getByTestId('faucet-button')).toHaveCount(0)

    // Treasury mode survives a reload.
    await page.reload()
    await expect(page.getByTestId('treasury-banner')).toContainText('expires in 6 days')

    // And the account pill takes the trader back to their own wallet.
    await page.getByTestId('account-pill').click()
    await page.getByTestId('account-pill-wallet').click()
    await expect(page.getByTestId('account-pill')).toHaveAttribute('data-mode', 'wallet')
    await expect(page.getByTestId('treasury-banner')).toHaveCount(0)
    await expect(page.getByTestId('faucet-button')).toBeVisible()
  })

  test('an expired key stops trading and sends the trader to hl-tools for a new one', async ({
    page
  }) => {
    // A key this browser already holds, approved earlier and now past validUntil.
    // Hyperliquid keeps listing expired agents, so expiry must come from validUntil.
    const expiredAt = Date.now() - 60_000
    await installConnectedWallet(page)
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil: expiredAt }])
    await seedSlot(page, {
      privateKey: KEY,
      address: privateKeyToAccount(KEY).address,
      name: NAME,
      validUntil: expiredAt,
      createdAt: 1
    })
    await seedTreasuryMode(page)

    // Treasury mode restored from the last session: the banner stops trading.
    await page.goto('/')
    await expectWalletConnected(page)
    const banner = page.getByTestId('treasury-banner')
    await expect(banner).toHaveAttribute('data-tone', 'danger')
    await expect(banner).toContainText('past its expiry: trading is stopped here')

    // The banner leads to the setup page, which links hl-tools for a new key.
    await page.getByTestId('treasury-banner-action').click()
    const expired = page.getByTestId('treasury-state-expired')
    await expect(expired).toContainText(
      'Hyperliquid may still accept it, so ask your co-signers to remove it in hl-tools'
    )
    const remove = new URL((await expired.getByTestId('treasury-remove').getAttribute('href'))!)
    expect(Object.fromEntries(remove.searchParams)).toEqual({
      network: 'testnet',
      treasury: STUB_TREASURY.address,
      kind: 'removeAgent',
      agent: NAME
    })
    // A past-expiry key is not offered for export.
    await expect(page.getByTestId('treasury-export')).toHaveCount(0)
    // AshDex makes no keys: the new one comes from hl-tools.
    await expect(page.getByTestId('treasury-make-key')).toHaveCount(0)
    const enable = new URL(
      (await page.getByTestId('treasury-enable-trading').getAttribute('href'))!
    )
    expect(enable.pathname).toBe('/multisig/propose')
    expect(Object.fromEntries(enable.searchParams)).toEqual({
      network: 'testnet',
      treasury: STUB_TREASURY.address,
      kind: 'trade'
    })
    // Import stays, under "I have a private key".
    await page.getByTestId('treasury-import').click()
    await expect(page.getByTestId('treasury-import-input')).toBeVisible()
  })

  test('a treasury with no key links hl-tools to enable trading', async ({ page }) => {
    await installTreasury(page)
    await page.goto(SETUP_URL)
    await expect(page.getByTestId('treasury-state-noKey')).toContainText(
      'This browser has no trading key for this treasury yet.'
    )
    await expect(page.getByTestId('treasury-enable-trading')).toHaveText(
      'Enable trading in hl-tools'
    )
    await expect(page.getByTestId('treasury-import')).toHaveText('I have a private key')
    await expect(page.getByTestId('treasury-forget')).toHaveCount(0)
  })

  test('removing the key from this browser leaves it to hl-tools to revoke', async ({ page }) => {
    const validUntil = Date.now() + 7 * DAY
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await seedSlot(page, {
      privateKey: KEY,
      address: privateKeyToAccount(KEY).address,
      name: NAME,
      validUntil,
      createdAt: 1,
      source: 'hltools'
    })
    await page.goto(SETUP_URL)

    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    const forget = page.getByTestId('treasury-forget')
    await expect(forget).toContainText("This doesn't revoke the key on Hyperliquid")
    await forget.getByTestId('treasury-forget-start').click()
    await forget.getByTestId('treasury-forget-confirm').click()

    await expect(page.getByTestId('treasury-state-noKey')).toBeVisible()
    expect(await readSlot(page)).toBeNull()
  })
})

const SECOND_TREASURY = '0x2222222222222222222222222222222222222222'

/** Answer extraAgents for `user` (on top of installTreasury, which only knows STUB_TREASURY). */
const installExtraAgents = (page: Page, user: string, agents: StubExtraAgent[]) =>
  page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string; user?: string } | null
    if (body?.type === 'extraAgents' && body.user?.toLowerCase() === user) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(agents)
      })
      return
    }
    await route.fallback()
  })

const record = (privateKey: Hex, validUntil: number | null, source?: 'hltools') => ({
  privateKey,
  address: privateKeyToAccount(privateKey).address,
  name: NAME,
  validUntil,
  createdAt: 1,
  ...(source ? { source } : {})
})

test.describe('Treasury mode without a wallet', () => {
  test('a handoff link alone is enough to trade for the treasury', async ({ page }) => {
    const validUntil = Date.now() + 6 * DAY + 60_000
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await page.goto(handoffUrl())

    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    await page.getByTestId('treasury-start').click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByTestId('treasury-banner')).toHaveText(
      'Trading for 0x1464...233e (2 of 3) · your API wallet expires in 6 days'
    )
    await expect(page.getByTestId('account-pill')).toHaveText('Treasury 0x1464...233e')
    // Still no wallet: only the header offers to connect one. The order form
    // and the account tables work for the treasury without it.
    await expect(page.getByRole('button', { name: 'Connect Wallet' })).toHaveCount(1)
    await expect(page.getByText('Your Wallet is Disconnected')).toHaveCount(0)
  })

  test('the pill lists every treasury key and switches between them', async ({ page }) => {
    const validUntil = Date.now() + 7 * DAY
    const secondKey = `0x${'55'.repeat(32)}` as Hex
    const expiredKey = `0x${'66'.repeat(32)}` as Hex
    const expiredTreasury = '0x3333333333333333333333333333333333333333'
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await installExtraAgents(page, SECOND_TREASURY, [
      { address: privateKeyToAccount(secondKey).address, name: NAME, validUntil }
    ])
    await installExtraAgents(page, expiredTreasury, [
      { address: privateKeyToAccount(expiredKey).address, name: NAME, validUntil: Date.now() - 1 }
    ])
    await seedSlot(page, record(KEY, validUntil, 'hltools'))
    await page.addInitScript(
      (slots) => {
        for (const [slot, value] of slots) localStorage.setItem(slot, value)
      },
      [
        [`treasuryAgent_testnet_${SECOND_TREASURY}`, JSON.stringify(record(secondKey, validUntil))],
        [
          `treasuryAgent_testnet_${expiredTreasury}`,
          JSON.stringify(record(expiredKey, Date.now() - 1))
        ]
      ]
    )
    await seedTreasuryMode(page)
    await page.goto('/')

    const pill = page.getByTestId('account-pill')
    await expect(pill).toHaveText('Treasury 0x1464...233e')
    await pill.click()
    const menu = page.getByTestId('account-pill-menu')
    await expect(menu).toContainText('Trading as')
    const current = page.getByTestId(`account-pill-treasury-${STUB_TREASURY.address}`)
    await expect(current).toHaveAttribute('data-checked', 'true')
    await expect(current).toContainText('key until')
    const expired = page.getByTestId(`account-pill-treasury-${expiredTreasury}`)
    await expect(expired).toContainText('key expired')
    await expect(expired).toHaveAttribute('data-disabled', '')
    await expect(page.getByTestId('account-pill-wallet')).toContainText('connect a wallet')
    await expect(page.getByTestId('account-pill-setup')).toBeVisible()

    // Switch to the second treasury.
    await page.getByTestId(`account-pill-treasury-${SECOND_TREASURY}`).click()
    await expect(pill).toHaveText('Treasury 0x2222...2222')
    await expect(page.getByTestId('treasury-banner')).toContainText('Trading for 0x2222...2222')
    // Reopen only once the menu has finished closing.
    await expect(menu).toHaveCount(0)

    // "My wallet" with no wallet connected asks to connect and stays on the treasury.
    await pill.click()
    await page.getByTestId('account-pill-wallet').click()
    await expect(page.getByRole('dialog', { name: 'Connect Wallet' })).toBeVisible()
    await expect(pill).toHaveAttribute('data-mode', 'treasury')
  })

  test('disconnecting the wallet keeps treasury mode', async ({ page }) => {
    const validUntil = Date.now() + 7 * DAY
    await installConnectedWallet(page)
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await seedSlot(page, record(KEY, validUntil, 'hltools'))
    await seedTreasuryMode(page)
    await page.goto('/')
    await expectWalletConnected(page)
    await expect(page.getByTestId('treasury-banner')).toContainText('Trading for 0x1464...233e')

    await page.getByTestId('header-wallet-button').click()
    await page.getByRole('menuitem', { name: 'Disconnect' }).click()
    await expect(page.getByRole('button', { name: 'Connect Wallet' }).first()).toBeVisible()
    await expect(page.getByTestId('treasury-banner')).toContainText('Trading for 0x1464...233e')
    await expect(page.getByTestId('account-pill')).toHaveAttribute('data-mode', 'treasury')
  })

  // wagmi (no `ssr`) starts reconnecting during its first render, and React
  // 19 hydrates in slices, so a slow hydration can see the reconnected wallet
  // part-way through, in components the server rendered disconnected. A
  // slowed CPU makes hydration slow enough for that to happen.
  const slowCpu = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  }

  const collectHydrationErrors = (page: Page) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    return () => errors.filter((e) => /hydrat|#418|#423|#425/i.test(e))
  }

  // What each page shows once it is ready to act, in treasury mode.
  const treasuryReady = {
    '/': 'preorder-submit',
    '/portfolio': 'treasury-fund'
  } as const

  for (const path of ['/', '/portfolio'] as const) {
    for (const withWallet of [true, false]) {
      test(`${path}: a returning treasury-mode user ${withWallet ? 'with' : 'without'} a remembered wallet loads without a hydration mismatch`, async ({
        page
      }) => {
        const validUntil = Date.now() + 7 * DAY
        if (withWallet) await installConnectedWallet(page)
        await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
        await seedSlot(page, record(KEY, validUntil, 'hltools'))
        await seedTreasuryMode(page)
        const hydrationErrors = collectHydrationErrors(page)
        // The last visit: wagmi stores the connection.
        await page.goto(path)
        await expect(page.getByTestId('treasury-banner')).toContainText('Trading for 0x1464...233e')
        if (withWallet) await expectWalletConnected(page)

        await slowCpu(page)
        await page.reload()
        await expect(page.getByTestId(treasuryReady[path]).locator('visible=true')).toBeVisible()
        await expect(page.getByTestId('account-pill')).toHaveAttribute('data-mode', 'treasury')
        expect(hydrationErrors()).toEqual([])
      })
    }

    test(`${path}: a returning wallet user loads without a hydration mismatch`, async ({
      page
    }) => {
      await installConnectedWallet(page)
      const hydrationErrors = collectHydrationErrors(page)
      await page.goto(path)
      await expectWalletConnected(page)

      // wagmi restores the last connection from storage before it reconnects,
      // so the first client render must not treat that address as connected.
      await slowCpu(page)
      await page.reload()
      await expectWalletConnected(page)
      await expect(page.getByTestId('account-pill')).toHaveAttribute('data-mode', 'wallet')
      expect(hydrationErrors()).toEqual([])
    })
  }

  test('with no treasury keys the pill is a quiet way in', async ({ page }) => {
    await page.goto('/')
    const pill = page.getByTestId('account-pill')
    await expect(pill).toHaveText('Treasuries')
    await expect(pill).toHaveAttribute('data-mode', 'wallet')
    await pill.click()
    const docs = new URL((await page.getByTestId('account-pill-docs').getAttribute('href'))!)
    expect(docs.pathname).toBe('/docs/multisig/actions/api-wallets')
    await page.getByTestId('account-pill-trade-for-treasury').click()
    await expect(page.getByTestId('treasury-pick')).toBeVisible()
  })

  test('Fund this treasury replaces Deposit with a dialog on sending USDC', async ({
    page,
    context
  }) => {
    const validUntil = Date.now() + 7 * DAY
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await seedSlot(page, record(KEY, validUntil, 'hltools'))
    await seedTreasuryMode(page)
    const address = getAddress(STUB_TREASURY.address)
    const dialog = page.getByRole('dialog', { name: 'Fund this treasury' })

    for (const path of ['/', '/portfolio']) {
      await page.goto(path)
      await expect(page.getByTestId('treasury-banner')).toContainText('Trading for 0x1464...233e')
      const fund = page.getByTestId('treasury-fund').locator('visible=true')
      await expect(fund).toHaveText('Fund this treasury')
      await expect(page.getByText('Deposit in hl-tools')).toHaveCount(0)
      await expect(page.locator('a[href*="/multisig/t/"]')).toHaveCount(0)

      await fund.click()
      await expect(dialog.getByTestId('treasury-fund-address')).toHaveText(address)
      await expect(dialog).toContainText(
        'Send USDC to this address on Hyperliquid, from any Hyperliquid account.'
      )
      await expect(dialog).toContainText('Sending to it on Arbitrum does not reach Hyperliquid.')
      await dialog.getByTestId('treasury-fund-copy').click()
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(address)

      // Escape, a click on the dimmed overlay and the close button each close it.
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await fund.click()
      await expect(dialog).toBeVisible()
      await page.locator('[data-slot="dialog-overlay"]').click({ position: { x: 5, y: 5 } })
      await expect(dialog).toHaveCount(0)
      await fund.click()
      await dialog.getByRole('button', { name: 'Close' }).click()
      await expect(dialog).toHaveCount(0)
    }
    // Withdraw (still on /portfolio) keeps its hl-tools proposal link.
    await expect(page.getByTestId('treasury-link-withdraw3').locator('visible=true')).toHaveText(
      'Withdraw in hl-tools'
    )
  })

  test('the footer links its author', async ({ page }) => {
    await page.goto('/')
    const author = page.getByRole('link', { name: 'Ashwin Arora' })
    await expect(author).toHaveAttribute('href', 'https://ashwinarora.com')
    await expect(author).toHaveAttribute('target', '_blank')
    await expect(author).toHaveAttribute('rel', 'noopener noreferrer')
  })

  test('at phone width the pill is icon only and nothing widens the page', async ({ page }) => {
    const validUntil = Date.now() + 7 * DAY
    await installTreasury(page, () => [{ address: AGENT, name: NAME, validUntil }])
    await seedSlot(page, record(KEY, validUntil, 'hltools'))
    await seedTreasuryMode(page)
    // Real-looking BTC candles, so the chart's OHLC readout renders at its widest.
    const hour = 60 * 60 * 1000
    const t = Math.floor(Date.now() / hour) * hour
    await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
      const body = route.request().postDataJSON() as { type?: string } | null
      if (body?.type !== 'candleSnapshot') return route.fallback()
      const candle = (start: number, o: string, h: string, l: string, c: string) => ({
        t: start,
        T: start + hour - 1,
        s: 'BTC',
        i: '1h',
        o,
        c,
        h,
        l,
        v: '12.5',
        n: 321
      })
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          candle(t - hour, '78100.0', '79900.0', '77950.0', '79487.0'),
          candle(t, '79487.0', '81234.0', '78001.0', '80721.0')
        ])
      })
    })
    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

    await page.goto('/')
    const pill = page.getByTestId('account-pill')
    await expect(pill).toHaveAttribute('data-mode', 'treasury')
    await expect(pill.getByText('Treasury 0x1464...233e')).toBeHidden()
    await expect(pill).toHaveAccessibleName(`Trading for treasury ${STUB_TREASURY.address}`)
    await expect(page.getByTestId('ohlc-readout')).toContainText('+1,234.00 (+1.55%)')
    expect(await overflow()).toBeLessThanOrEqual(0)

    await page.goto(SETUP_URL)
    await expect(page.getByTestId('treasury-state-ready')).toBeVisible()
    expect(await overflow()).toBeLessThanOrEqual(0)

    // The Fund this treasury dialog fits a phone too.
    await page.goto('/portfolio')
    await page.getByTestId('treasury-fund').locator('visible=true').click()
    const dialog = page.getByRole('dialog', { name: 'Fund this treasury' })
    await expect(dialog.getByTestId('treasury-fund-address')).toBeVisible()
    const box = (await dialog.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(375)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(812)
    expect(await overflow()).toBeLessThanOrEqual(0)
  })
})
