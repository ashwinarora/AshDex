import type { Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  test
} from './fixtures/withStubs'

/**
 * "Swap Stablecoins" on Portfolio (PARITY_PLAN.md 5.7), modelled on
 * Hyperliquid's own: one side is always USDC, a market order bounded 1% from
 * the mid. The stub's testnet spot meta has USDH/USDC as @1338 (mid 0.787755)
 * and USDZZ/USDC as @1200; testnet has no USDT0.
 */

type ExchangeBody = { action: Record<string, unknown> & { type: string } }

const orderRequest = (page: Page) =>
  page.waitForRequest(
    (req: Request) =>
      /\/exchange$/.test(req.url()) &&
      (req.postDataJSON() as ExchangeBody | null)?.action?.type === 'order'
  )

async function openSwap(page: Page) {
  await installConnectedWallet(page)
  await installAgentApproval(page)
  await page.goto('/portfolio')
  await expectWalletConnected(page)
  await page.getByRole('button', { name: 'Swap Stablecoins' }).click()
  await expect(page.getByRole('dialog', { name: 'Swap Stablecoins' })).toBeVisible()
}

test.describe('Swap Stablecoins', () => {
  test('USDC → USDH buys the amount at most 1% over the mid, as a market order', async ({
    page
  }) => {
    await openSwap(page)
    await expect(page.getByTestId('swap-sell')).toContainText('USDC')
    await expect(page.getByTestId('swap-buy')).toContainText('USDH')
    await page.getByTestId('swap-amount').fill('25')
    // 25 / 0.787755 = 31.73 USDH (lot 0.01, rounded down).
    await expect(page.getByTestId('swap-receive')).toContainText('31.73 USDH')
    const req = orderRequest(page)
    await page.getByTestId('swap-submit').click()
    const { action } = (await req).postDataJSON() as ExchangeBody
    expect(action.orders).toEqual([
      // 0.787755 × 1.01 at five significant figures.
      {
        a: 11338,
        b: true,
        p: '0.79563',
        s: '31.73',
        r: false,
        t: { limit: { tif: 'FrontendMarket' } }
      }
    ])
    // Like Hyperliquid's swap: no builder fee.
    expect(action).not.toHaveProperty('builder')
  })

  test('the flip sells the stablecoin for USDC, at least 1% under the mid', async ({ page }) => {
    await openSwap(page)
    await page.getByTestId('swap-flip').click()
    await expect(page.getByTestId('swap-sell')).toContainText('USDH')
    await expect(page.getByTestId('swap-buy')).toContainText('USDC')
    await page.getByTestId('swap-amount').fill('10')
    const req = orderRequest(page)
    await page.getByTestId('swap-submit').click()
    const { action } = (await req).postDataJSON() as ExchangeBody
    expect(action.orders).toEqual([
      {
        a: 11338,
        b: false,
        p: '0.77988',
        s: '10',
        r: false,
        t: { limit: { tif: 'FrontendMarket' } }
      }
    ])
  })

  test('only stablecoins with a USDC pair are offered, and one side is always USDC', async ({
    page
  }) => {
    await openSwap(page)
    await page.getByTestId('swap-buy').click()
    // No USDT on testnet (no USDT0/USDC pair); USDC is always offered.
    await expect(page.getByRole('menuitem')).toHaveText(['USDC', 'USDH', 'USDZZ'])
    await page.getByRole('menuitem', { name: 'USDZZ' }).click()
    await expect(page.getByTestId('swap-buy')).toContainText('USDZZ')
    // Choosing a stablecoin to sell makes USDC the other side.
    await page.getByTestId('swap-sell').click()
    await page.getByRole('menuitem', { name: 'USDH' }).click()
    await expect(page.getByTestId('swap-buy')).toContainText('USDC')
  })

  test('more than the balance warns but still sends (Hyperliquid decides)', async ({ page }) => {
    await openSwap(page)
    await page.getByTestId('swap-flip').click()
    // The stub account holds 999.9 USDH.
    await page.getByTestId('swap-amount').fill('5000')
    await expect(page.getByTestId('swap-warning')).toContainText('more than your')
    const req = orderRequest(page)
    await page.getByTestId('swap-submit').click()
    expect(((await req).postDataJSON() as ExchangeBody).action.orders).toHaveLength(1)
  })

  test.describe('when it fills', () => {
    test.use({
      exchangeStub: {
        reply: (body) =>
          body.action?.type === 'order'
            ? {
                status: 200,
                body: {
                  status: 'ok',
                  response: {
                    type: 'order',
                    data: { statuses: [{ filled: { totalSz: '31.73', avgPx: '0.788', oid: 7 } }] }
                  }
                }
              }
            : null
      }
    })
    test('says what was bought, in the stablecoin, and clears the amount', async ({ page }) => {
      await openSwap(page)
      await page.getByTestId('swap-amount').fill('25')
      await page.getByTestId('swap-submit').click()
      await expect(page.getByText(/31\.73 USDH/).last()).toBeVisible()
      await expect(page.getByTestId('swap-amount')).toHaveValue('')
    })
  })

  const stubBook = (page: Page, asks: [string, string][]) =>
    page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
      const body = route.request().postDataJSON() as { type?: string; coin?: string } | null
      if (body?.type !== 'l2Book' || body.coin !== '@1338') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          coin: '@1338',
          time: 1,
          levels: [
            [{ px: '0.77551', sz: '128.94', n: 1 }],
            asks.map(([px, sz]) => ({ px, sz, n: 1 }))
          ]
        })
      })
    })

  test('warns when the book has nothing within 1% (testnet USDH today), still sendable', async ({
    page
  }) => {
    await stubBook(page, [['0.8', '4740356']])
    await openSwap(page)
    await page.getByTestId('swap-amount').fill('25')
    await expect(page.getByTestId('swap-warning')).toContainText("won't fill")
    await expect(page.getByTestId('swap-submit')).toBeEnabled()
  })

  test('no warning when the book can fill it within 1%', async ({ page }) => {
    await stubBook(page, [['0.79', '1000']])
    await openSwap(page)
    await page.getByTestId('swap-amount').fill('25')
    await expect(page.getByTestId('swap-receive')).toContainText('31.73 USDH')
    await expect(page.getByTestId('swap-warning')).toHaveCount(0)
  })
})
