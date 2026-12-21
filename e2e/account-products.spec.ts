import type { Page, Request } from '@playwright/test'
import {
  expect,
  expectWalletConnected,
  installAgentApproval,
  installConnectedWallet,
  test
} from './fixtures/withStubs'

/**
 * Account products (PARITY_PLAN.md phase 5): Earn, Vaults, Staking and the
 * Account tabs, against small inline fixtures. Shapes copied from live testnet.
 */

type ExchangeBody = { action: Record<string, unknown> & { type: string } }
const USER_STUB = '0x1111111111111111111111111111111111111111'
const HLP = '0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0'
const VALIDATOR = '0x3c83a5cae32a05e88ca6a0350edb540194851a76'

const INFO: Record<string, unknown> = {
  allBorrowLendReserveStates: [
    [
      0,
      {
        borrowYearlyRate: '0.05',
        supplyYearlyRate: '0.0021575669',
        balance: '1',
        utilization: '0.0479',
        oraclePx: '1.0',
        ltv: '0.0',
        totalSupplied: '5392520.3',
        totalBorrowed: '258549.4'
      }
    ],
    [
      1,
      {
        borrowYearlyRate: '0.05',
        supplyYearlyRate: '0.0',
        balance: '1',
        utilization: '0.0',
        oraclePx: '4.5',
        ltv: '0.5',
        totalSupplied: '11257',
        totalBorrowed: '0'
      }
    ]
  ],
  borrowLendUserState: { tokenToState: [], health: 'healthy', healthFactor: null },
  userVaultEquities: [{ vaultAddress: HLP, equity: '10.0', lockedUntilTimestamp: 4102444800000 }],
  vaultDetails: {
    name: 'Hyperliquidity Provider (HLP)',
    vaultAddress: HLP,
    leader: '0xcccccccccccccccccccccccccccccccccccccccc',
    description: 'Protocol vault.',
    portfolio: [
      [
        'day',
        {
          accountValueHistory: [
            [1788940800000, '100'],
            [1788944400000, '110']
          ],
          pnlHistory: [
            [1788940800000, '0'],
            [1788944400000, '10']
          ],
          vlm: '0'
        }
      ],
      ['week', { accountValueHistory: [], pnlHistory: [], vlm: '0' }],
      [
        'month',
        {
          accountValueHistory: [
            [1788940800000, '100'],
            [1788944400000, '110']
          ],
          pnlHistory: [],
          vlm: '0'
        }
      ],
      ['allTime', { accountValueHistory: [], pnlHistory: [], vlm: '0' }]
    ],
    apr: 0.087,
    followerState: {
      user: USER_STUB,
      vaultEquity: '10.0',
      pnl: '0',
      allTimePnl: '0',
      daysFollowing: 0,
      vaultEntryTime: 1,
      lockupUntil: 4102444800000
    },
    leaderFraction: 0,
    leaderCommission: 0,
    followers: [],
    maxDistributable: 0,
    maxWithdrawable: 10,
    isClosed: false,
    relationship: { type: 'parent', data: { childAddresses: [] } },
    allowDeposits: true,
    alwaysCloseOnWithdraw: false
  },
  validatorSummaries: [
    {
      validator: VALIDATOR,
      signer: VALIDATOR,
      name: 'Test',
      description: '',
      nRecentBlocks: 1,
      stake: 511707922230000,
      isJailed: false,
      unjailableAfter: null,
      isActive: true,
      commission: '0.0',
      stats: [['week', { uptimeFraction: '1.0', predictedApr: '0.037', nSamples: 1 }]]
    }
  ],
  delegatorSummary: {
    delegated: '0.0',
    undelegated: '0.5',
    totalPendingWithdrawal: '0.0',
    nPendingWithdrawals: 0
  },
  delegations: [],
  extraAgents: [
    {
      name: 'ashdex_agent',
      address: '0xdb2213702277c3b5d765442de8010fdf548a705e',
      validUntil: 1804331438482
    }
  ],
  subAccounts: null,
  referral: {
    referredBy: { referrer: '0x702cf0a47560074da1e25325b783f0d58e539373', code: 'ASHDEX' },
    cumVlm: '7030.88',
    unclaimedRewards: '0.0',
    claimedRewards: '0.0',
    builderRewards: '0.0',
    referrerState: { stage: 'needToTrade', data: { required: '2969.12' } },
    rewardHistory: []
  }
}

const VAULT_FEED = [
  {
    apr: 0.087,
    pnls: [['month', ['0', '1', '2']]],
    summary: {
      name: 'Hyperliquidity Provider (HLP)',
      vaultAddress: HLP,
      leader: '0xcccc',
      tvl: '127409813.8',
      isClosed: false,
      relationship: { type: 'parent' },
      createTimeMillis: 1
    }
  },
  {
    apr: 0,
    pnls: [['month', ['0', '0']]],
    summary: {
      name: 'HLP Strategy A',
      vaultAddress: '0x' + '2'.repeat(40),
      leader: '0xcccc',
      tvl: '1',
      isClosed: false,
      relationship: { type: 'child' },
      createTimeMillis: 1
    }
  },
  {
    apr: -0.05,
    pnls: [['month', ['3', '1']]],
    summary: {
      name: 'copytradoorrrr',
      vaultAddress: '0x' + '3'.repeat(40),
      leader: '0xdddd',
      tvl: '52900',
      isClosed: false,
      relationship: { type: 'normal' },
      createTimeMillis: 1
    }
  }
]

/** Serve the product endpoints from INFO; everything else falls through to the stubs. */
const installProducts = (page: Page) =>
  Promise.all([
    page.route(/api\.hyperliquid(-testnet)?\.xyz\/info/, async (route) => {
      const type = (route.request().postDataJSON() as { type?: string } | null)?.type
      if (!type || !(type in INFO)) return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(INFO[type])
      })
    }),
    page.route(/stats-data\.hyperliquid\.xyz\/\w+\/vaults/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(VAULT_FEED)
      })
    )
  ])

const exchange = (page: Page, type: string) =>
  page.waitForRequest(
    (r: Request) =>
      /\/exchange$/.test(r.url()) &&
      (r.postDataJSON() as ExchangeBody | null)?.action?.type === type
  )

async function open(page: Page, path: string) {
  await installProducts(page)
  await installConnectedWallet(page)
  await installAgentApproval(page)
  await page.goto(path)
  await expectWalletConnected(page)
}

test.describe('Earn', () => {
  test('lists supply and borrow markets and refuses supplies of $1 or less', async ({ page }) => {
    await open(page, '/earn')
    await expect(page.getByTestId('earn-supply-table')).toContainText('PURR')
    await expect(page.getByTestId('earn-borrow-table')).toContainText('USDC')
    // PURR is collateral (LTV 50%), so it is not borrowable.
    await expect(page.getByTestId('earn-borrow-table')).not.toContainText('PURR')
    await page.getByTestId('earn-supply-USDC').click()
    await page.getByTestId('earn-amount').fill('1')
    await expect(page.getByTestId('earn-dialog')).toContainText('The minimum is just over $1')
    await expect(page.getByTestId('earn-submit')).toBeDisabled()
  })

  test('supply sends borrowLend with the typed amount', async ({ page }) => {
    await open(page, '/earn')
    await page.getByTestId('earn-supply-USDC').click()
    await page.getByTestId('earn-amount').fill('2.5')
    const req = exchange(page, 'borrowLend')
    await page.getByTestId('earn-submit').click()
    expect((await req).postDataJSON().action).toMatchObject({
      type: 'borrowLend',
      operation: 'supply',
      token: 0,
      amount: '2.5'
    })
  })
})

test.describe('Vaults', () => {
  test('lists protocol and user vaults, hiding strategy children', async ({ page }) => {
    await open(page, '/vaults')
    await expect(page.getByTestId('vaults-protocol')).toContainText('Hyperliquidity Provider (HLP)')
    await expect(page.getByTestId('vaults-protocol')).toContainText('$10.00')
    await expect(page.getByTestId('vaults-user')).toContainText('copytradoorrrr')
    await expect(page.getByText('HLP Strategy A')).toHaveCount(0)
  })

  test('a deposit sends vaultTransfer in whole micro-dollars; a locked withdrawal is refused', async ({
    page
  }) => {
    await open(page, `/vaults/${HLP}`)
    await expect(page.getByTestId('vault-detail')).toContainText('Locked until')
    await page.getByTestId('vault-withdraw').click()
    await page.getByTestId('vault-amount').fill('5')
    await expect(page.getByTestId('vault-transfer-dialog')).toContainText('Locked until')
    await expect(page.getByTestId('vault-submit')).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.getByTestId('vault-deposit').click()
    await page.getByTestId('vault-amount').fill('12.5')
    const req = exchange(page, 'vaultTransfer')
    await page.getByTestId('vault-submit').click()
    expect((await req).postDataJSON().action).toMatchObject({
      vaultAddress: HLP,
      isDeposit: true,
      usd: 12_500_000
    })
  })
})

test.describe('Staking', () => {
  test('shows validators and your undelegated HYPE', async ({ page }) => {
    await open(page, '/staking')
    await expect(page.getByTestId('staking-validators')).toContainText('Test')
    await expect(page.getByTestId('staking-validators')).toContainText('3.70%')
    await expect(page.getByTestId('staking-undelegated')).toHaveText('0.5 HYPE')
  })
})

test.describe('Account', () => {
  test('referrals, sub-account volume gate, API wallets and fee tiers', async ({ page }) => {
    await open(page, '/account?tab=referrals')
    await expect(page.getByTestId('referral-need-to-trade')).toContainText('$2,969.12')
    await page.getByTestId('account-tab-sub-accounts').click()
    await expect(page.getByTestId('sub-volume-needed')).toContainText('$100,000')
    await page.getByTestId('sub-name').fill('bot')
    await expect(page.getByTestId('sub-create')).toBeDisabled()
    await page.getByTestId('account-tab-api').click()
    await expect(page.getByTestId('api-wallets')).toContainText('ashdex_agent')
    await page.getByTestId('api-name').fill('ashdex_agent')
    await expect(page.getByTestId('api-wallets')).toContainText(
      'An API wallet with that name already exists'
    )
  })
})
