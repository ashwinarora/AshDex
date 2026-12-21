/** Vaults: shaping Hyperliquid's public vault feed and the deposit/withdraw rules. */

export type VaultFeedItem = {
  apr: number
  pnls: [string, string[]][]
  summary: {
    name: string
    vaultAddress: string
    leader: string
    tvl: string
    isClosed: boolean
    relationship: { type: 'normal' | 'parent' | 'child'; data?: { childAddresses: string[] } }
    createTimeMillis: number
  }
}

export type VaultRow = {
  address: string
  name: string
  leader: string
  apr: number
  tvl: number
  isClosed: boolean
  isProtocol: boolean
  createdAt: number
  yourDeposit: number
  /** Month PnL points for the sparkline. */
  spark: number[]
}

// Hyperliquid's own vaults (HLP) are parents; their strategy children aren't listed on their own.
export function vaultRows(
  feed: VaultFeedItem[],
  equities: { vaultAddress: string; equity: string }[]
): VaultRow[] {
  const mine = new Map(equities.map((e) => [e.vaultAddress.toLowerCase(), Number(e.equity)]))
  return feed
    .filter((v) => v.summary.relationship.type !== 'child')
    .map((v) => ({
      address: v.summary.vaultAddress,
      name: v.summary.name,
      leader: v.summary.leader,
      apr: v.apr,
      tvl: Number(v.summary.tvl),
      isClosed: v.summary.isClosed,
      isProtocol: v.summary.relationship.type === 'parent',
      createdAt: v.summary.createTimeMillis,
      yourDeposit: mine.get(v.summary.vaultAddress.toLowerCase()) ?? 0,
      spark: (v.pnls.find(([p]) => p === 'month')?.[1] ?? []).map(Number)
    }))
}

export type VaultSort = 'tvl' | 'apr' | 'yourDeposit' | 'createdAt'

export function filterVaults(
  rows: VaultRow[],
  { search, showClosed, sort }: { search: string; showClosed: boolean; sort: VaultSort }
): VaultRow[] {
  const q = search.trim().toLowerCase()
  return rows
    .filter((r) => showClosed || !r.isClosed)
    .filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q) ||
        r.leader.toLowerCase().includes(q)
    )
    .sort((a, b) => b[sort] - a[sort])
}

/** "12.5" → 12_500_000 (vaultTransfer wants whole micro-dollars); null if not a valid amount. */
export function toMicroUsd(amount: string): number | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!m) return null
  const micro = Number(m[1]) * 1_000_000 + Number(((m[2] ?? '') + '000000').slice(0, 6))
  return Number.isSafeInteger(micro) && micro > 0 ? micro : null
}

/** Why a deposit or withdrawal can't go ahead, or null. */
export function vaultTransferProblem(
  kind: 'deposit' | 'withdraw',
  amount: string,
  {
    available,
    lockupUntil,
    now = Date.now()
  }: { available: number; lockupUntil?: number; now?: number }
): string | null {
  const micro = toMicroUsd(amount)
  if (micro === null) return 'Enter an amount'
  if (micro / 1e6 > available + 1e-9) {
    return kind === 'deposit'
      ? 'More than your available USDC'
      : 'More than you can withdraw right now'
  }
  if (kind === 'withdraw' && lockupUntil && lockupUntil > now) {
    return `Locked until ${new Date(lockupUntil).toLocaleString()}`
  }
  return null
}

/** "3d", "5mo", "2y" since creation. */
export function vaultAge(createdAt: number, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - createdAt) / 86_400_000))
  if (days < 30) return `${days}d`
  if (days < 365) return `${Math.floor(days / 30)}mo`
  return `${Math.floor(days / 365)}y`
}
