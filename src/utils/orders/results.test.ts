import { describe, expect, it } from 'vitest'
import { isPartialFill, orderStatusesOf, parseLegStatus, summarizeOrder } from './results'

describe('orderStatusesOf', () => {
  it('reads statuses from a successful order result', () => {
    const res = {
      status: 'ok',
      response: { type: 'order', data: { statuses: [{ resting: { oid: 1 } }] } }
    }
    expect(orderStatusesOf(res)).toEqual([{ resting: { oid: 1 } }])
  })

  it('reads statuses from an ApiRequestError-shaped error (leg rejected, entry filled)', () => {
    const err = Object.assign(new Error('order 1: Invalid TP/SL price'), {
      response: {
        status: 'ok',
        response: {
          type: 'order',
          data: {
            statuses: [
              { filled: { oid: 7, totalSz: '0.01', avgPx: '45000' } },
              { error: 'Invalid TP/SL price' }
            ]
          }
        }
      }
    })
    expect(orderStatusesOf(err)).toHaveLength(2)
  })

  it('returns null for a top-level error with no statuses', () => {
    const err = Object.assign(new Error('x'), {
      response: { status: 'err', response: 'Insufficient margin' }
    })
    expect(orderStatusesOf(err)).toBeNull()
    expect(orderStatusesOf(new Error('network'))).toBeNull()
  })
})

describe('parseLegStatus', () => {
  it('parses each status shape', () => {
    expect(parseLegStatus({ filled: { oid: 1, totalSz: '2', avgPx: '3' } })).toEqual({
      kind: 'filled',
      oid: 1,
      totalSz: '2',
      avgPx: '3'
    })
    expect(parseLegStatus({ resting: { oid: 9, cloid: '0x1' } })).toEqual({
      kind: 'resting',
      oid: 9
    })
    expect(parseLegStatus({ error: 'Post only order would have immediately matched' })).toEqual({
      kind: 'error',
      message: 'Post only order would have immediately matched'
    })
    expect(parseLegStatus('waitingForFill')).toEqual({ kind: 'waiting', detail: 'waitingForFill' })
    expect(parseLegStatus(null)).toEqual({ kind: 'unknown' })
  })
})

describe('summarizeOrder', () => {
  it('labels failing legs so the user knows which part failed', () => {
    const out = summarizeOrder(
      [
        { filled: { oid: 7, totalSz: '1', avgPx: '10' } },
        'waitingForTrigger',
        { error: 'Invalid TP/SL price' }
      ],
      ['main', 'sl', 'tp']
    )
    expect(out.errors).toEqual(['TP: Invalid TP/SL price'])
    expect(out.legs[1].status.kind).toBe('waiting')
  })

  it('falls back to a numbered label for unlabelled legs (scale orders)', () => {
    const out = summarizeOrder([{ resting: { oid: 1 } }, { error: 'too small' }], [])
    expect(out.errors).toEqual(['leg 2: too small'])
  })
})

describe('isPartialFill', () => {
  it('detects a partial IOC fill', () => {
    expect(isPartialFill('1', '0.6')).toBe(true)
  })
  it('treats an exact fill as complete', () => {
    expect(isPartialFill('0.003', '0.003')).toBe(false)
    expect(isPartialFill('0.1', '0.10000000')).toBe(false)
  })
  it('ignores junk input', () => {
    expect(isPartialFill('', '1')).toBe(false)
    expect(isPartialFill('abc', '1')).toBe(false)
  })
})
