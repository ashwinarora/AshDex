import { describe, expect, it } from 'vitest'
import { marketBoundPrice } from './price'

describe('marketBoundPrice', () => {
  it('moves the reference against the trader by the slippage', () => {
    // 45,636 × 1.08 = 49,286.88 → 5 sig figs → 49,287
    expect(
      marketBoundPrice({ referencePx: 45636, isBuy: true, slippagePct: 8, szDecimals: 5 })
    ).toBe('49287')
    // 45,636 × 0.92 = 41,985.12 → 41,985
    expect(
      marketBoundPrice({ referencePx: '45636', isBuy: false, slippagePct: 8, szDecimals: 5 })
    ).toBe('41985')
  })

  it('respects decimal limits for small-priced assets', () => {
    // perp, szDecimals 0 → up to 6 decimals, 5 sig figs: 0.0123456 × 1.01 = 0.012469...
    expect(
      marketBoundPrice({ referencePx: 0.0123456, isBuy: true, slippagePct: 1, szDecimals: 0 })
    ).toBe('0.012469')
    // spot allows 8 − szDecimals decimals
    expect(
      marketBoundPrice({
        referencePx: 0.00012345,
        isBuy: false,
        slippagePct: 0,
        szDecimals: 2,
        isSpot: true
      })
    ).toBe('0.000123')
  })

  it('returns empty when there is no usable reference price', () => {
    expect(
      marketBoundPrice({ referencePx: undefined, isBuy: true, slippagePct: 8, szDecimals: 2 })
    ).toBe('')
    expect(
      marketBoundPrice({ referencePx: 'NaN', isBuy: true, slippagePct: 8, szDecimals: 2 })
    ).toBe('')
    expect(
      marketBoundPrice({ referencePx: 1, isBuy: false, slippagePct: 100, szDecimals: 2 })
    ).toBe('')
  })
})
