import type { Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  pushWs,
  test
} from './fixtures/withStubs'

/**
 * Chase orders (PARITY_PLAN.md phase 2). The stub book has best bid 79484 and
 * best ask 79490, so a buy chase starts one tick above the bid at 79485.
 */

type ExchangeBody = { action: Record<string, unknown> & { type: string } }

const exchangeRequest = (page: Page, type: string) =>
  page.waitForRequest(
    (req: Request) =>
      /\/exchange$/.test(req.url()) &&
      (req.postDataJSON() as ExchangeBody | null)?.action?.type === type
  )

const fundedAccount = (page: Page) =>
  page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
    const body = route.request().postDataJSON() as { type?: string } | null
    if (body?.type !== 'clearinghouseState') return route.fallback()
    const summary = {
      accountValue: '500',
      totalNtlPos: '0',
      totalRawUsd: '500',
      totalMarginUsed: '0'
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        marginSummary: summary,
        crossMarginSummary: summary,
        crossMaintenanceMarginUsed: '0',
        withdrawable: '500',
        assetPositions: [],
        time: 1788941444138
      })
    })
  })

async function startChase(page: Page) {
  await fundedAccount(page)
  await installConnectedWallet(page)
  await installAgentApproval(page)
  await page.goto('/BTC')
  await expectWalletConnected(page)
  await expect(page.getByTestId('order-book-rows')).toBeVisible({ timeout: 15_000 })
  await page.getByTestId('advanced-order-trigger').click()
  await page.getByTestId('advanced-order-item-CHASE').click()
  await expect(page.getByTestId('chase-price')).toHaveText('79485')
  await page.getByLabel('Order size in BTC').fill('0.001')
  const req = page.waitForRequest(
    (r) =>
      /\/exchange$/.test(r.url()) &&
      (r.postDataJSON() as ExchangeBody | null)?.action?.type === 'order'
  )
  await page.getByTestId('preorder-submit').click()
  const order = ((await req).postDataJSON() as ExchangeBody).action.orders as Record<
    string,
    unknown
  >[]
  await expect(page.getByText('Chasing buy 0.001 BTC')).toBeVisible()
  return order[0]
}

test.describe('Chase', () => {
  test('starts with a post-only order one tick above the best bid, tagged with a cloid', async ({
    page
  }) => {
    const order = await startChase(page)
    expect(order).toMatchObject({
      a: 3,
      b: true,
      p: '79485',
      s: '0.001',
      r: false,
      t: { limit: { tif: 'Alo' } }
    })
    expect(order.c).toMatch(/^0x[0-9a-f]{32}$/)
  })

  test('re-prices with one modify addressed by cloid when someone bids above it', async ({
    page
  }) => {
    const order = await startChase(page)
    const modify = exchangeRequest(page, 'modify')
    // Another trader now bids 79487, above our 79485.
    pushWs(page, 'l2Book', {
      coin: 'BTC',
      time: Date.now(),
      levels: [
        [
          { px: '79487.0', sz: '0.5', n: 1 },
          { px: '79485.0', sz: '0.001', n: 1 },
          { px: '79484.0', sz: '0.25', n: 1 }
        ],
        [{ px: '79490.0', sz: '0.0017', n: 1 }]
      ]
    })
    const { action } = (await modify).postDataJSON() as ExchangeBody
    expect(action.oid).toBe(order.c)
    expect(action.order).toMatchObject({
      p: '79488',
      s: '0.001',
      t: { limit: { tif: 'Alo' } },
      c: order.c
    })
    // Never always-place: if the old order filled meanwhile, nothing new is placed.
    expect(action).not.toHaveProperty('a')
  })

  test('Terminate cancels the order by cloid and moves the chase to History', async ({ page }) => {
    const order = await startChase(page)
    await page.getByRole('radio', { name: /^(\(\d+\) )?Chase$/ }).click()
    const cancel = exchangeRequest(page, 'cancelByCloid')
    await page.getByTestId('chase-terminate').click()
    expect(((await cancel).postDataJSON() as ExchangeBody).action.cancels).toEqual([
      { asset: 3, cloid: order.c }
    ])
    await page.getByTestId('chase-orders').getByRole('radio', { name: 'History' }).click()
    await expect(page.getByTestId('chase-orders')).toContainText('Cancelled')
  })

  test('a reload ends the chase and History says the order was left resting', async ({ page }) => {
    await startChase(page)
    await page.reload()
    await expectWalletConnected(page)
    await page.getByRole('radio', { name: /^(\(\d+\) )?Chase$/ }).click()
    await page.getByTestId('chase-orders').getByRole('radio', { name: 'History' }).click()
    await expect(page.getByTestId('chase-orders')).toContainText('Stopped')
    await expect(page.getByTestId('chase-orders')).toContainText(
      'stays on the book as a limit order'
    )
  })
})
