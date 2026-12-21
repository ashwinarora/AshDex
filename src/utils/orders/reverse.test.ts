import { describe, expect, it } from 'vitest'
import { reversePositionSize } from './reverse'

describe('reversePositionSize', () => {
  it('doubles the absolute size on the lot grid', () => {
    expect(reversePositionSize('0.00099', 5)).toBe('0.00198')
    expect(reversePositionSize('-12.5', 1)).toBe('25')
  })
  it('avoids float noise', () => {
    expect(reversePositionSize('0.1', 4)).toBe('0.2')
    expect(reversePositionSize('0.3', 2)).toBe('0.6')
  })
  it('returns 0 for an empty position', () => {
    expect(reversePositionSize('0', 3)).toBe('0')
  })
})
