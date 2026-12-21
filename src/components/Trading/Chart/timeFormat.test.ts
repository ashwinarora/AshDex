import { describe, expect, it } from 'vitest'
import { TickMarkType } from 'lightweight-charts'
import { crosshairTime, tickMark } from './timeFormat'

// 2026-12-06 14:05 UTC
const t = Date.UTC(2026, 11, 6, 14, 5) / 1000

describe('chart time labels', () => {
  it('formats UTC ticks by granularity', () => {
    const f = tickMark(true)
    expect(f(t, TickMarkType.Year)).toBe('2026')
    expect(f(t, TickMarkType.Month)).toBe('Dec')
    expect(f(t, TickMarkType.DayOfMonth)).toBe('6')
    expect(f(t, TickMarkType.Time)).toBe('14:05')
  })
  it('formats the crosshair label', () => {
    expect(crosshairTime(true)(t)).toBe("6 Dec '26 14:05")
  })
  it('uses the local zone when asked', () => {
    const d = new Date(t * 1000)
    expect(tickMark(false)(t, TickMarkType.Time)).toBe(
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    )
  })
})
