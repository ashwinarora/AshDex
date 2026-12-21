import { describe, expect, it } from 'vitest'
import { pnlCard, shareText } from './pnlCard'

describe('pnlCard', () => {
  it('describes a long with ROE, PnL and prices', () => {
    const card = pnlCard({
      coin: 'BTC',
      szi: '0.01',
      entryPx: '45942.2',
      markPx: 48289,
      leverage: 10,
      unrealizedPnl: '23.468',
      returnOnEquity: '0.5108'
    })
    expect(card).toEqual({
      market: 'BTC-USD',
      dex: '',
      side: 'Long',
      leverage: '10x',
      roe: '+51.08%',
      pnl: '+$23.47',
      entry: '45,942.2',
      mark: '48,289',
      positive: true
    })
    expect(shareText(card, true)).toBe('Long BTC-USD 10x: +51.08% (+$23.47) on AshDex')
    expect(shareText(card, false)).toBe('Long BTC-USD 10x: +51.08% on AshDex')
  })

  it('handles HIP-3 shorts in the red', () => {
    const card = pnlCard({
      coin: 'xyz:TSLA',
      szi: '-2',
      entryPx: '400',
      markPx: 409.05,
      leverage: 5,
      unrealizedPnl: '-18.1',
      returnOnEquity: '-0.1131'
    })
    expect(card).toMatchObject({
      market: 'TSLA-USD',
      dex: 'xyz',
      side: 'Short',
      roe: '-11.31%',
      pnl: '-$18.10',
      mark: '409.05'
    })
    expect(card.positive).toBe(false)
  })
})
