import { describe, expect, it } from 'vitest'
import { csvName, passesFilters } from './historyFilters'

const base = { currentOnly: false, side: 'all' as const, currentCoin: 'BTC' }

describe('passesFilters', () => {
  it('keeps everything by default', () => {
    expect(passesFilters({ coin: 'ETH', side: 'A' }, base)).toBe(true)
  })
  it('limits to the market on screen', () => {
    expect(passesFilters({ coin: 'ETH' }, { ...base, currentOnly: true })).toBe(false)
    expect(passesFilters({ coin: 'BTC' }, { ...base, currentOnly: true })).toBe(true)
    // Off the trade pages there is no current market, so nothing is hidden.
    expect(passesFilters({ coin: 'ETH' }, { ...base, currentOnly: true, currentCoin: null })).toBe(
      true
    )
  })
  it('filters by side when the row has one', () => {
    expect(passesFilters({ coin: 'BTC', side: 'B' }, { ...base, side: 'sell' })).toBe(false)
    expect(passesFilters({ coin: 'BTC', side: 'A' }, { ...base, side: 'sell' })).toBe(true)
    expect(passesFilters({ coin: 'BTC' }, { ...base, side: 'sell' })).toBe(true)
  })
})

describe('csvName', () => {
  it('dates the file', () => {
    expect(csvName('trade-history', new Date('2026-12-06T10:00:00Z'))).toBe(
      'ashdex-trade-history-2026-12-06.csv'
    )
  })
})
