/**
 * Hyperliquid Earn (borrowLend): pure shaping of reserves and the user's
 * positions into the Supply and Borrow tables.
 *
 * Assets with an LTV above zero are collateral (HYPE, PURR…): supplying them
 * earns nothing but lets you borrow. Assets with LTV 0 are quote assets
 * (USDC, USDT…): suppliers earn the borrowers' interest, and only these can be
 * borrowed.
 */

export type Reserve = {
  borrowYearlyRate: string
  supplyYearlyRate: string
  oraclePx: string
  ltv: string
  totalSupplied: string
  totalBorrowed: string
  utilization: string
}
export type UserTokenState = {
  borrow: { basis: string; value: string }
  supply: { basis: string; value: string }
}
export type TokenInfo = { index: number; name: string; szDecimals: number; weiDecimals?: number }

export type EarnRow = {
  token: number
  name: string
  /** Token precision (weiDecimals): Earn moves token amounts, not trading lots. */
  decimals: number
  /** LTV as a fraction, or null for quote assets. */
  ltv: number | null
  supplyApy: number
  borrowApy: number
  oraclePx: number
  supplied: number
  borrowed: number
  totalSupplied: number
  totalBorrowed: number
  utilization: number
}

export function earnRows(
  reserves: [number, Reserve][],
  userState: [number, UserTokenState][],
  tokens: TokenInfo[]
): { supply: EarnRow[]; borrow: EarnRow[] } {
  const mine = new Map(userState)
  const rows = reserves.flatMap(([token, r]): EarnRow[] => {
    const info = tokens.find((t) => t.index === token)
    if (!info) return []
    const ltv = Number(r.ltv)
    const u = mine.get(token)
    return [
      {
        token,
        name: info.name,
        decimals: info.weiDecimals ?? info.szDecimals,
        ltv: ltv > 0 ? ltv : null,
        supplyApy: Number(r.supplyYearlyRate),
        borrowApy: Number(r.borrowYearlyRate),
        oraclePx: Number(r.oraclePx),
        supplied: Number(u?.supply.value ?? 0),
        borrowed: Number(u?.borrow.value ?? 0),
        totalSupplied: Number(r.totalSupplied),
        totalBorrowed: Number(r.totalBorrowed),
        utilization: Number(r.utilization)
      }
    ]
  })
  const byName = (a: EarnRow, b: EarnRow) => a.name.localeCompare(b.name)
  return { supply: [...rows].sort(byName), borrow: rows.filter((r) => r.ltv === null).sort(byName) }
}

export const totalUsd = (rows: EarnRow[], field: 'supplied' | 'borrowed') =>
  rows.reduce((sum, r) => sum + r[field] * r.oraclePx, 0)

export type EarnOperation = 'supply' | 'withdraw' | 'borrow' | 'repay'

/**
 * Checks an amount before signing. `max` is what the action can move (wallet
 * balance for supply/repay, position for withdraw); borrow is limited by
 * collateral, which only the exchange can judge.
 */
export function earnAmountProblem(
  op: EarnOperation,
  amount: string,
  max: number | null,
  oraclePx = 1
): string | null {
  if (!/^\d*\.?\d*$/.test(amount) || amount === '' || amount === '.') return 'Enter an amount'
  const n = Number(amount)
  if (!(n > 0)) return 'Enter an amount above zero'
  // Hyperliquid refuses supplies and borrows worth $1 or less ("Minimum amount supplied is $1").
  if ((op === 'supply' || op === 'borrow') && n * oraclePx <= 1)
    return 'The minimum is just over $1'
  if (max !== null && n > max + 1e-12) {
    return op === 'withdraw'
      ? 'More than you have supplied'
      : op === 'repay'
        ? 'More than you owe or hold'
        : 'More than your available balance'
  }
  return null
}

/** Health factor label: Hyperliquid reports null when nothing is borrowed. */
export const healthLabel = (healthFactor: string | null) =>
  healthFactor === null
    ? '--'
    : Number(healthFactor) > 1000
      ? '>1000'
      : Number(healthFactor).toFixed(2)

/**
 * Supplying part of a balance can leave a spot remainder worth less than the
 * $10 minimum order, which Hyperliquid's daily spot dusting sells (seen live:
 * 2.998 PURR, 2 supplied, the 0.998 left was dust-converted within minutes).
 */
export function dustRemainderWarning(
  op: EarnOperation,
  amount: number,
  walletBalance: number,
  oraclePx: number,
  dustingOn: boolean
): string | null {
  if (!dustingOn || op !== 'supply' || !(amount > 0)) return null
  const left = walletBalance - amount
  const value = left * oraclePx
  if (left <= 1e-12 || value >= 10) return null
  return `This leaves ${left.toPrecision(4)} in your spot balance (about $${value.toFixed(2)}). Spot dusting sells balances under $10 once a day; supply all of it, or turn dusting off in Settings.`
}
