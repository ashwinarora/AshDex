import { describe, expect, it } from 'vitest'
import { compactLeaderboard, rankLeaderboard } from './leaderboard'

const raw = {
  leaderboardRows: [
    {
      ethAddress: '0xAAA',
      accountValue: '1000000',
      displayName: 'whale',
      windowPerformances: [
        ['day', { pnl: '500', roi: '0.0005', vlm: '1000' }],
        ['allTime', { pnl: '90000', roi: '0.09', vlm: '9' }]
      ] as [string, { pnl: string; roi: string; vlm: string }][]
    },
    {
      ethAddress: '0xbbb',
      accountValue: '50',
      displayName: null,
      windowPerformances: [['day', { pnl: '100', roi: '2.0', vlm: '5000' }]] as [
        string,
        { pnl: string; roi: string; vlm: string }
      ][]
    }
  ]
}

describe('leaderboard', () => {
  const rows = compactLeaderboard(raw)
  it('compacts rows and fills missing windows with zero', () => {
    expect(rows[0]).toMatchObject({ address: '0xaaa', name: 'whale', accountValue: 1_000_000 })
    expect(rows[0].w.day).toEqual([500, 0.0005, 1000])
    expect(rows[1].w.allTime).toEqual([0, 0, 0])
  })
  it('ranks by the chosen metric and window', () => {
    expect(
      rankLeaderboard(rows, { window: 'day', metric: 'pnl' }).map((r) => [r.address, r.rank])
    ).toEqual([
      ['0xaaa', 1],
      ['0xbbb', 2]
    ])
    expect(rankLeaderboard(rows, { window: 'day', metric: 'vlm' })[0].address).toBe('0xbbb')
  })
  it('keeps tiny accounts out of ROI rankings', () => {
    expect(
      rankLeaderboard(rows, { window: 'day', metric: 'roi', minAccountValue: 100 }).map(
        (r) => r.address
      )
    ).toEqual(['0xaaa'])
  })
})
