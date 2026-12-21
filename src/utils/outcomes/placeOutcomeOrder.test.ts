import { describe, expect, it, vi } from 'vitest'
import type { ExchangeClient } from '@nktkas/hyperliquid'

const toast = vi.hoisted(() => ({
  loading: vi.fn(() => 'toast'),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn()
}))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/lib/toastSdkError', () => ({ toastSdkError: vi.fn() }))

import { placeOutcomeOrder } from './placeOutcomeOrder'

describe('placeOutcomeOrder', () => {
  it('reports the legs that went through when another leg is rejected (the SDK throws)', async () => {
    // What the SDK throws when any leg of a batch fails: the raw body rides along.
    const thrown = Object.assign(new Error('order 1: Insufficient balance'), {
      response: {
        status: 'ok',
        response: {
          type: 'order',
          data: {
            statuses: [
              { filled: { totalSz: '20', avgPx: '0.5', oid: 7 } },
              { error: 'Insufficient balance' }
            ]
          }
        }
      }
    })
    const client = { order: vi.fn().mockRejectedValue(thrown) } as unknown as ExchangeClient
    const ok = await placeOutcomeOrder({
      sdkL1ActionClient: client,
      assetId: 100_000_010,
      coin: '#10',
      sideLabel: 'Yes',
      isBuy: true,
      legs: [
        { price: '0.5', size: '20', tif: 'Ioc' },
        { price: '0.6', size: '20', tif: 'Gtc' }
      ],
      builder: undefined,
      pushNewOpenOrders: vi.fn()
    })
    expect(ok).toBe(true)
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Bought 20'), {
      id: 'toast'
    })
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('Insufficient balance'))
  })
})
