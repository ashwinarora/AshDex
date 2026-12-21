import { describe, expect, it } from 'vitest'
import { bestExcludingOwn, chaseTarget, newCloid, onTick, priceTick } from './pricing'

const lv = (px: number, sz: number) => ({ px: String(px), sz: String(sz) })

describe('priceTick', () => {
  it('follows the 5-significant-figure and decimal rules', () => {
    expect(priceTick(45877, 5)).toBe(1) // BTC
    expect(priceTick(123456, 5)).toBe(1) // integers always valid
    expect(priceTick(1416.7, 4)).toBe(0.1) // ETH
    expect(priceTick(62.13, 2)).toBe(0.001)
    expect(priceTick(0.12345, 0)).toBe(0.00001)
    expect(priceTick(0.0012345, 0)).toBe(0.000001) // capped at 6 decimals on perps
    expect(priceTick(0.0012345, 0, true)).toBe(0.0000001) // spot allows 8 − szDecimals
  })
})

describe('onTick', () => {
  it('snaps without float noise', () => {
    expect(onTick(0.1 + 0.2, 0.1)).toBe(0.3)
    expect(onTick(45877.6, 1)).toBe(45878)
  })
})

describe('bestExcludingOwn', () => {
  it('skips a top level that is only our order', () => {
    expect(bestExcludingOwn([lv(100, 1), lv(99, 2)], { px: 100, sz: 1 })).toBe(99)
  })
  it('keeps a top level we share with others', () => {
    expect(bestExcludingOwn([lv(100, 3), lv(99, 2)], { px: 100, sz: 1 })).toBe(100)
  })
})

describe('chaseTarget', () => {
  const base = { tick: 1, startPx: null, maxDistance: null, own: null }

  it('rests one tick above the best bid when buying', () => {
    // The testnet capture: best bid 45876 → chase rested at 45877.
    expect(
      chaseTarget({ ...base, isBuy: true, bids: [lv(45876, 0.00002)], asks: [lv(45941, 1)] })
    ).toEqual({
      px: 45877,
      capped: false
    })
  })

  it('rests one tick below the best ask when selling', () => {
    expect(chaseTarget({ ...base, isBuy: false, bids: [lv(100, 1)], asks: [lv(110, 1)] })).toEqual({
      px: 109,
      capped: false
    })
  })

  it('joins the touch when the spread is one tick (never crosses)', () => {
    expect(chaseTarget({ ...base, isBuy: true, bids: [lv(100, 1)], asks: [lv(101, 1)] })?.px).toBe(
      100
    )
    expect(chaseTarget({ ...base, isBuy: false, bids: [lv(100, 1)], asks: [lv(101, 1)] })?.px).toBe(
      101
    )
  })

  it('does not chase itself: our own top bid is ignored', () => {
    const r = chaseTarget({
      ...base,
      isBuy: true,
      bids: [lv(105, 0.5), lv(100, 1)],
      asks: [lv(120, 1)],
      own: { px: 105, sz: 0.5 }
    })
    expect(r?.px).toBe(101)
  })

  it('re-prices when someone else bids above us', () => {
    const r = chaseTarget({
      ...base,
      isBuy: true,
      bids: [lv(45880, 0.0003), lv(45877, 0.00075)],
      asks: [lv(45941, 1)],
      own: { px: 45877, sz: 0.00075 }
    })
    expect(r?.px).toBe(45881)
  })

  it('stops at the max chase distance', () => {
    const r = chaseTarget({
      ...base,
      isBuy: true,
      bids: [lv(150, 1)],
      asks: [lv(200, 1)],
      startPx: 100,
      maxDistance: 20
    })
    expect(r).toEqual({ px: 120, capped: true })
  })

  it('works on a one-sided or empty book', () => {
    expect(chaseTarget({ ...base, isBuy: true, bids: [], asks: [lv(10, 1)] })?.px).toBe(9)
    expect(chaseTarget({ ...base, isBuy: false, bids: [lv(10, 1)], asks: [] })?.px).toBe(11)
    expect(chaseTarget({ ...base, isBuy: true, bids: [], asks: [] })).toBeNull()
  })
})

describe('newCloid', () => {
  it('is 16 random bytes in hex', () => {
    const a = newCloid()
    expect(a).toMatch(/^0x[0-9a-f]{32}$/)
    expect(newCloid()).not.toBe(a)
  })
})
