import { splitPerpCoin } from '@/utils/hip3'

export type PnlCardInput = {
  coin: string
  szi: string
  entryPx: string
  markPx: number
  leverage: number
  unrealizedPnl: string
  returnOnEquity: string
}

export type PnlCard = {
  market: string
  dex: string
  side: 'Long' | 'Short'
  leverage: string
  roe: string
  pnl: string
  entry: string
  mark: string
  positive: boolean
}

const fmtPx = (n: number) =>
  !Number.isFinite(n) || n <= 0
    ? '--'
    : n >= 1000
      ? n.toLocaleString('en-US', { maximumFractionDigits: 1 })
      : n.toPrecision(5)

/** The text on a shared PnL card, from a position row. */
export function pnlCard(p: PnlCardInput): PnlCard {
  const { base, dex } = splitPerpCoin(p.coin)
  const roe = Number(p.returnOnEquity) * 100
  const pnl = Number(p.unrealizedPnl)
  return {
    market: `${base}-USD`,
    dex,
    side: Number(p.szi) >= 0 ? 'Long' : 'Short',
    leverage: `${p.leverage}x`,
    roe: `${roe >= 0 ? '+' : ''}${roe.toFixed(2)}%`,
    pnl: `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    entry: fmtPx(Number(p.entryPx)),
    mark: fmtPx(p.markPx),
    positive: roe >= 0
  }
}

/** Tweet text for "Share on X". */
export function shareText(card: PnlCard, showPnl: boolean): string {
  return `${card.side} ${card.market} ${card.leverage}: ${card.roe}${showPnl ? ` (${card.pnl})` : ''} on AshDex`
}
