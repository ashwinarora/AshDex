import { describe, expect, it } from 'vitest'
import { bollinger, ema, heikinAshi, macd, rsi, sma, vwap } from './indicators'

const closes = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28,
  46.28
]

describe('sma / ema', () => {
  it('averages over the window and pads the warm-up with null', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
  })
  it('seeds EMA with the SMA, then smooths', () => {
    const out = ema([1, 2, 3, 4, 5], 3)
    expect(out.slice(0, 3)).toEqual([null, null, 2])
    expect(out[3]).toBeCloseTo(3, 10) // 4×0.5 + 2×0.5
    expect(out[4]).toBeCloseTo(4, 10)
  })
})

describe('rsi', () => {
  it('matches the classic Wilder example (≈70.46 on the 15th close)', () => {
    const out = rsi(closes, 14)
    expect(out[13]).toBeNull()
    expect(out[14]).toBeCloseTo(70.46, 1)
  })
  it('is 100 when there are no losses', () => {
    expect(rsi([1, 2, 3, 4, 5, 6], 3).at(-1)).toBe(100)
  })
})

describe('bollinger', () => {
  it('is symmetric around the SMA', () => {
    const { mid, upper, lower } = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2)
    expect(mid[7]).toBe(5)
    expect(upper[7]).toBeCloseTo(9, 10) // σ = 2
    expect(lower[7]).toBeCloseTo(1, 10)
  })
})

describe('macd', () => {
  it('aligns line, signal and histogram', () => {
    const values = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5 + i * 0.2)
    const { line, signal, hist } = macd(values)
    expect(line[24]).toBeNull()
    expect(line[25]).not.toBeNull()
    expect(signal[25 + 7]).toBeNull()
    expect(signal[25 + 8]).not.toBeNull()
    expect(hist[40]).toBeCloseTo(line[40]! - signal[40]!, 12)
  })
})

describe('vwap', () => {
  it('weights by volume and resets each UTC day', () => {
    const day = 86_400
    const out = vwap([
      { time: 0, open: 1, high: 3, low: 0, close: 3, volume: 1 }, // typical 2
      { time: 60, open: 3, high: 6, low: 3, close: 6, volume: 3 }, // typical 5
      { time: day, open: 10, high: 10, low: 10, close: 10, volume: 1 }
    ])
    expect(out[1]).toBeCloseTo((2 * 1 + 5 * 3) / 4, 10)
    expect(out[2]).toBe(10)
  })
})

describe('heikinAshi', () => {
  it('averages candles', () => {
    const [a, b] = heikinAshi([
      { time: 1, open: 10, high: 12, low: 8, close: 11 },
      { time: 2, open: 11, high: 14, low: 10, close: 13 }
    ])
    expect(a.close).toBe(10.25)
    expect(a.open).toBe(10.5)
    expect(b.open).toBeCloseTo((10.5 + 10.25) / 2, 10)
    expect(b.close).toBe(12)
    expect(b.high).toBe(14)
  })
})
