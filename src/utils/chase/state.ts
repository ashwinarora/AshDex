/** Pure bookkeeping for a chase order (no network, no React). */

export type ChaseStatus =
  | 'starting'
  | 'active'
  | 'capped'
  | 'filled'
  | 'terminated'
  | 'cancelled'
  | 'failed'

export type Chase = {
  id: string
  /** Account the chase trades for (wallet or treasury). */
  account: string
  coin: string
  assetId: number
  szDecimals: number
  isBuy: boolean
  /** Requested size, coin units. */
  size: number
  reduceOnly: boolean
  /** Absolute price distance from the start price beyond which it stops re-pricing. */
  maxDistance: number | null
  cloid: `0x${string}`
  startPx: number | null
  /** Price of the resting order, or null when nothing is resting. */
  restingPx: number | null
  /** Every oid this chase has had (re-pricing creates new ones). */
  oids: number[]
  filledSz: number
  filledNotional: number
  /** Fill ids already counted, so a replayed fill isn't counted twice. */
  fillIds: string[]
  status: ChaseStatus
  /** Why it stopped, for the History tab. */
  reason?: string
  createdAt: number
  endedAt?: number
}

export const MAX_ACTIVE_CHASES = 5

export const isLive = (c: Chase) =>
  c.status === 'starting' || c.status === 'active' || c.status === 'capped'

export const avgFillPx = (c: Chase) => (c.filledSz > 0 ? c.filledNotional / c.filledSz : 0)

/** Unfilled size on the lot grid. */
export function remainingSize(c: Chase): number {
  const lot = 10 ** c.szDecimals
  return Math.max(0, Math.floor((c.size - c.filledSz) * lot + 1e-9) / lot)
}

export const percentComplete = (c: Chase) =>
  c.size > 0 ? Math.min(100, (c.filledSz / c.size) * 100) : 0

/** Count a fill that belongs to this chase (by cloid or a known oid). Idempotent per fill id. */
export function applyFill(
  c: Chase,
  fill: { tid: number | string; oid: number; px: string; sz: string; cloid?: string | null }
): Chase {
  const id = String(fill.tid)
  const ours = fill.cloid === c.cloid || c.oids.includes(fill.oid)
  if (!ours || c.fillIds.includes(id)) return c
  const sz = Number(fill.sz)
  const filledSz = c.filledSz + sz
  const next: Chase = {
    ...c,
    filledSz,
    filledNotional: c.filledNotional + sz * Number(fill.px),
    fillIds: [...c.fillIds, id]
  }
  if (remainingSize(next) === 0) {
    return { ...next, status: 'filled', restingPx: null, endedAt: Date.now(), reason: 'Filled' }
  }
  return next
}

export const endChase = (
  c: Chase,
  status: 'terminated' | 'cancelled' | 'failed',
  reason: string
): Chase => (isLive(c) ? { ...c, status, reason, endedAt: Date.now() } : c)
