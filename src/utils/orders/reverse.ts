import { normalizeDecimalString } from '@/utils/decimalString'

/** Order size that flips a position to the same size the other way: 2 × |szi|, on the lot grid. */
export function reversePositionSize(szi: string | number, szDecimals: number): string {
  const abs = Math.abs(Number(szi))
  if (!Number.isFinite(abs) || abs === 0) return '0'
  const lot = 10 ** szDecimals
  return normalizeDecimalString((Math.round(abs * 2 * lot) / lot).toFixed(szDecimals))
}
