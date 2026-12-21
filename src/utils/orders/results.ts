// Reading the per-leg outcome of an `order` action.
//
// The SDK throws `ApiRequestError` when *any* leg of a batch fails, even if the
// main leg filled (e.g. an entry fills but its TP leg is rejected). The error
// still carries the raw response, so the statuses are read from there too —
// otherwise a filled order is reported to the user as a plain failure.
import { cleanExchangeMessage } from './validate'

export type LegStatus =
  | { kind: 'filled'; oid: number; totalSz: string; avgPx: string }
  | { kind: 'resting'; oid: number }
  | { kind: 'waiting'; detail: string }
  | { kind: 'error'; message: string }
  | { kind: 'unknown' }

type StatusesCarrier = { response?: { data?: { statuses?: unknown } } }

const statusesFrom = (value: unknown): unknown[] | null => {
  if (typeof value !== 'object' || value === null) return null
  const statuses = (value as StatusesCarrier).response?.data?.statuses
  return Array.isArray(statuses) ? statuses : null
}

/** Statuses from a successful `order` result, or from the `ApiRequestError` it threw. */
export function orderStatusesOf(resultOrError: unknown): unknown[] | null {
  const direct = statusesFrom(resultOrError)
  if (direct) return direct
  if (typeof resultOrError === 'object' && resultOrError !== null && 'response' in resultOrError) {
    // ApiRequestError keeps the raw API body on `.response`.
    return statusesFrom((resultOrError as { response: unknown }).response)
  }
  return null
}

export function parseLegStatus(raw: unknown): LegStatus {
  if (typeof raw === 'string') return { kind: 'waiting', detail: raw }
  if (typeof raw !== 'object' || raw === null) return { kind: 'unknown' }
  if ('error' in raw && typeof raw.error === 'string') {
    return { kind: 'error', message: cleanExchangeMessage(raw.error) }
  }
  if ('filled' in raw && typeof raw.filled === 'object' && raw.filled !== null) {
    const f = raw.filled as { oid: number; totalSz: string; avgPx: string }
    return { kind: 'filled', oid: f.oid, totalSz: f.totalSz, avgPx: f.avgPx }
  }
  if ('resting' in raw && typeof raw.resting === 'object' && raw.resting !== null) {
    return { kind: 'resting', oid: (raw.resting as { oid: number }).oid }
  }
  return { kind: 'unknown' }
}

export type LegLabel = 'main' | 'tp' | 'sl' | string

export type OrderOutcome = {
  legs: { label: LegLabel; status: LegStatus }[]
  /** Labelled failures, e.g. "TP: Invalid TP/SL price". */
  errors: string[]
}

const LABEL_TEXT: Record<string, string> = { main: 'Order', tp: 'TP', sl: 'SL' }

export function summarizeOrder(statuses: unknown[], labels: LegLabel[]): OrderOutcome {
  const legs = statuses.map((raw, i) => ({
    label: labels[i] ?? `leg ${i + 1}`,
    status: parseLegStatus(raw)
  }))
  const errors = legs.flatMap(({ label, status }) =>
    status.kind === 'error' ? [`${LABEL_TEXT[label] ?? label}: ${status.message}`] : []
  )
  return { legs, errors }
}

/**
 * True when an IOC-style order filled less than requested. The remainder was
 * cancelled by the exchange, so the user needs to be told the fill was partial.
 */
export function isPartialFill(requestedSz: string, filledSz: string): boolean {
  const req = Number(requestedSz)
  const got = Number(filledSz)
  if (!Number.isFinite(req) || !Number.isFinite(got) || req <= 0) return false
  // Compare with a relative epsilon; sizes are decimal strings with ≤ 8 places.
  return req - got > req * 1e-9
}
