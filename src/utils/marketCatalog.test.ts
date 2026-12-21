import { describe, expect, it } from 'vitest'
import { categoryOf, filterMarketRows, perpRows, type MarketRow } from './marketCatalog'

const universe = [
  { name: 'BTC', szDecimals: 5, maxLeverage: 40, marginTableId: 1, dex: '', collateralToken: 0 },
  {
    name: 'xyz:TSLA',
    szDecimals: 2,
    maxLeverage: 20,
    marginTableId: 2,
    dex: 'xyz',
    collateralToken: 0
  },
  {
    name: 'mkts:TSLA',
    szDecimals: 2,
    maxLeverage: 12,
    marginTableId: 3,
    dex: 'mkts',
    collateralToken: 360
  },
  {
    name: 'OLD',
    szDecimals: 0,
    maxLeverage: 3,
    marginTableId: 1,
    dex: '',
    isDelisted: true as const
  }
]
const ctxs = [
  {
    midPx: '44000',
    prevDayPx: '40000',
    dayNtlVlm: '5000000',
    openInterest: '100',
    funding: '0.0000125'
  },
  { midPx: '409', prevDayPx: '410', dayNtlVlm: '6000000', openInterest: '1000', funding: '0.0001' },
  { midPx: null, markPx: '0', prevDayPx: '0', dayNtlVlm: '0', openInterest: '0', funding: '0' },
  undefined
]
const rows = perpRows(universe, ctxs, new Map([['xyz:TSLA', 'stocks']]), (t) =>
  t === 0 ? 'USDC' : 'USDH'
)

describe('perpRows', () => {
  it('builds display rows for main and HIP-3 perps, skipping delisted', () => {
    expect(rows.map((r) => [r.coin, r.base, r.quote, r.dex, r.href, r.category])).toEqual([
      ['BTC', 'BTC', 'USDC', '', '/BTC', 'crypto'],
      ['xyz:TSLA', 'TSLA', 'USDC', 'xyz', '/xyz:TSLA', 'tradfi'],
      ['mkts:TSLA', 'TSLA', 'USDH', 'mkts', '/mkts:TSLA', 'crypto']
    ])
    expect(rows[0].change24hPct).toBeCloseTo(10, 9)
    expect(rows[0].funding8h).toBeCloseTo(0.0001, 12)
    expect(rows[0].openInterest).toBe(4_400_000)
  })
})

describe('filterMarketRows', () => {
  const base = { tab: 'all' as const, search: '', strict: false, favorites: new Set<string>() }

  it('Strict hides dead markets (no volume, no open interest)', () => {
    expect(filterMarketRows(rows, { ...base, strict: true }).map((r) => r.coin)).toEqual([
      'BTC',
      'xyz:TSLA'
    ])
    expect(filterMarketRows(rows, base)).toHaveLength(3)
  })

  it('searches base, pair and dex, exact symbol first', () => {
    expect(filterMarketRows(rows, { ...base, search: 'tsla' }).map((r) => r.coin)).toEqual([
      'xyz:TSLA',
      'mkts:TSLA'
    ])
    expect(filterMarketRows(rows, { ...base, search: 'xyz' }).map((r) => r.coin)).toEqual([
      'xyz:TSLA'
    ])
  })

  it('splits by tab', () => {
    expect(filterMarketRows(rows, { ...base, tab: 'hip3' }).map((r) => r.coin)).toEqual([
      'xyz:TSLA',
      'mkts:TSLA'
    ])
    expect(filterMarketRows(rows, { ...base, tab: 'tradfi' }).map((r) => r.coin)).toEqual([
      'xyz:TSLA'
    ])
    expect(
      filterMarketRows(rows, { ...base, tab: 'favorites', favorites: new Set(['BTC']) }).map(
        (r) => r.coin
      )
    ).toEqual(['BTC'])
    const spot: MarketRow = { ...rows[0], coin: '@107', kind: 'spot', href: '/spot/HYPE' }
    expect(filterMarketRows([...rows, spot], { ...base, tab: 'spot' }).map((r) => r.coin)).toEqual([
      '@107'
    ])
  })

  it('Trending ranks movers with real volume', () => {
    expect(filterMarketRows(rows, { ...base, tab: 'trending' }).map((r) => r.coin)).toEqual([
      'BTC',
      'xyz:TSLA'
    ])
  })
})

describe('categoryOf', () => {
  it('maps free-text deployer labels', () => {
    expect(categoryOf('Equities')).toBe('tradfi')
    expect(categoryOf('FX')).toBe('tradfi')
    expect(categoryOf('Crypto')).toBe('crypto')
    expect(categoryOf(undefined)).toBe('crypto')
  })
})
