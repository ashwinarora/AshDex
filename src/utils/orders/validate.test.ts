import { describe, expect, it } from 'vitest'
import { cleanExchangeMessage, orderProblem } from './validate'

describe('orderProblem', () => {
  const base = { size: '0.001', price: '47000', isReduceOnly: false, overMax: false }
  it('passes a normal order and stays quiet while the form is incomplete', () => {
    expect(orderProblem(base)).toBeNull()
    expect(orderProblem({ ...base, size: '' })).toBeNull()
    expect(orderProblem({ ...base, price: '0' })).toBeNull()
  })
  it('explains the $10 minimum at the order price (live: 0.0001 BTC was refused)', () => {
    expect(orderProblem({ ...base, size: '0.0001' })).toBe(
      'Minimum order value is $10 (this order is $4.70)'
    )
  })
  it('lets a reduce-only order under $10 through only when it closes the whole position', () => {
    // Live testnet: closing all of a $4.84 ETH position went through…
    expect(
      orderProblem({ ...base, size: '0.0001', isReduceOnly: true, positionSize: 0.0001 })
    ).toBeNull()
    // …but a $5 reduce-only of a larger position was refused.
    expect(
      orderProblem({ ...base, size: '0.0001', isReduceOnly: true, positionSize: 0.00099 })
    ).toBe('Minimum order value is $10 (this order is $4.70)')
  })
  it('explains an over-max size', () => {
    expect(orderProblem({ ...base, size: '1.5', overMax: true, maxLabel: '0.20708 BTC' })).toBe(
      'More than your max of 0.20708 BTC'
    )
  })
})

describe('cleanExchangeMessage', () => {
  it('drops the trailing asset id', () => {
    expect(cleanExchangeMessage('Order must have minimum value of $10. asset=3')).toBe(
      'Order must have minimum value of $10.'
    )
    expect(cleanExchangeMessage('Insufficient margin to place order. asset=110001')).toBe(
      'Insufficient margin to place order.'
    )
    // Batched errors repeat it mid-message (live: cancel all).
    expect(
      cleanExchangeMessage(
        'cancel 1: Order was never placed. asset=4, cancel 2: Order was never placed. asset=4'
      )
    ).toBe('cancel 1: Order was never placed., cancel 2: Order was never placed.')
    expect(cleanExchangeMessage('Post only order would have immediately matched')).toBe(
      'Post only order would have immediately matched'
    )
  })
})
