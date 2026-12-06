import { describe, expect, it } from 'vitest'
import { buildScaleOrders, scaleLegs, validateScaleOrders } from './scale'

describe('scaleLegs', () => {
  it('spaces prices evenly and spends the whole USD amount', () => {
    const legs = scaleLegs({ totalUsd: 300, startPrice: 100, endPrice: 120, count: 3, skew: 1 })
    expect(legs.map((l) => l.price)).toEqual([100, 110, 120])
    const usd = legs.reduce((s, l) => s + l.price * l.size, 0)
    expect(usd).toBeCloseTo(300, 9)
    // skew 1 = equal sizes
    expect(legs[0].size).toBeCloseTo(legs[2].size, 9)
  })

  it('makes the last leg `skew` times the first', () => {
    const legs = scaleLegs({ totalUsd: 1000, startPrice: 1, endPrice: 2, count: 5, skew: 3 })
    expect(legs[4].size / legs[0].size).toBeCloseTo(3, 9)
  })

  it('handles a single order and bad input', () => {
    expect(scaleLegs({ totalUsd: 50, startPrice: 10, endPrice: 20, count: 1, skew: 1 })).toEqual([
      { price: 10, size: 5 }
    ])
    expect(scaleLegs({ totalUsd: 0, startPrice: 10, endPrice: 20, count: 3, skew: 1 })).toEqual([])
  })
})

describe('buildScaleOrders', () => {
  it('keeps sub-dollar prices instead of rounding them to integers (regression)', () => {
    const legs = scaleLegs({
      totalUsd: 60,
      startPrice: 0.1234,
      endPrice: 0.1334,
      count: 3,
      skew: 1
    })
    const orders = buildScaleOrders({
      legs,
      assetId: 7,
      isBuy: true,
      reduceOnly: false,
      tif: 'Gtc',
      szDecimals: 0,
      isSpot: false
    })
    expect(orders.map((o) => o.p)).toEqual(['0.1234', '0.1284', '0.1334'])
    expect(orders.every((o) => Number.isInteger(Number(o.s)))).toBe(true)
  })

  it('carries reduce-only and the chosen TIF on every leg', () => {
    const orders = buildScaleOrders({
      legs: [{ price: 45000, size: 0.00123456 }],
      assetId: 3,
      isBuy: false,
      reduceOnly: true,
      tif: 'Alo',
      szDecimals: 5,
      isSpot: false
    })
    expect(orders[0]).toEqual({
      a: 3,
      b: false,
      p: '45000',
      s: '0.00123',
      r: true,
      t: { limit: { tif: 'Alo' } }
    })
  })
})

describe('validateScaleOrders', () => {
  const leg = { a: 0, b: true, p: '10', s: '2', r: false, t: { limit: { tif: 'Gtc' as const } } }
  it('requires each leg to be worth $10 unless reduce-only', () => {
    expect(validateScaleOrders([leg], 1)).toBeNull()
    expect(validateScaleOrders([{ ...leg, s: '0.5' }], 1)).toMatch(/\$10/)
    expect(validateScaleOrders([{ ...leg, s: '0.5', r: true }], 1)).toBeNull()
  })
  it('notices legs that rounded away', () => {
    expect(validateScaleOrders([leg], 3)).toMatch(/round to zero/)
    expect(validateScaleOrders([], 10)).toMatch(/rounds to zero/)
  })
})
