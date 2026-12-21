import { describe, expect, it } from 'vitest'
import { formatRate, fundingRows } from './fundingCompare'

describe('fundingRows', () => {
  // Shape from live mainnet: CEX rates every 4 h, HL hourly.
  const [row] = fundingRows([
    [
      '0G',
      [
        ['BinPerp', { fundingRate: '0.00005', nextFundingTime: 1, fundingIntervalHours: 4 }],
        ['HlPerp', { fundingRate: '-0.0000612806', nextFundingTime: 1, fundingIntervalHours: 1 }],
        ['BybitPerp', { fundingRate: '0.0001', nextFundingTime: 1, fundingIntervalHours: 4 }]
      ]
    ]
  ])
  it('normalises every venue to a per-hour rate', () => {
    expect(row.hl).toBeCloseTo(-0.0000612806, 12)
    expect(row.binance).toBeCloseTo(0.0000125, 12)
    expect(row.bybit).toBeCloseTo(0.000025, 12)
  })
  it('picks the widest gap and the side to take on Hyperliquid', () => {
    expect(row.arb?.venue).toBe('Bybit')
    expect(row.arb?.longHl).toBe(true)
    expect(row.arb?.perHour).toBeCloseTo(0.000025 + 0.0000612806, 12)
  })
  it('handles venues that do not list the coin', () => {
    const [r] = fundingRows([
      [
        'XYZ',
        [
          ['HlPerp', { fundingRate: '0.0001', nextFundingTime: 1, fundingIntervalHours: 1 }],
          ['BinPerp', null]
        ]
      ]
    ])
    expect(r.binance).toBeNull()
    expect(r.arb).toBeNull()
  })
})

describe('formatRate', () => {
  it('shows per hour, per 8 h or annualised', () => {
    expect(formatRate(0.0000125, '1h')).toBe('0.0013%')
    expect(formatRate(0.0000125, '8h')).toBe('0.0100%')
    expect(formatRate(0.0000125, 'APR')).toBe('10.95%')
    expect(formatRate(null, 'APR')).toBe('--')
  })
})
