import { describe, expect, it } from 'vitest'
import {
  formatOpenOrderPrice,
  formatTriggerCondition,
  openOrderValue,
  positionTpsl
} from './display'

// Shape captured from frontendOpenOrders on testnet (2026-12-06).
const trailing = {
  orderType: 'Trailing Stop Market',
  isTrigger: true,
  triggerPx: '44447.9',
  triggerCondition: 'Activation immediate, retracement 2%, best 45355',
  limitPx: '40004.0',
  sz: '0.003'
}

describe('formatTriggerCondition', () => {
  it('shows live trigger and retracement for trailing stops', () => {
    expect(formatTriggerCondition(trailing)).toBe('Trigger: 44447.9 / Retracement: 2%')
  })
  it('mentions a pending activation price', () => {
    expect(
      // Exact text from frontendOpenOrders for an absolute 500 USDC retracement.
      formatTriggerCondition({
        ...trailing,
        triggerPx: '0.0',
        triggerCondition: 'Activation above 47000, retracement 500, best waiting'
      })
    ).toBe('Trigger: -- / Retracement: 500 USDC / Activates above 47000')
  })
  it('passes other trigger text through', () => {
    expect(
      formatTriggerCondition({
        ...trailing,
        orderType: 'Stop Market',
        triggerCondition: 'Price below 44000'
      })
    ).toBe('Price below 44000')
  })
})

describe('price and value', () => {
  it('prices market triggers as Market and values them at the trigger', () => {
    expect(formatOpenOrderPrice(trailing)).toBe('Market')
    expect(openOrderValue(trailing)).toBeCloseTo(0.003 * 44447.9, 8)
  })
  it('uses the limit for plain limits', () => {
    const limit = {
      ...trailing,
      orderType: 'Limit',
      isTrigger: false,
      triggerPx: '0',
      limitPx: '100',
      sz: '2'
    }
    expect(formatOpenOrderPrice(limit)).toBe('100')
    expect(openOrderValue(limit)).toBe(200)
  })
})

describe('positionTpsl', () => {
  const base = { coin: 'BTC', isTrigger: true, reduceOnly: true }
  it('finds the TP and SL for the coin and ignores other orders', () => {
    const orders = [
      { ...base, orderType: 'Take Profit Market', triggerPx: '61000' },
      { ...base, orderType: 'Stop Market', triggerPx: '40000' },
      { ...base, orderType: 'Trailing Stop Market', triggerPx: '44000' },
      { ...base, coin: 'ETH', orderType: 'Stop Market', triggerPx: '1000' },
      { ...base, orderType: 'Limit', isTrigger: false, triggerPx: '0' }
    ]
    expect(positionTpsl(orders, 'BTC')).toEqual({ tp: '61000', sl: '40000', extra: 0 })
  })
  it('counts extra protective orders beyond the first of each kind', () => {
    const orders = [
      { ...base, orderType: 'Stop Limit', triggerPx: '40000' },
      { ...base, orderType: 'Stop Market', triggerPx: '39000' }
    ]
    expect(positionTpsl(orders, 'BTC')).toEqual({ tp: null, sl: '40000', extra: 1 })
  })
})
