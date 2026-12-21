import { describe, expect, it } from 'vitest'
import { firesImmediately, isPriceDraft, triggerDirection } from './trigger'

describe('triggerDirection', () => {
  it('matches Hyperliquid tp/sl semantics for both sides', () => {
    expect(triggerDirection(false, 'sl')).toBe('below') // stop on a long
    expect(triggerDirection(false, 'tp')).toBe('above') // take profit on a long
    expect(triggerDirection(true, 'sl')).toBe('above') // stop on a short / breakout buy
    expect(triggerDirection(true, 'tp')).toBe('below') // take profit on a short
  })
})

describe('firesImmediately', () => {
  it('flags a sell stop placed above the mark', () => {
    expect(firesImmediately({ isBuy: false, kind: 'sl', triggerPx: 110, markPx: 100 })).toBe(true)
    expect(firesImmediately({ isBuy: false, kind: 'sl', triggerPx: 90, markPx: 100 })).toBe(false)
  })
  it('flags a buy take-profit placed above the mark', () => {
    expect(firesImmediately({ isBuy: true, kind: 'tp', triggerPx: 110, markPx: 100 })).toBe(true)
  })
  it('ignores missing prices', () => {
    expect(firesImmediately({ isBuy: true, kind: 'sl', triggerPx: 0, markPx: 100 })).toBe(false)
    expect(firesImmediately({ isBuy: true, kind: 'sl', triggerPx: 10, markPx: NaN })).toBe(false)
  })
})

describe('isPriceDraft', () => {
  it('accepts partial decimals and rejects junk', () => {
    for (const ok of ['', '0', '0.', '.5', '12.30']) expect(isPriceDraft(ok)).toBe(true)
    for (const bad of ['-1', '1e5', '1.2.3', 'abc', '1,000']) expect(isPriceDraft(bad)).toBe(false)
  })
})
