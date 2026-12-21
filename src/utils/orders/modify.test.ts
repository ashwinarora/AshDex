import { describe, expect, it } from 'vitest'
import {
  buildModifiedOrder,
  isEditableOrder,
  isEditableOrderType,
  editCrossesBook,
  triggerKindOf,
  validateModifiedOrder,
  type EditableOrder
} from './modify'

const limit: EditableOrder = {
  oid: 66634969082,
  side: 'B',
  limitPx: '30000.0',
  sz: '0.001',
  reduceOnly: false,
  orderType: 'Limit',
  tif: 'Gtc',
  isTrigger: false,
  triggerPx: '0.0',
  cloid: null
}
const perp = { kind: 'perp' as const, szDecimals: 5 }

describe('buildModifiedOrder', () => {
  it("matches Hyperliquid's own inline price edit (testnet capture)", () => {
    const wire = buildModifiedOrder({
      order: limit,
      assetId: 3,
      rules: perp,
      edits: { price: 31000 }
    })
    expect(wire).toEqual({
      a: 3,
      b: true,
      p: '31000',
      s: '0.001',
      r: false,
      t: { limit: { tif: 'Gtc' } }
    })
  })

  it('keeps the cloid and tif (a chase order stays ALO)', () => {
    const wire = buildModifiedOrder({
      order: { ...limit, tif: 'Alo', cloid: '0xabc' },
      assetId: 3,
      rules: perp,
      edits: { size: 0.0025 }
    })
    expect(wire.c).toBe('0xabc')
    expect(wire.t).toEqual({ limit: { tif: 'Alo' } })
    expect(wire.s).toBe('0.0025')
  })

  it('rounds size down to the lot size and price to 5 sig figs', () => {
    const wire = buildModifiedOrder({
      order: limit,
      assetId: 3,
      rules: perp,
      edits: { price: 30123.456, size: 0.0012399 }
    })
    expect(wire.p).toBe('30123')
    expect(wire.s).toBe('0.00123')
  })

  it('re-derives the hidden limit of a market trigger from the new trigger', () => {
    const wire = buildModifiedOrder({
      order: {
        ...limit,
        side: 'A',
        orderType: 'Stop Market',
        isTrigger: true,
        triggerPx: '44000',
        limitPx: '40480',
        reduceOnly: true,
        tif: null
      },
      assetId: 3,
      rules: perp,
      edits: { triggerPx: 43000 }
    })
    expect(wire.t).toEqual({ trigger: { isMarket: true, triggerPx: '43000', tpsl: 'sl' } })
    expect(wire.p).toBe('39560') // 43,000 × 0.92
  })

  it('keeps a limit trigger’s own limit price', () => {
    const wire = buildModifiedOrder({
      order: {
        ...limit,
        orderType: 'Take Profit Limit',
        isTrigger: true,
        triggerPx: '50000',
        limitPx: '49900',
        tif: null
      },
      assetId: 3,
      rules: perp,
      edits: { triggerPx: 51000 }
    })
    expect(wire.p).toBe('49900')
    expect(wire.t).toEqual({ trigger: { isMarket: false, triggerPx: '51000', tpsl: 'tp' } })
  })

  it('uses outcome price and size rules', () => {
    const wire = buildModifiedOrder({
      order: { ...limit, limitPx: '0.5', sz: '20' },
      assetId: 100_012_100,
      rules: { kind: 'outcome', szDecimals: 0 },
      edits: { price: 0.123456, size: 21.7 }
    })
    expect(wire.p).toBe('0.12346')
    expect(wire.s).toBe('21')
  })
})

describe('validateModifiedOrder', () => {
  it('enforces min notional on non-reduce-only limits', () => {
    const wire = buildModifiedOrder({
      order: limit,
      assetId: 3,
      rules: perp,
      edits: { size: 0.0001 }
    })
    expect(validateModifiedOrder(wire, perp)).toMatch(/\$10/)
  })
  it('lets reduce-only edits through below $10', () => {
    const wire = buildModifiedOrder({
      order: { ...limit, reduceOnly: true },
      assetId: 3,
      rules: perp,
      edits: { size: 0.0001 }
    })
    expect(validateModifiedOrder(wire, perp)).toBeNull()
  })
  it('rejects zero size', () => {
    const wire = buildModifiedOrder({ order: limit, assetId: 3, rules: perp, edits: { size: 0 } })
    expect(validateModifiedOrder(wire, perp)).toMatch(/Size/)
  })
})

describe('order type helpers', () => {
  it('knows which types can be modified', () => {
    expect(isEditableOrderType('Limit')).toBe(true)
    expect(isEditableOrderType('Stop Market')).toBe(true)
    expect(isEditableOrderType('Trailing Stop Market')).toBe(false)
    expect(isEditableOrderType('Twap Slice')).toBe(false)
  })
  it('maps order types to tp/sl', () => {
    expect(triggerKindOf('Take Profit Market')).toBe('tp')
    expect(triggerKindOf('Stop Limit')).toBe('sl')
  })
})

describe('isEditableOrder', () => {
  it('leaves whole-position TP/SL to the position row (the exchange reports its size as 0)', () => {
    expect(isEditableOrder({ orderType: 'Stop Market', isPositionTpsl: true })).toBe(false)
    expect(isEditableOrder({ orderType: 'Stop Market', isPositionTpsl: false })).toBe(true)
    expect(isEditableOrder({ orderType: 'Trailing Stop', isPositionTpsl: false })).toBe(false)
  })
})

describe('editCrossesBook', () => {
  const rules = { kind: 'perp' as const, szDecimals: 5 }
  const at = (price: number) =>
    buildModifiedOrder({ order: limit, assetId: 0, rules, edits: { price } })
  it('flags a limit buy edited to at or above the mid', () => {
    expect(editCrossesBook(at(44_000), 44_300)).toBe(false)
    expect(editCrossesBook(at(44_300), 44_300)).toBe(true)
    expect(editCrossesBook(at(46_000), 44_300)).toBe(true)
  })
  it('flags a limit sell edited to at or below the mid', () => {
    const sell = (price: number) =>
      buildModifiedOrder({ order: { ...limit, side: 'A' }, assetId: 0, rules, edits: { price } })
    expect(editCrossesBook(sell(45_000), 44_300)).toBe(false)
    expect(editCrossesBook(sell(43_000), 44_300)).toBe(true)
  })
  it('never for triggers, or without a mid', () => {
    const stop = buildModifiedOrder({
      order: { ...limit, orderType: 'Stop Market', isTrigger: true, triggerPx: '50000', tif: null },
      assetId: 0,
      rules,
      edits: { triggerPx: 51_000 }
    })
    expect(editCrossesBook(stop, 44_300)).toBe(false)
    expect(editCrossesBook(at(46_000), 0)).toBe(false)
  })
})
