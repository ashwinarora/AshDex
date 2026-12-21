/** Account admin helpers: API wallets, builder fees, fee schedule. */

export const MAX_AGENT_DAYS = 180

/**
 * The signed name of an API wallet with an expiry: Hyperliquid reads
 * "<name> valid_until <ms>" (at most 180 days ahead; unnamed wallets get none).
 */
export function agentNameWithExpiry(name: string, days: number | null, now = Date.now()): string {
  const clean = name.trim()
  if (!clean || !days) return clean
  const d = Math.max(1, Math.min(MAX_AGENT_DAYS, Math.floor(days)))
  return `${clean} valid_until ${now + d * 86_400_000}`
}

export function agentNameProblem(name: string, existing: string[]): string | null {
  const clean = name.trim()
  if (!clean) return 'Give the API wallet a name'
  if (clean.length > 16) return 'Keep the name to 16 characters'
  if (!/^[\w-]+$/.test(clean)) return 'Use letters, numbers, - and _ only'
  if (existing.some((n) => n.split(' valid_until ')[0] === clean))
    return 'An API wallet with that name already exists'
  return null
}

/** maxBuilderFee is in tenths of a basis point: 100 → "0.100%". */
export const builderFeePct = (tenthsBps: number) => `${(tenthsBps / 1000).toFixed(3)}%`

/** Fee rates (fractions) as "0.0450%". */
export const ratePct = (rate: string | number) => `${(Number(rate) * 100).toFixed(4)}%`

/** 14-day volume and the VIP tier it reaches (0 = base). */
export function feeTier(
  dailyVlm: { userCross: string; userAdd: string }[],
  vip: { ntlCutoff: string }[]
): { volume14d: number; tier: number; nextCutoff: number | null } {
  const volume14d = dailyVlm
    .slice(-14)
    .reduce((s, d) => s + Number(d.userCross) + Number(d.userAdd), 0)
  let tier = 0
  vip.forEach((t, i) => {
    if (volume14d >= Number(t.ntlCutoff)) tier = i + 1
  })
  return { volume14d, tier, nextCutoff: tier < vip.length ? Number(vip[tier].ntlCutoff) : null }
}
