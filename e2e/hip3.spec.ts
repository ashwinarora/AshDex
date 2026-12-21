import type { Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  test,
  type WsStub
} from './fixtures/withStubs'

/**
 * HIP-3 builder-deployed perps (PARITY_PLAN.md phase 3). The stub has one
 * dex, "xyz" (index 1), with xyz:XYZ100 and xyz:TSLA, so TSLA's exchange
 * asset id is 100000 + 1 × 10000 + 1 = 110001.
 */

type Sub = Parameters<WsStub>[0]
type ExchangeBody = { action: Record<string, unknown> & { type: string } }

const acceptDisclaimer = async (page: Page) => {
  await page.getByTestId('deployer-disclaimer-check').click()
  await page.getByTestId('deployer-disclaimer-confirm').click()
}

test.describe('HIP-3 markets', () => {
  test('the market list has a HIP-3 tab with dex badges, and opens the market', async ({
    page
  }) => {
    await page.goto('/BTC')
    await expect(page.getByTestId('order-book-rows')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('asset-selector-trigger').click()
    await page.getByTestId('market-tab-hip3').click()
    const row = page.getByTestId('market-row-xyz:TSLA')
    await expect(row).toContainText('TSLA-USDC')
    await expect(row).toContainText('20x')
    await expect(row).toContainText('xyz')
    await row.click()
    await expect(page).toHaveURL(/\/xyz:TSLA$/)
    await expect(page.getByTestId('deployer-disclaimer')).toBeVisible()
  })

  test('search finds HIP-3 markets by symbol and by dex', async ({ page }) => {
    await page.goto('/BTC')
    await expect(page.getByTestId('order-book-rows')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('asset-selector-trigger').click()
    await page.getByPlaceholder('Search for an asset').fill('xyz')
    await expect(page.getByTestId('market-row-xyz:TSLA')).toBeVisible()
    await expect(page.getByTestId('market-row-BTC')).toHaveCount(0)
  })

  test.describe('trading', () => {
    test.use({
      wsStub: {
        push: (sub: Sub) =>
          sub.type === 'activeAssetData' && sub.coin === 'xyz:TSLA'
            ? {
                user: sub.user,
                coin: 'xyz:TSLA',
                leverage: { type: 'cross', value: 1 },
                maxTradeSzs: ['1.0', '1.0'],
                availableToTrade: ['500.0', '500.0'],
                markPx: '409.0'
              }
            : null
      }
    })

    test('orders use the HIP-3 asset id and the market shows its deployer', async ({ page }) => {
      await installConnectedWallet(page)
      await installAgentApproval(page)
      await page.goto('/xyz:TSLA')
      await expectWalletConnected(page)
      await acceptDisclaimer(page)
      await expect(page.getByTestId('hip3-market-bar')).toContainText('Deployed by XYZ')
      await page.getByRole('radio', { name: 'Limit' }).click()
      await page.getByLabel('Order size in TSLA').fill('0.05')
      const req = page.waitForRequest(
        (r: Request) =>
          /\/exchange$/.test(r.url()) &&
          (r.postDataJSON() as ExchangeBody | null)?.action?.type === 'order'
      )
      await page.getByTestId('preorder-submit').click()
      const order = ((await req).postDataJSON() as ExchangeBody).action.orders as Record<
        string,
        unknown
      >[]
      expect(order[0].a).toBe(110001)
    })
  })

  test('a mistyped route resolves to the canonical coin', async ({ page }) => {
    await page.goto('/XYZ:tsla')
    await expect(page.getByTestId('asset-selector-trigger')).toContainText('TSLA')
    await expect(page.getByTestId('asset-selector-trigger')).toContainText('xyz')
  })
})
