import { describe, expect, it } from 'vitest'
import { estimateMarketFill } from './slippage'

const asks = [
  { px: '101', sz: '1' },
  { px: '102', sz: '2' },
  { px: '110', sz: '5' }
]
const bids = [
  { px: '99', sz: '1' },
  { px: '98', sz: '1' }
]

describe('estimateMarketFill', () => {
  it('fills inside the first level', () => {
    const r = estimateMarketFill({ levels: asks, size: 0.5, isBuy: true, referencePx: 100 })
    expect(r).toMatchObject({ filledSz: 0.5, avgPx: 101, complete: true })
    expect(r.slippagePct).toBeCloseTo(1, 10)
  })

  it('walks several levels and averages', () => {
    const r = estimateMarketFill({ levels: asks, size: 3, isBuy: true, referencePx: 100 })
    expect(r.avgPx).toBeCloseTo((101 + 2 * 102) / 3, 10)
    expect(r.complete).toBe(true)
  })

  it('stops at the slippage bound and reports a partial fill', () => {
    const r = estimateMarketFill({
      levels: asks,
      size: 5,
      isBuy: true,
      referencePx: 100,
      boundPx: 105
    })
    expect(r.filledSz).toBe(3)
    expect(r.complete).toBe(false)
  })

  it('handles sells against bids (slippage measured downwards)', () => {
    const r = estimateMarketFill({ levels: bids, size: 2, isBuy: false, referencePx: 100 })
    expect(r.avgPx).toBe(98.5)
    expect(r.slippagePct).toBeCloseTo(1.5, 10)
  })

  it('reports incomplete when the book runs out', () => {
    const r = estimateMarketFill({ levels: bids, size: 10, isBuy: false, referencePx: 100 })
    expect(r).toMatchObject({ filledSz: 2, complete: false })
  })

  it('returns an empty estimate for bad input', () => {
    expect(
      estimateMarketFill({ levels: asks, size: 0, isBuy: true, referencePx: 100 }).filledSz
    ).toBe(0)
    expect(
      estimateMarketFill({ levels: [], size: 1, isBuy: true, referencePx: 100 }).complete
    ).toBe(false)
    expect(
      estimateMarketFill({ levels: asks, size: 1, isBuy: true, referencePx: 0 }).filledSz
    ).toBe(0)
  })
})
