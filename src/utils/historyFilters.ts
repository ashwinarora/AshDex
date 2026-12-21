import type { SideFilter } from '@/store/HistoryFiltersStore'

/** Whether a history row passes the market and side filters. */
export function passesFilters(
  row: { coin: string; side?: 'B' | 'A' | string },
  f: { currentOnly: boolean; side: SideFilter; currentCoin: string | null }
): boolean {
  if (f.currentOnly && f.currentCoin && row.coin !== f.currentCoin) return false
  if (f.side !== 'all' && row.side !== undefined && row.side !== (f.side === 'buy' ? 'B' : 'A'))
    return false
  return true
}

/** File name for a CSV export: "ashdex-trade-history-2026-12-06.csv". */
export const csvName = (what: string, now = new Date()) =>
  `ashdex-${what}-${now.toISOString().slice(0, 10)}.csv`
