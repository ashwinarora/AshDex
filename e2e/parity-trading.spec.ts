import type { Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  test,
  type WsStub
} from './fixtures/withStubs'

type Sub = Parameters<WsStub>[0]

/**
 * Hyperliquid-parity trading features (PARITY_PLAN.md, phase 1): market TIF,
 * TIF selector, take orders, trailing stops, inline order edits, position
 * actions, funding history and the trades tape. Each test checks the exact
 * /exchange payload the app signs.
 */

type ExchangeBody = { action: Record<string, unknown> & { type: string } }

const exchangeRequest = (page: Page, type: string) =>
  page.waitForRequest(
    (req: Request) =>
      /\/exchange$/.test(req.url()) &&
      (req.postDataJSON() as ExchangeBody | null)?.action?.type === type
  )

const bodyOf = (req: Request) => req.postDataJSON() as ExchangeBody

async function openConnected(page: Page, path = '/BTC') {
  await installConnectedWallet(page)
  await installAgentApproval(page)
  await page.goto(path)
  await expectWalletConnected(page)
  if (path !== '/portfolio') {
    await expect(page.getByTestId('order-book-rows')).toBeVisible({ timeout: 15_000 })
  }
}

async function pickAdvanced(page: Page, item: string) {
  await page.getByTestId('advanced-order-trigger').click()
  await page.getByTestId(`advanced-order-item-${item}`).click()
}

/** A funded perp account; `szi` adds a BTC position (omit for none). */
const installPosition = (page: Page, szi?: string) =>
  page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string } | null
    if (body?.type !== 'clearinghouseState') return route.fallback()
    const positionValue = (Math.abs(Number(szi ?? 0)) * 79487).toString()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        marginSummary: {
          accountValue: '500',
          totalNtlPos: positionValue,
          totalRawUsd: '500',
          totalMarginUsed: '10'
        },
        crossMarginSummary: {
          accountValue: '500',
          totalNtlPos: positionValue,
          totalRawUsd: '500',
          totalMarginUsed: '10'
        },
        crossMaintenanceMarginUsed: '1',
        withdrawable: '400',
        assetPositions: !szi
          ? []
          : [
              {
                type: 'oneWay',
                position: {
                  coin: 'BTC',
                  szi,
                  leverage: { type: 'cross', value: 10 },
                  entryPx: '80000',
                  positionValue,
                  unrealizedPnl: '-1.03',
                  returnOnEquity: '-0.0644',
                  liquidationPx: null,
                  marginUsed: '16',
                  maxLeverage: 40,
                  cumFunding: { allTime: '0.5', sinceOpen: '0.25', sinceChange: '0.0' }
                }
              }
            ],
        time: 1788941444138
      })
    })
  })

const restingOrder = (overrides: Record<string, unknown>) => ({
  coin: 'BTC',
  side: 'B',
  limitPx: '70000.0',
  sz: '0.001',
  oid: 77,
  timestamp: 1788941444000,
  triggerCondition: 'N/A',
  isTrigger: false,
  triggerPx: '0.0',
  children: [],
  isPositionTpsl: false,
  reduceOnly: false,
  orderType: 'Limit',
  origSz: '0.001',
  tif: 'Gtc',
  cloid: null,
  ...overrides
})

test.describe('Market orders', () => {
  test('are sent as FrontendMarket so an unfilled remainder never rests', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await page.getByLabel('Order size in BTC').fill('0.001')
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    const order = (bodyOf(await req).action.orders as { t: unknown; p: string }[])[0]
    expect(order.t).toEqual({ limit: { tif: 'FrontendMarket' } })
    // Bound = mid × 1.08 (default slippage), rounded to 5 significant figures.
    expect(Number(order.p)).toBeGreaterThan(79487 * 1.07)
    expect(Number(order.p)).toBeLessThan(79487 * 1.09)
  })

  test.describe('partial fill', () => {
    test.use({
      exchangeStub: {
        reply: (body) =>
          body.action?.type === 'order'
            ? {
                body: {
                  status: 'ok',
                  response: {
                    type: 'order',
                    data: { statuses: [{ filled: { oid: 9, totalSz: '0.0004', avgPx: '79500' } }] }
                  }
                }
              }
            : null
      }
    })
    test('tells the user the rest was cancelled', async ({ page }) => {
      await installPosition(page)
      await openConnected(page)
      await page.getByLabel('Order size in BTC').fill('0.001')
      await page.getByTestId('preorder-submit').click()
      await expect(page.getByText('Long 0.0004 of 0.001 BTC filled at avg 79500')).toBeVisible()
      await expect(page.getByText(/The rest was cancelled/)).toBeVisible()
    })
  })

  test('shows the expected slippage from the live book', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await page.getByLabel('Order size in BTC').fill('0.001')
    await expect(page.getByTestId('market-slippage-estimate')).toHaveText(
      /^Est: \d+\.\d{4}% \/ Max: 8\.00%$/
    )
  })
})

test.describe('Limit TIF', () => {
  test('sends the time-in-force picked in the selector', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await page.getByRole('radio', { name: 'Limit' }).click()
    await page.getByTestId('tif-select').click()
    await page.getByTestId('tif-option-Ioc').click()
    await expect(page.getByTestId('tif-select')).toContainText('IOC')
    await page.getByLabel('Order size in BTC').fill('0.001')
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    const order = (bodyOf(await req).action.orders as { t: unknown }[])[0]
    expect(order.t).toEqual({ limit: { tif: 'Ioc' } })
  })
})

test.describe('Order size', () => {
  test('a size typed before the account has loaded is kept', async ({ page }) => {
    await installPosition(page)
    // Hold the account back until the size is typed, as on a slow connection.
    let releaseAccount = () => {}
    const accountHeld = new Promise<void>((resolve) => (releaseAccount = resolve))
    await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
      const body = route.request().postDataJSON() as { type?: string } | null
      if (body?.type !== 'clearinghouseState') return route.fallback()
      await accountHeld
      await route.fallback()
    })
    await openConnected(page)
    await page.getByLabel('Order size in BTC').fill('0.001')
    releaseAccount()
    await expect(page.getByLabel('Order size in BTC')).toHaveValue('0.001')
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    const order = (bodyOf(await req).action.orders as { s: string }[])[0]
    expect(order.s).toBe('0.001')
  })
})

// Every well-formed order goes to Hyperliquid, which decides; the app only
// warns about the rules it knows the exchange enforces.
test.describe('Orders the exchange may refuse are still sent', () => {
  test('a limit under $10 warns, then sends', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await page.getByRole('radio', { name: 'Limit' }).click()
    await page.getByLabel('Order size in BTC').fill('0.0001')
    await expect(page.getByTestId('order-problem')).toContainText('Minimum order value is $10')
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    expect((bodyOf(await req).action.orders as { s: string }[])[0].s).toBe('0.0001')
  })

  test('a market order above the max warns, then sends', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await page.getByLabel('Order size in BTC').fill('1')
    await expect(page.getByTestId('order-problem')).toContainText(/max/i)
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    expect((bodyOf(await req).action.orders as { s: string }[])[0].s).toBe('1')
  })

  test('a scale whose orders are each under $10 warns, then sends them all', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await pickAdvanced(page, 'SCALE')
    await page.getByLabel('Start price').fill('70000')
    await page.getByLabel('End price').fill('71000')
    await page.getByLabel('Total size', { exact: true }).fill('25')
    await page.getByRole('button', { name: 'Order Count' }).click()
    await page.getByLabel('Order count').fill('5')
    await page.keyboard.press('Escape')
    const req = exchangeRequest(page, 'order')
    await page.getByRole('button', { name: /Scale Buy/ }).click()
    expect(bodyOf(await req).action.orders as unknown[]).toHaveLength(5)
    await expect(page.getByText(/at least \$10/)).toBeVisible()
  })

  test('a scale above the max sends', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await pickAdvanced(page, 'SCALE')
    await page.getByLabel('Start price').fill('70000')
    await page.getByLabel('End price').fill('71000')
    await page.getByLabel('Total size', { exact: true }).fill('100000')
    await page.getByRole('button', { name: 'Order Count' }).click()
    await page.getByLabel('Order count').fill('5')
    await page.keyboard.press('Escape')
    const req = exchangeRequest(page, 'order')
    await page.getByRole('button', { name: /Scale Buy/ }).click()
    expect(bodyOf(await req).action.orders as unknown[]).toHaveLength(5)
  })

  test.describe('on an empty book', () => {
    test.use({
      wsStub: {
        push: (sub: Sub) =>
          sub.type === 'l2Book' ? { coin: sub.coin, time: 1, levels: [[], []] } : null
      }
    })
    test('a market order with nothing to fill against warns, then sends', async ({ page }) => {
      await installPosition(page)
      await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
        const body = route.request().postDataJSON() as { type?: string; coin?: string } | null
        if (body?.type !== 'l2Book') return route.fallback()
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ coin: body.coin, time: 1, levels: [[], []] })
        })
      })
      await installConnectedWallet(page)
      await installAgentApproval(page)
      await page.goto('/BTC')
      await expectWalletConnected(page)
      await page.getByLabel('Order size in BTC').fill('0.001')
      await expect(page.getByTestId('order-problem')).toContainText('Nothing to fill against')
      const req = exchangeRequest(page, 'order')
      await page.getByTestId('preorder-submit').click()
      expect((bodyOf(await req).action.orders as { s: string }[])[0].s).toBe('0.001')
    })
  })

  test('a TWAP under $100 sends', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await pickAdvanced(page, 'TWAP')
    await page.getByLabel('Order size in BTC').fill('0.001')
    await page.getByLabel('Min(s)').fill('30')
    const req = exchangeRequest(page, 'twapOrder')
    await page.getByTestId('twap-submit').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Buy|Long/ })
      .last()
      .click()
    expect((bodyOf(await req).action.twap as { s: string }).s).toBe('0.001')
  })
})

test.describe('Take orders', () => {
  test('Take Market sends a tp trigger and accepts a decimal trigger price', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await pickAdvanced(page, 'TAKE_MARKET')
    await page.getByRole('radio', { name: 'Short' }).click()
    const trigger = page.getByTestId('trigger-price-input')
    await trigger.pressSequentially('90000.5')
    // Regression: the old stop-price input dropped the "." on every keystroke.
    await expect(trigger).toHaveValue('90000.5')
    await expect(page.getByTestId('trigger-direction-hint')).toContainText('rises to 90000.5')
    await page.getByLabel('Order size in BTC').fill('0.001')
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('preorder-submit').click()
    const order = (
      bodyOf(await req).action.orders as { b: boolean; t: { trigger: Record<string, unknown> } }[]
    )[0]
    expect(order.b).toBe(false)
    expect(order.t.trigger.tpsl).toBe('tp')
    expect(order.t.trigger.isMarket).toBe(true)
    expect(Math.abs(Number(order.t.trigger.triggerPx) - 90000.5)).toBeLessThanOrEqual(1)
  })
})

test.describe('Trailing stop', () => {
  test('signs the trailingStop action in Hyperliquid key order', async ({ page }) => {
    await installPosition(page)
    await openConnected(page)
    await pickAdvanced(page, 'TRAILING_STOP')
    await page.getByTestId('retracement-input').fill('2')
    await page.getByLabel('Order size in BTC').fill('0.001')
    const req = exchangeRequest(page, 'trailingStop')
    await page.getByTestId('preorder-submit').click()
    const { action } = bodyOf(await req)
    expect(Object.keys(action)).toEqual([
      'type',
      'asset',
      'isBuy',
      'sz',
      'reduceOnly',
      'retracement',
      'activationPx'
    ])
    expect(action).toMatchObject({
      asset: 3,
      isBuy: false,
      sz: '0.001',
      retracement: { pct: '2.0000%' },
      activationPx: null
    })
  })
})

test.describe('Editing open orders', () => {
  test.use({
    wsStub: {
      push: (sub: Sub) =>
        sub.type === 'openOrders'
          ? { user: sub.user, dex: sub.dex ?? '', orders: [restingOrder({})] }
          : null
    }
  })
  test('a price edit sends modify without always-place when it does not cross', async ({
    page
  }) => {
    await openConnected(page)
    await page.getByRole('radio', { name: /Open Orders/ }).click()
    await page.getByTestId('edit-price-77').click()
    const input = page.getByTestId('edit-price-77-input')
    await input.fill('71000')
    const req = exchangeRequest(page, 'modify')
    await input.press('Enter')
    const { action } = bodyOf(await req)
    expect(action.oid).toBe(77)
    expect(action.order).toMatchObject({
      a: 3,
      b: true,
      p: '71000',
      s: '0.001',
      r: false,
      t: { limit: { tif: 'Gtc' } }
    })
    // Not crossing: a failed cancel (order filled meanwhile) must drop the replacement.
    expect(action).not.toHaveProperty('a')
  })

  test('a price edit that crosses the book cancels first, then places the new order', async ({
    page
  }) => {
    await openConnected(page)
    await page.getByRole('radio', { name: /Open Orders/ }).click()
    await page.getByTestId('edit-price-77').click()
    const input = page.getByTestId('edit-price-77-input')
    // Mid is ~79,487: a buy at 85,000 trades on arrival.
    await input.fill('85000')
    const sent: string[] = []
    page.on('request', (r) => {
      if (/\/exchange$/.test(r.url())) sent.push((r.postDataJSON() as ExchangeBody).action.type)
    })
    const placed = exchangeRequest(page, 'order')
    await input.press('Enter')
    const { action } = bodyOf(await placed)
    // modify can't carry it: without `a` the exchange cancels and refuses the
    // (post-only) replacement; with `a` it places even if the order filled meanwhile.
    expect(sent).toEqual(['cancel', 'order'])
    expect(action.orders).toMatchObject([
      { a: 3, b: true, p: '85000', s: '0.001', r: false, t: { limit: { tif: 'Gtc' } } }
    ])
  })

  test('a size edit below $10 is refused before anything is sent', async ({ page }) => {
    await openConnected(page)
    await page.getByRole('radio', { name: /Open Orders/ }).click()
    await page.getByTestId('edit-size-77').click()
    const input = page.getByTestId('edit-size-77-input')
    await input.fill('0.0001')
    await input.press('Enter')
    await expect(page.getByText('Order value must be at least $10')).toBeVisible()
    // The editor stays open so the value can be fixed.
    await expect(input).toBeVisible()
  })
})

test.describe('Portfolio cancels', () => {
  test.use({
    wsStub: {
      push: (sub: Sub) =>
        sub.type === 'openOrders'
          ? {
              user: sub.user,
              dex: sub.dex ?? '',
              orders: [restingOrder({ coin: '@1', oid: 88, limitPx: '1.0', sz: '20' })]
            }
          : null
    }
  })
  test('cancel a spot order from Portfolio with its spot asset id (regression)', async ({
    page
  }) => {
    await openConnected(page, '/portfolio')
    await page.getByRole('radio', { name: /Open Orders/ }).click()
    const req = exchangeRequest(page, 'cancel')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(bodyOf(await req).action.cancels).toEqual([{ a: 10001, o: 88 }])
  })
})

test.describe('Position row', () => {
  test('shows PNL with ROE, funding as P&L, and reverses with one 2× market order', async ({
    page
  }) => {
    await installPosition(page, '0.002')
    await openConnected(page)
    await expect(page.getByTestId('position-pnl')).toHaveText('-$1.03 (-6.4%)')
    await expect(page.getByText('-$0.25')).toBeVisible()
    await page.getByTestId('position-reverse').click()
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('reverse-confirm').click()
    const order = (bodyOf(await req).action.orders as Record<string, unknown>[])[0]
    expect(order).toMatchObject({
      a: 3,
      b: false,
      s: '0.004',
      r: false,
      t: { limit: { tif: 'FrontendMarket' } }
    })
  })

  test('Trailing on a position places a reduce-only trailing stop for the whole size', async ({
    page
  }) => {
    await installPosition(page, '-0.002')
    await openConnected(page)
    await page.getByTestId('position-trailing').click()
    await page.getByRole('dialog').getByTestId('retracement-input').fill('5')
    const req = exchangeRequest(page, 'trailingStop')
    await page.getByTestId('trailing-modal-confirm').click()
    expect(bodyOf(await req).action).toMatchObject({
      isBuy: true,
      sz: '0.002',
      reduceOnly: true,
      retracement: { pct: '5.0000%' }
    })
  })
})

test.describe('Funding history', () => {
  test('lists funding payments with an export', async ({ page }) => {
    await page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
      const body = route.request().postDataJSON() as { type?: string } | null
      if (body?.type !== 'userFunding') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            time: 1788940800000,
            hash: '0x' + '0'.repeat(64),
            delta: {
              type: 'funding',
              coin: 'BTC',
              usdc: '-0.0123',
              szi: '0.002',
              fundingRate: '0.0000125',
              nSamples: null
            }
          }
        ])
      })
    })
    await openConnected(page)
    await page.getByRole('radio', { name: 'Funding History' }).click()
    const table = page.getByTestId('funding-history')
    await expect(table).toContainText('-$0.0123')
    await expect(table).toContainText('0.0013%')
    // Export moved to the shared history toolbar (filters + CSV for every history tab).
    await expect(page.getByTestId('history-export')).toBeEnabled()
  })
})

test.describe('Trades tape', () => {
  test.use({
    wsStub: {
      push: (sub: Sub) =>
        sub.type === 'trades'
          ? [
              {
                coin: sub.coin,
                side: 'B',
                px: '79501.0',
                sz: '0.0123',
                time: 1788941444000,
                hash: '0x' + 'a'.repeat(64),
                tid: 1,
                users: ['0x' + '1'.repeat(40), '0x' + '2'.repeat(40)]
              }
            ]
          : null
    }
  })
  test('shows prints for the coin beside the order book', async ({ page }) => {
    await page.goto('/BTC')
    await expect(page.getByTestId('order-book-rows')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('book-tab-trades').click()
    await expect(page.getByTestId('trades-tape')).toContainText('79501.0')
    await expect(page.getByTestId('trades-tape')).toContainText('0.0123')
    await page.getByTestId('book-tab-book').click()
    await expect(page.getByTestId('order-book-rows')).toBeVisible()
  })
})

const installSettings = (page: Page, settings: Record<string, boolean>) =>
  page.addInitScript(
    (s) => localStorage.setItem('ashdex-settings', JSON.stringify({ state: s, version: 0 })),
    settings
  )

test.describe('Settings', () => {
  test('the header ⚙ toggles a setting and it survives a reload', async ({ page }) => {
    await page.goto('/BTC')
    await page.getByTestId('settings-button').click()
    const toggle = page.getByTestId('setting-holdToCloseAll')
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await page.reload()
    await page.getByTestId('settings-button').click()
    await expect(page.getByTestId('setting-holdToCloseAll')).toHaveAttribute('aria-checked', 'true')
  })

  test('with reversal confirmation off, Reverse sends straight away', async ({ page }) => {
    await installSettings(page, { confirmReverse: false })
    await installPosition(page, '0.002')
    await openConnected(page)
    const req = exchangeRequest(page, 'order')
    await page.getByTestId('position-reverse').click()
    const order = (bodyOf(await req).action.orders as Record<string, unknown>[])[0]
    expect(order).toMatchObject({ b: false, s: '0.004', t: { limit: { tif: 'FrontendMarket' } } })
    await expect(page.getByTestId('reverse-confirm')).toHaveCount(0)
  })

  test('hold to confirm Close All: a click does nothing, a one-second hold closes', async ({
    page
  }) => {
    await installSettings(page, { holdToCloseAll: true })
    await installPosition(page, '0.002')
    await openConnected(page)
    let sent = 0
    page.on('request', (r) => {
      if (
        /\/exchange$/.test(r.url()) &&
        (r.postDataJSON() as ExchangeBody | null)?.action?.type === 'order'
      )
        sent++
    })
    await page.getByTestId('close-all-positions').click()
    const confirm = page.getByTestId('close-all-confirm')
    await expect(confirm).toContainText('(hold)')
    await confirm.click()
    await expect(confirm).toContainText('(hold)')
    expect(sent).toBe(0)
    const req = exchangeRequest(page, 'order')
    await confirm.hover()
    await page.mouse.down()
    await expect(confirm).toContainText('Keep holding')
    const order = (bodyOf(await req).action.orders as Record<string, unknown>[])[0]
    await page.mouse.up()
    expect(order).toMatchObject({ b: false, s: '0.002', r: true })
  })

  test.describe('verbose errors', () => {
    test.use({
      exchangeStub: {
        reply: (body) =>
          body.action?.type === 'order'
            ? { body: { status: 'err', response: 'Insufficient margin to place order. asset=3' } }
            : null
      }
    })

    test('add the raw exchange reply under the message', async ({ page }) => {
      await installSettings(page, { verboseErrors: true })
      await installPosition(page)
      await openConnected(page)
      await page.getByLabel('Order size in BTC').fill('0.001')
      await page.getByTestId('preorder-submit').click()
      const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Insufficient margin' })
      await expect(toast).toContainText('"status":"err"')
    })
  })
})
