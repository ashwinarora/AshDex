/** HYPE staking: validator table shaping and exact wei conversion. */

export const HYPE_WEI_DECIMALS = 8

export type ValidatorSummary = {
  validator: string
  name: string
  stake: number
  isJailed: boolean
  isActive: boolean
  commission: string
  stats: [string, { uptimeFraction: string; predictedApr: string; nSamples: number }][]
}

export type ValidatorRow = {
  address: string
  name: string
  /** Total stake in HYPE. */
  stake: number
  apr: number
  uptime: number
  commission: number
  status: 'Active' | 'Jailed' | 'Inactive'
  yourStake: number
  lockedUntil: number | null
}

export function validatorRows(
  validators: ValidatorSummary[],
  delegations: { validator: string; amount: string; lockedUntilTimestamp: number }[]
): ValidatorRow[] {
  const mine = new Map(delegations.map((d) => [d.validator.toLowerCase(), d]))
  return validators
    .map((v) => {
      const week = v.stats.find(([p]) => p === 'week')?.[1]
      const d = mine.get(v.validator.toLowerCase())
      return {
        address: v.validator,
        name: v.name,
        stake: v.stake / 10 ** HYPE_WEI_DECIMALS,
        apr: Number(week?.predictedApr ?? 0),
        uptime: Number(week?.uptimeFraction ?? 0),
        commission: Number(v.commission),
        status: (v.isJailed
          ? 'Jailed'
          : v.isActive
            ? 'Active'
            : 'Inactive') as ValidatorRow['status'],
        yourStake: Number(d?.amount ?? 0),
        lockedUntil: d?.lockedUntilTimestamp ?? null
      }
    })
    .sort((a, b) => b.yourStake - a.yourStake || b.stake - a.stake)
}

/** "0.5" HYPE → 50_000_000 wei, exactly; null if not a positive amount. */
export function toWei(amount: string, decimals = HYPE_WEI_DECIMALS): number | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!m) return null
  const frac = ((m[2] ?? '') + '0'.repeat(decimals)).slice(0, decimals)
  const wei = Number(m[1]) * 10 ** decimals + Number(frac)
  return Number.isSafeInteger(wei) && wei > 0 ? wei : null
}

export type StakingAction = 'toStaking' | 'toSpot' | 'delegate' | 'undelegate'

export function stakingProblem(
  action: StakingAction,
  amount: string,
  {
    available,
    lockedUntil,
    now = Date.now()
  }: { available: number; lockedUntil?: number | null; now?: number }
): string | null {
  const wei = toWei(amount)
  if (wei === null) return 'Enter an amount'
  if (wei / 10 ** HYPE_WEI_DECIMALS > available + 1e-12) {
    return action === 'toStaking'
      ? 'More HYPE than your spot balance'
      : action === 'delegate'
        ? 'More than your undelegated staking balance'
        : action === 'undelegate'
          ? 'More than you delegated to this validator'
          : 'More than your undelegated staking balance'
  }
  if (action === 'undelegate' && lockedUntil && lockedUntil > now) {
    return `Delegation is locked until ${new Date(lockedUntil).toLocaleString()}`
  }
  return null
}

/** One staking history entry in words, e.g. "Delegated 0.5 HYPE to Hypurr". */
export function stakingHistoryLabel(
  delta: Record<string, unknown>,
  validatorName: (address: string) => string
): string {
  const [kind, raw] = Object.entries(delta)[0] ?? ['', {}]
  const d = (raw ?? {}) as {
    amount?: string
    validator?: string
    isUndelegate?: boolean
    phase?: string
  }
  const amount = `${d.amount ?? '?'} HYPE`
  if (kind === 'cDeposit') return `Moved ${amount} from spot to staking`
  if (kind === 'withdrawal') {
    return `Unstaking ${amount} to spot${d.phase === 'finalized' ? ' · done' : d.phase ? ` · ${d.phase}` : ''}`
  }
  if (kind === 'delegate') {
    const who = d.validator ? validatorName(d.validator) : 'a validator'
    return d.isUndelegate ? `Undelegated ${amount} from ${who}` : `Delegated ${amount} to ${who}`
  }
  return kind.replace(/([A-Z])/g, ' $1').trim()
}
