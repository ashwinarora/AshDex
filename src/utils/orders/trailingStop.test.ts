import { describe, expect, it } from 'vitest'
import {
  buildTrailingStopAction,
  formatRetracementPct,
  initialTrailingTrigger,
  validateTrailingStop
} from './trailingStop'

describe('buildTrailingStopAction', () => {
  it("matches Hyperliquid's 2% trailing close payload, in signing key order", () => {
    const action = buildTrailingStopAction({
      asset: 3,
      isBuy: false,
      size: '0.003',
      reduceOnly: true,
      retracement: { mode: 'pct', value: 2 },
      activationPx: null,
      szDecimals: 5
    })
    // Values from a captured Hyperliquid request. Key order is the one the
    // exchange hashes (the alphabetised JSON body signs for the wrong address).
    expect(JSON.stringify(action)).toBe(
      '{"type":"trailingStop","asset":3,"isBuy":false,"sz":"0.003","reduceOnly":true,"retracement":{"pct":"2.0000%"},"activationPx":null}'
    )
  })

  it('formats an absolute retracement and an activation price with price rules', () => {
    const action = buildTrailingStopAction({
      asset: 0,
      isBuy: true,
      size: '1',
      reduceOnly: false,
      retracement: { mode: 'px', value: 123.456789 },
      activationPx: 45678.91,
      szDecimals: 2
    })
    expect(action.retracement).toEqual({ px: '123.46' })
    expect(action.activationPx).toBe('45679')
  })
})

describe('formatRetracementPct', () => {
  it('always sends four decimals and a percent sign', () => {
    expect(formatRetracementPct(5)).toBe('5.0000%')
    expect(formatRetracementPct(0.25)).toBe('0.2500%')
  })
})

describe('initialTrailingTrigger', () => {
  it('trails below for sells and above for buys', () => {
    expect(
      initialTrailingTrigger({
        isBuy: false,
        referencePx: 100,
        retracement: { mode: 'pct', value: 2 }
      })
    ).toBe(98)
    expect(
      initialTrailingTrigger({
        isBuy: true,
        referencePx: 100,
        retracement: { mode: 'px', value: 5 }
      })
    ).toBe(105)
  })
})

describe('validateTrailingStop', () => {
  const ok = { retracement: { mode: 'pct', value: 2 } as const, size: 1, markPx: 100, isBuy: false }
  it('accepts sane input', () => {
    expect(validateTrailingStop(ok)).toBeNull()
  })
  it('rejects bad retracements', () => {
    expect(validateTrailingStop({ ...ok, retracement: { mode: 'pct', value: 0 } })).toMatch(
      /greater than 0/
    )
    expect(validateTrailingStop({ ...ok, retracement: { mode: 'pct', value: 100 } })).toMatch(
      /below 100/
    )
    expect(validateTrailingStop({ ...ok, retracement: { mode: 'px', value: 150 } })).toMatch(
      /smaller than/
    )
  })
  it('enforces the $10 minimum', () => {
    expect(validateTrailingStop({ ...ok, size: 0.05 })).toMatch(/\$10/)
  })
})
