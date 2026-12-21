import { describe, expect, it } from 'vitest'
import {
  barIndexAtOrBefore,
  extendLine,
  measureLabel,
  dragProblem,
  fillMarkers,
  formatPnl,
  orderLineSpec,
  rectFromCorners,
  snapToBar
} from './chartModel'

const bars = [100, 160, 220, 280]

describe('barIndexAtOrBefore', () => {
  it('finds the bar a time falls in', () => {
    expect(barIndexAtOrBefore(bars, 99)).toBe(-1)
    expect(barIndexAtOrBefore(bars, 100)).toBe(0)
    expect(barIndexAtOrBefore(bars, 219)).toBe(1)
    expect(barIndexAtOrBefore(bars, 10_000)).toBe(3)
  })
})

describe('fillMarkers', () => {
  it('groups fills per bar and side, ignores other coins and fills before history', () => {
    const out = fillMarkers(
      [
        { coin: 'BTC', side: 'B', sz: '0.1', time: 165_000 },
        { coin: 'BTC', side: 'B', sz: '0.2', time: 200_000 },
        { coin: 'BTC', side: 'A', sz: '0.3', time: 170_000 },
        { coin: 'ETH', side: 'B', sz: '1', time: 170_000 },
        { coin: 'BTC', side: 'B', sz: '1', time: 50_000 }
      ],
      'BTC',
      bars
    )
    expect(out).toEqual([
      { time: 160, side: 'B', count: 2, size: expect.closeTo(0.3, 10) },
      { time: 160, side: 'A', count: 1, size: 0.3 }
    ])
  })
})

describe('orderLineSpec', () => {
  const base = {
    oid: 1,
    sz: '0.01',
    limitPx: '45000',
    triggerPx: '0',
    isTrigger: false,
    reduceOnly: false
  }
  it('draws limits at the limit price, draggable', () => {
    expect(orderLineSpec({ ...base, side: 'B', orderType: 'Limit' })).toEqual({
      price: 45000,
      label: 'Buy 0.01',
      isBuy: true,
      dashed: false,
      drag: 'price'
    })
  })
  it('draws triggers at the trigger price and drags the trigger', () => {
    const spec = orderLineSpec({
      ...base,
      side: 'A',
      orderType: 'Take Profit Market',
      isTrigger: true,
      triggerPx: '50000'
    })
    expect(spec).toMatchObject({
      price: 50000,
      label: 'TP 0.01',
      dashed: true,
      drag: 'triggerPx',
      isBuy: false
    })
    expect(
      orderLineSpec({
        ...base,
        side: 'A',
        orderType: 'Stop Limit',
        isTrigger: true,
        triggerPx: '40000'
      }).label
    ).toBe('SL 0.01')
  })
  it('never drags trailing stops (modify cannot rebuild them)', () => {
    expect(
      orderLineSpec({
        ...base,
        side: 'A',
        orderType: 'Trailing Stop Market',
        isTrigger: true,
        triggerPx: '44000'
      })
    ).toMatchObject({ drag: null, label: 'Trail 0.01' })
  })
  it('never drags a whole-position TP/SL (its size reads 0; edit it from the position)', () => {
    expect(
      orderLineSpec({
        ...base,
        sz: '0.0',
        side: 'A',
        orderType: 'Take Profit Market',
        isTrigger: true,
        isPositionTpsl: true,
        triggerPx: '50000'
      })
    ).toMatchObject({ drag: null })
  })
})

describe('snapToBar / formatPnl', () => {
  it('snaps onto the loaded bars', () => {
    expect(snapToBar(bars, 250)).toBe(220)
    expect(snapToBar(bars, 10)).toBe(100)
    expect(snapToBar([], 10)).toBeNull()
  })
  it('signs PnL', () => {
    expect(formatPnl(1.234)).toBe('+$1.23')
    expect(formatPnl(-0.5)).toBe('-$0.50')
    expect(formatPnl(12345.6)).toBe('+$12,346')
  })
})

describe('dragProblem', () => {
  const order = {
    oid: 1,
    sz: '0.01',
    limitPx: '45000',
    triggerPx: '0',
    isTrigger: false,
    reduceOnly: false
  }
  const px = { midPx: 46000, markPx: 46000 }
  it('lets a buy limit move anywhere below the mid, not to or above it', () => {
    expect(dragProblem({ ...order, side: 'B', orderType: 'Limit' }, 'price', 44000, px)).toBeNull()
    expect(dragProblem({ ...order, side: 'B', orderType: 'Limit' }, 'price', 46000, px)).toMatch(
      /fill at once/
    )
    expect(dragProblem({ ...order, side: 'A', orderType: 'Limit' }, 'price', 45999, px)).toMatch(
      /fill at once/
    )
  })
  it('refuses a trigger dropped on its firing side', () => {
    const sl = {
      ...order,
      side: 'A' as const,
      orderType: 'Stop Market',
      isTrigger: true,
      triggerPx: '44000'
    }
    expect(dragProblem(sl, 'triggerPx', 45000, px)).toBeNull()
    expect(dragProblem(sl, 'triggerPx', 47000, px)).toMatch(/fire at once/)
    const tp = { ...sl, orderType: 'Take Profit Market' }
    expect(dragProblem(tp, 'triggerPx', 45000, px)).toMatch(/fire at once/)
    expect(dragProblem(tp, 'triggerPx', 48000, px)).toBeNull()
  })
})

describe('extendLine / measureLabel', () => {
  it('extends a line through two points', () => {
    expect(extendLine({ time: 0, price: 100 }, { time: 10, price: 110 }, 30)).toBe(130)
    expect(extendLine({ time: 5, price: 100 }, { time: 5, price: 120 }, 30)).toBe(120)
  })
  it('describes a move between two points', () => {
    expect(measureLabel({ time: 0, price: 47000 }, { time: 90_000, price: 48234.5 }, 25)).toBe(
      'Δ +1,234.5 (+2.63%) · 25 bars · 1d 1h'
    )
    expect(measureLabel({ time: 0, price: 2 }, { time: 600, price: 1.9 }, 2)).toBe(
      'Δ -0.10000 (-5.00%) · 2 bars · 10m'
    )
  })
})

describe('rectFromCorners', () => {
  it('spans the two corners whichever way they were clicked', () => {
    const box = { x: 10, y: 20, width: 30, height: 40 }
    expect(rectFromCorners({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual(box)
    expect(rectFromCorners({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual(box)
    expect(rectFromCorners({ x: 40, y: 20 }, { x: 10, y: 60 })).toEqual(box)
  })
  it('is null when a corner has no coordinate', () => {
    expect(rectFromCorners({ x: null, y: 20 }, { x: 40, y: 60 })).toBeNull()
    expect(rectFromCorners({ x: 10, y: 20 }, { x: 40, y: null })).toBeNull()
  })
})
