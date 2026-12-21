/** Leaderboard: compacting Hyperliquid's public stats feed and ranking it. */

export type LeaderWindow = 'day' | 'week' | 'month' | 'allTime'
export type LeaderMetric = 'pnl' | 'roi' | 'vlm'

type RawRow = {
  ethAddress: string
  accountValue: string
  displayName: string | null
  windowPerformances: [string, { pnl: string; roi: string; vlm: string }][]
}

export type LeaderRow = {
  address: string
  name: string | null
  accountValue: number
  /** [pnl, roi, vlm] per window, as numbers. */
  w: Record<LeaderWindow, [number, number, number]>
}

const WINDOWS: LeaderWindow[] = ['day', 'week', 'month', 'allTime']

/** Keep only what the table needs (the feed is tens of MB). */
export function compactLeaderboard(raw: { leaderboardRows: RawRow[] }): LeaderRow[] {
  return raw.leaderboardRows.map((r) => {
    const w = {} as LeaderRow['w']
    for (const win of WINDOWS) {
      const p = r.windowPerformances.find(([k]) => k === win)?.[1]
      w[win] = [Number(p?.pnl ?? 0), Number(p?.roi ?? 0), Number(p?.vlm ?? 0)]
    }
    return {
      address: r.ethAddress.toLowerCase(),
      name: r.displayName,
      accountValue: Number(r.accountValue),
      w
    }
  })
}

const IDX: Record<LeaderMetric, 0 | 1 | 2> = { pnl: 0, roi: 1, vlm: 2 }

/**
 * Ranked rows for a window and metric. ROI rankings skip accounts under
 * `minAccountValue` (tiny accounts post absurd ROI), as Hyperliquid's board does.
 */
export function rankLeaderboard(
  rows: LeaderRow[],
  {
    window,
    metric,
    minAccountValue = 0
  }: { window: LeaderWindow; metric: LeaderMetric; minAccountValue?: number }
): (LeaderRow & { rank: number })[] {
  const i = IDX[metric]
  return rows
    .filter((r) => metric !== 'roi' || r.accountValue >= minAccountValue)
    .sort((a, b) => b.w[window][i] - a.w[window][i])
    .map((r, n) => ({ ...r, rank: n + 1 }))
}
