/**
 * Funding comparison: Hyperliquid vs Binance vs Bybit from `predictedFundings`.
 * Venues pay on different schedules (HL hourly, CEXs every 4 or 8 hours), so
 * every rate is turned into a per-hour rate before comparing.
 */

export type VenueFunding = {
  fundingRate: string
  nextFundingTime: number
  fundingIntervalHours?: number
} | null
export type PredictedFundings = [string, [string, VenueFunding][]][]

export type FundingRow = {
  coin: string
  hl: number | null
  binance: number | null
  bybit: number | null
  /** The widest gap to a CEX, as a per-hour rate you could earn by taking both sides. */
  arb: { venue: 'Binance' | 'Bybit'; perHour: number; longHl: boolean } | null
}

const perHour = (f: VenueFunding) =>
  f ? Number(f.fundingRate) / Math.max(1, f.fundingIntervalHours ?? 8) : null

export function fundingRows(data: PredictedFundings): FundingRow[] {
  return data.map(([coin, venues]) => {
    const get = (name: string) => perHour(venues.find(([v]) => v === name)?.[1] ?? null)
    const hl = get('HlPerp')
    const binance = get('BinPerp')
    const bybit = get('BybitPerp')
    let arb: FundingRow['arb'] = null
    if (hl !== null) {
      for (const [venue, rate] of [
        ['Binance', binance],
        ['Bybit', bybit]
      ] as const) {
        if (rate === null) continue
        const gap = Math.abs(rate - hl)
        // Longs pay positive funding: be long where funding is lower, short where it is higher.
        if (!arb || gap > arb.perHour) arb = { venue, perHour: gap, longHl: hl < rate }
      }
    }
    return { coin, hl, binance, bybit, arb }
  })
}

export type FundingUnit = '1h' | '8h' | 'APR'
export const UNIT_HOURS: Record<FundingUnit, number> = { '1h': 1, '8h': 8, APR: 24 * 365 }

export const formatRate = (perHourRate: number | null, unit: FundingUnit) =>
  perHourRate === null
    ? '--'
    : `${(perHourRate * UNIT_HOURS[unit] * 100).toFixed(unit === 'APR' ? 2 : 4)}%`
