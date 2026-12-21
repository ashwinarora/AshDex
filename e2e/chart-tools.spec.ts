import type { Locator, Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  test,
  type WsStub
} from './fixtures/withStubs'

/**
 * Chart tools (PARITY_PLAN.md phase 4): indicators in their own panes, chart
 * types, drawings, fill markers, the funding view and dragging an order line
 * to move the order. The stub serves 120 synthetic hourly BTC bars around the
 * 79,487 mid, and one BTC fill inside them.
 */

type Sub = Parameters<WsStub>[0]
type ExchangeBody = { action: Record<string, unknown> & { type: string } }

const chart = (page: Page) => page.getByTestId('lwc-chart')

const openChart = async (page: Page) => {
  await page.goto('/BTC')
  await expect(chart(page)).toHaveAttribute('data-bar-count', '120', { timeout: 15_000 })
}

/** The y offset (inside the chart) where the pointer turns into the drag cursor. */
const grabbableY = async (canvas: Locator) =>
  canvas.evaluate((el) => {
    const r = el.getBoundingClientRect()
    for (let y = 5; y < r.height; y++) {
      el.dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: r.left + r.width / 2,
          clientY: r.top + y
        })
      )
      if ((el as HTMLElement).style.cursor === 'ns-resize') return y
    }
    return null
  })

/**
 * Hover the order line with the real mouse and return its y. The chart can
 * still resize as the page settles (moving the line), so re-measure until a
 * real hover shows the drag cursor.
 */
const grabLine = async (page: Page) => {
  const box = (await chart(page).boundingBox())!
  const x = box.x + box.width / 2
  let y: number | null = null
  await expect
    .poll(async () => {
      y = await grabbableY(chart(page))
      if (y === null) return 'no line'
      await page.mouse.move(x, box.y + y)
      return chart(page).evaluate((el) => (el as HTMLElement).style.cursor)
    })
    .toBe('ns-resize')
  return { x, y: box.y + y!, box }
}

test.describe('Chart tools', () => {
  test('oscillators get their own pane and go away when removed', async ({ page }) => {
    await openChart(page)
    // The menu stays open while indicators are added and removed.
    await page.getByTestId('indicators-trigger').click()
    await page.getByTestId('indicator-add-rsi').click()
    await expect(chart(page)).toHaveAttribute('data-panes', '2')
    await page.getByTestId('indicator-add-ema').click()
    // An overlay shares the price pane.
    await expect(chart(page)).toHaveAttribute('data-panes', '2')
    await page.getByRole('button', { name: 'Remove RSI' }).click()
    await expect(chart(page)).toHaveAttribute('data-panes', '1')
  })

  test('indicators and chart type survive a reload', async ({ page }) => {
    await openChart(page)
    await page.getByTestId('chart-type-trigger').click()
    await page.getByTestId('chart-type-heikin').click()
    await page.getByTestId('indicators-trigger').click()
    await page.getByTestId('indicator-add-macd').click()
    await expect(chart(page)).toHaveAttribute('data-panes', '2')
    await page.reload()
    await expect(chart(page)).toHaveAttribute('data-bar-count', '120', { timeout: 15_000 })
    await expect(chart(page)).toHaveAttribute('data-panes', '2')
    await expect(page.getByTestId('chart-type-trigger')).toContainText('Heikin-Ashi')
  })

  test('a horizontal line and a quick two-click trend line are both placed', async ({ page }) => {
    await openChart(page)
    const box = (await chart(page).boundingBox())!
    await page.getByTestId('draw-hline').click()
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.3)
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')
    await page.getByTestId('draw-trend').click()
    // Two clicks well under lightweight-charts' 500 ms double-click window.
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5)
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.35)
    await expect(chart(page)).toHaveAttribute('data-drawings', '2')
    await page.getByTestId('draw-clear').click()
    await expect(chart(page)).toHaveAttribute('data-drawings', '0')
  })

  test('a rectangle is drawn from two corners, survives a reload and stays with its coin', async ({
    page
  }) => {
    await openChart(page)
    const box = (await chart(page).boundingBox())!
    const inside = {
      x: Math.round(box.x + box.width * 0.42),
      y: Math.round(box.y + box.height * 0.35),
      width: 12,
      height: 12
    }
    const look = async () => {
      // Keep the crosshair away from the sampled area.
      await page.mouse.move(box.x + 5, box.y + box.height - 5)
      return page.screenshot({ clip: inside })
    }
    const before = await look()
    await page.getByTestId('draw-rect').click()
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.25)
    await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45)
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')
    // The area between the corners is filled.
    await expect.poll(async () => (await look()).equals(before)).toBe(false)
    // A new chart type replaces the main series; the rectangle moves with it.
    await page.getByTestId('chart-type-trigger').click()
    await page.getByTestId('chart-type-line').click()
    await expect(page.getByTestId('chart-type-trigger')).toContainText('Line')
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')
    const lineBefore = await look()
    await page.getByTestId('draw-clear').click()
    await expect.poll(async () => (await look()).equals(lineBefore)).toBe(false)
    const lineEmpty = await look()
    await page.getByTestId('draw-rect').click()
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.25)
    await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45)
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')
    await expect.poll(async () => (await look()).equals(lineBefore)).toBe(true)

    await page.reload()
    await expect(chart(page)).toHaveAttribute('data-bar-count', '120', { timeout: 15_000 })
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')

    await page.goto('/ETH')
    await expect(chart(page)).toHaveAttribute('data-drawings', '0', { timeout: 15_000 })
    await page.goto('/BTC')
    await expect(chart(page)).toHaveAttribute('data-bar-count', '120', { timeout: 15_000 })
    await expect(chart(page)).toHaveAttribute('data-drawings', '1')
    await page.getByTestId('draw-clear').click()
    await expect(chart(page)).toHaveAttribute('data-drawings', '0')
    await expect.poll(async () => (await look()).equals(lineEmpty)).toBe(true)
  })

  test('the funding view shows the history with average and APR', async ({ page }) => {
    await openChart(page)
    await page.getByTestId('chart-view-funding').click()
    // 48 hours, every fifth one negative: avg = 0.0000125 × (38 − 10) / 48.
    await expect(page.getByTestId('funding-chart')).toContainText('Avg 0.0007%')
    await expect(page.getByTestId('funding-chart')).toContainText('APR 6.39%')
    await page.getByTestId('chart-view-chart').click()
    await expect(chart(page)).toHaveAttribute('data-bar-count', '120', { timeout: 15_000 })
  })

  test.describe('with an account', () => {
    test.use({
      wsStub: {
        push: (sub: Sub) =>
          sub.type === 'openOrders'
            ? {
                user: sub.user,
                dex: sub.dex ?? '',
                orders: [
                  {
                    coin: 'BTC',
                    side: 'B',
                    limitPx: '78800.0',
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
                    cloid: null
                  }
                ]
              }
            : null
      }
    })

    test('your fills show as markers and the Fills toggle hides them', async ({ page }) => {
      await installConnectedWallet(page)
      await openChart(page)
      await expectWalletConnected(page)
      await expect(chart(page)).toHaveAttribute('data-fill-markers', '1')
      await page.getByTestId('toggle-fills').click()
      await expect(chart(page)).toHaveAttribute('data-fill-markers', '0')
    })

    test('dragging an order line down sends modify at the new price', async ({ page }) => {
      await installConnectedWallet(page)
      await installAgentApproval(page)
      await openChart(page)
      await expectWalletConnected(page)
      await expect(chart(page)).toHaveAttribute('data-order-lines', '1')
      const { x, y } = await grabLine(page)
      const req = page.waitForRequest(
        (r: Request) =>
          /\/exchange$/.test(r.url()) &&
          (r.postDataJSON() as ExchangeBody | null)?.action?.type === 'modify'
      )
      await page.mouse.down()
      await page.mouse.move(x, y + 20, { steps: 5 })
      await page.mouse.move(x, y + 40, { steps: 5 })
      await page.mouse.up()
      const action = ((await req).postDataJSON() as ExchangeBody).action
      expect(action.oid).toBe(77)
      const order = action.order as { a: number; b: boolean; p: string; s: string }
      // BTC is asset 3 in the stub's testnet meta.
      expect(order).toMatchObject({ a: 3, b: true, s: '0.001' })
      expect(Number(order.p)).toBeLessThan(78800)
      // Not crossing, so no always-place flag.
      expect(action.a).toBeUndefined()
    })

    test('dragging a buy line above the market is refused', async ({ page }) => {
      await installConnectedWallet(page)
      await installAgentApproval(page)
      let modifySent = false
      page.on('request', (r) => {
        if (
          /\/exchange$/.test(r.url()) &&
          (r.postDataJSON() as ExchangeBody | null)?.action?.type === 'modify'
        ) {
          modifySent = true
        }
      })
      await openChart(page)
      await expectWalletConnected(page)
      await expect(chart(page)).toHaveAttribute('data-order-lines', '1')
      const { x, box } = await grabLine(page)
      await page.mouse.down()
      await page.mouse.move(x, box.y + 10, { steps: 10 })
      await page.mouse.up()
      await expect(page.getByText('That price is past the market')).toBeVisible()
      expect(modifySent).toBe(false)
    })
  })
})

test.describe('time zone label', () => {
  // The server renders in its own zone (UTC on Railway). Newfoundland is never
  // the server's zone, so a label computed during render would mismatch.
  test.use({ timezoneId: 'America/St_Johns' })
  test('a viewer in another time zone than the server hydrates cleanly', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await openChart(page)
    await expect(page.getByTestId('chart-timezone')).toHaveText('UTC-3:30')
    expect(errors.filter((e) => /hydrat|#418|#423|#425/i.test(e))).toEqual([])
  })

  test('saved chart settings (UTC, line, RSI) hydrate cleanly too', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'chart-tools',
        JSON.stringify({
          state: {
            view: 'chart',
            chartType: 'line',
            indicators: [{ id: 'rsi-1', type: 'rsi', period: 14 }],
            scale: 'log',
            timezone: 'utc',
            drawings: {}
          },
          version: 0
        })
      )
    )
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await openChart(page)
    await expect(page.getByTestId('chart-timezone')).toHaveText('UTC')
    expect(errors.filter((e) => /hydrat|#418|#423|#425/i.test(e))).toEqual([])
  })
})
