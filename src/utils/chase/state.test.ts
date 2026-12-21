import { describe, expect, it } from 'vitest'
import { applyFill, avgFillPx, endChase, percentComplete, remainingSize, type Chase } from './state'

const chase = (over: Partial<Chase> = {}): Chase => ({
  id: 'c1',
  account: '0x1',
  coin: 'BTC',
  assetId: 3,
  szDecimals: 5,
  isBuy: true,
  size: 0.003,
  reduceOnly: false,
  maxDistance: null,
  cloid: '0xc5cd37d3a1b66b154a4a0000000006c2',
  startPx: 45877,
  restingPx: 45877,
  oids: [101],
  filledSz: 0,
  filledNotional: 0,
  fillIds: [],
  status: 'active',
  createdAt: 0,
  ...over
})

describe('applyFill', () => {
  it('counts fills by cloid or by a known oid, once each', () => {
    let c = applyFill(chase(), {
      tid: 1,
      oid: 999,
      px: '45877',
      sz: '0.001',
      cloid: '0xc5cd37d3a1b66b154a4a0000000006c2'
    })
    c = applyFill(c, { tid: 2, oid: 101, px: '45880', sz: '0.001' })
    c = applyFill(c, { tid: 2, oid: 101, px: '45880', sz: '0.001' }) // replay
    c = applyFill(c, { tid: 3, oid: 555, px: '1', sz: '9' }) // someone else's
    expect(c.filledSz).toBeCloseTo(0.002, 12)
    expect(avgFillPx(c)).toBeCloseTo(45878.5, 8)
    expect(percentComplete(c)).toBeCloseTo(66.666, 2)
    expect(c.status).toBe('active')
  })

  it('finishes when the remainder rounds to zero', () => {
    const c = applyFill(chase({ filledSz: 0.002, filledNotional: 91754 }), {
      tid: 9,
      oid: 101,
      px: '45900',
      sz: '0.001'
    })
    expect(c.status).toBe('filled')
    expect(remainingSize(c)).toBe(0)
    expect(c.restingPx).toBeNull()
  })
})

describe('remainingSize', () => {
  it('stays on the lot grid', () => {
    expect(remainingSize(chase({ filledSz: 0.00133 }))).toBe(0.00167)
  })
})

describe('endChase', () => {
  it('ends a live chase once and leaves finished ones alone', () => {
    const ended = endChase(chase(), 'terminated', 'Tab closed')
    expect(ended).toMatchObject({ status: 'terminated', reason: 'Tab closed' })
    expect(endChase(ended, 'cancelled', 'x')).toBe(ended)
  })
})
