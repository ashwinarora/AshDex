/**
 * Chart indicators (pure). Each takes bars oldest → newest and returns one
 * value per bar, `null` while there isn't enough history yet, so outputs line
 * up with the input index.
 */

export type Bar = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume?: number
}
export type Point = number | null

export function sma(values: number[], period: number): Point[] {
  const out: Point[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    out.push(i >= period - 1 ? sum / period : null)
  }
  return out
}

/** Exponential moving average, seeded with the SMA of the first `period` values. */
export function ema(values: number[], period: number): Point[] {
  const out: Point[] = []
  const k = 2 / (period + 1)
  let prev: number | null = null
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      out.push(null)
      continue
    }
    if (prev === null) {
      prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period
    } else {
      prev = values[i] * k + prev * (1 - k)
    }
    out.push(prev)
  }
  return out
}

export function bollinger(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period)
  const upper: Point[] = []
  const lower: Point[] = []
  for (let i = 0; i < values.length; i++) {
    const m = mid[i]
    if (m === null) {
      upper.push(null)
      lower.push(null)
      continue
    }
    let sq = 0
    for (let j = i - period + 1; j <= i; j++) sq += (values[j] - m) ** 2
    const sd = Math.sqrt(sq / period)
    upper.push(m + mult * sd)
    lower.push(m - mult * sd)
  }
  return { mid, upper, lower }
}

/** Wilder's RSI. */
export function rsi(values: number[], period = 14): Point[] {
  const out: Point[] = values.map(() => null)
  if (values.length <= period) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1]
    if (d >= 0) gain += d
    else loss -= d
  }
  gain /= period
  loss /= period
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1]
    gain = (gain * (period - 1) + Math.max(d, 0)) / period
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  }
  return out
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast)
  const s = ema(values, slow)
  const line: Point[] = values.map((_, i) =>
    f[i] !== null && s[i] !== null ? f[i]! - s[i]! : null
  )
  const firstIdx = line.findIndex((v) => v !== null)
  const sig: Point[] = values.map(() => null)
  if (firstIdx >= 0) {
    const compact = ema(line.slice(firstIdx) as number[], signal)
    compact.forEach((v, j) => (sig[firstIdx + j] = v))
  }
  const hist: Point[] = line.map((v, i) => (v !== null && sig[i] !== null ? v - sig[i]! : null))
  return { line, signal: sig, hist }
}

/** Session-anchored VWAP (resets at each UTC day). */
export function vwap(bars: Bar[]): Point[] {
  let day = -1
  let pv = 0
  let vol = 0
  return bars.map((b) => {
    const d = Math.floor(b.time / 86_400)
    if (d !== day) {
      day = d
      pv = 0
      vol = 0
    }
    const typical = (b.high + b.low + b.close) / 3
    pv += typical * (b.volume ?? 0)
    vol += b.volume ?? 0
    return vol > 0 ? pv / vol : null
  })
}

/** Heikin-Ashi candles from regular ones. */
export function heikinAshi(bars: Bar[]): Bar[] {
  const out: Bar[] = []
  bars.forEach((b, i) => {
    const close = (b.open + b.high + b.low + b.close) / 4
    const open = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2
    out.push({
      time: b.time,
      open,
      close,
      high: Math.max(b.high, open, close),
      low: Math.min(b.low, open, close),
      volume: b.volume
    })
  })
  return out
}
