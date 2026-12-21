import { describe, expect, it } from 'vitest'
import { swapOrder, swapTokens } from './swap'

const meta = {
  tokens: [
    { name: 'USDC', index: 0, szDecimals: 8 },
    { name: 'USDT0', index: 268, szDecimals: 2 },
    { name: 'USDH', index: 360, szDecimals: 2 },
    { name: 'USDE', index: 235, szDecimals: 2 },
    { name: 'USDZZ', index: 1328, szDecimals: 2 }
  ],
  universe: [
    { name: '@166', tokens: [268, 0] },
    { name: '@230', tokens: [360, 0] },
    { name: '@150', tokens: [235, 0] },
    // Quoted in something other than USDC: not a swap route.
    { name: '@1201', tokens: [1328, 360] }
  ]
}

describe('swapTokens', () => {
  it('offers the known stablecoins that trade directly against USDC, USDT0 shown as USDT', () => {
    expect(swapTokens(meta)).toEqual([
      { label: 'USDT', token: 'USDT0', pair: '@166', szDecimals: 2 },
      { label: 'USDH', token: 'USDH', pair: '@230', szDecimals: 2 }
    ])
  })
  it('is empty without metadata', () => {
    expect(swapTokens(undefined)).toEqual([])
  })
})

describe('swapOrder', () => {
  it('USDC → token buys the USDC amount worth, bounded 1% over the mid', () => {
    expect(swapOrder({ sellUsdc: true, amount: 25, mid: 0.9995, szDecimals: 2 })).toEqual({
      isBuy: true,
      size: '25.01',
      limitPx: '1.0095',
      receive: 25.01
    })
  })
  it('token → USDC sells the amount, bounded 1% under the mid', () => {
    expect(swapOrder({ sellUsdc: false, amount: 12.345, mid: 1.0002, szDecimals: 2 })).toEqual({
      isBuy: false,
      size: '12.34',
      limitPx: '0.9902',
      receive: 12.34 * 1.0002
    })
  })
  it('nothing to send for zero, rounding to zero, or no price', () => {
    expect(swapOrder({ sellUsdc: true, amount: 0, mid: 1, szDecimals: 2 })).toBeNull()
    expect(swapOrder({ sellUsdc: false, amount: 0.004, mid: 1, szDecimals: 2 })).toBeNull()
    expect(swapOrder({ sellUsdc: true, amount: 10, mid: 0, szDecimals: 2 })).toBeNull()
  })
})
