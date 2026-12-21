import { describe, expect, it } from 'vitest'
import { describeFill, groupFillsByOrder } from './fillAlert'

describe('describeFill', () => {
  it('names side, size, market and price', () => {
    expect(
      describeFill({ coin: 'BTC', side: 'B', sz: '0.01', px: '45000', dir: 'Open Long' }, 'BTC')
    ).toBe('Bought 0.01 BTC @ 45000 · Open Long')
  })
  it('omits the spot direction (just Buy/Sell)', () => {
    expect(describeFill({ coin: '@1', side: 'A', sz: '3', px: '1.5', dir: 'Sell' }, 'PURR')).toBe(
      'Sold 3 PURR @ 1.5'
    )
  })
})

describe('groupFillsByOrder', () => {
  it('sums size and averages price per order', () => {
    const out = groupFillsByOrder([
      { oid: 1, sz: '1', px: '100' },
      { oid: 1, sz: '3', px: '104' },
      { oid: 2, sz: '2', px: '50' }
    ])
    expect(out).toEqual([
      { oid: 1, sz: '4', px: '103' },
      { oid: 2, sz: '2', px: '50' }
    ])
  })
})
