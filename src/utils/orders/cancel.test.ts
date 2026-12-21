import { describe, expect, it } from 'vitest'
import { cancelTargets, summarizeCancel } from './cancel'

describe('cancelTargets', () => {
  it('leaves out TP/SL legs whose parent is being cancelled', () => {
    const orders = [
      { oid: 1, coin: 'ETH', children: [{ oid: 2 }, { oid: 3 }] },
      { oid: 2, coin: 'ETH' },
      { oid: 3, coin: 'ETH' },
      { oid: 9, coin: 'BTC' }
    ]
    expect(cancelTargets(orders).map((o) => o.oid)).toEqual([1, 9])
  })
  it('keeps a leg whose parent is not in the list (e.g. filtered to another market)', () => {
    expect(cancelTargets([{ oid: 2, coin: 'ETH' }]).map((o) => o.oid)).toEqual([2])
  })
})

describe('summarizeCancel', () => {
  const body = (statuses: unknown[]) => ({
    status: 'ok',
    response: { type: 'cancel', data: { statuses } }
  })
  it('counts successes and already-gone orders as done', () => {
    const err = {
      response: body([
        'success',
        { error: 'Order was never placed, already canceled, or filled. asset=4' }
      ])
    }
    expect(summarizeCancel(err, 2)).toEqual({ done: 2, failures: [] })
  })
  it('reports real failures without internal ids', () => {
    expect(summarizeCancel(body([{ error: 'Something else. asset=4' }]), 1)).toEqual({
      done: 0,
      failures: ['Something else.']
    })
  })
})
