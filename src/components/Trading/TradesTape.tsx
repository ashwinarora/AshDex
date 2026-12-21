'use client'
import { useEffect, useState } from 'react'
import type * as hl from '@nktkas/hyperliquid'
import { IconExternalLink } from '@tabler/icons-react'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { isTestnet } from '@/utils/constants'
import { cn } from '@/lib/utils'

const MAX_TRADES = 60
const EXPLORER = isTestnet
  ? 'https://app.hyperliquid-testnet.xyz/explorer/tx/'
  : 'https://app.hyperliquid.xyz/explorer/tx/'

type Trade = hl.TradesWsEvent[number]

/** Latest public trades for `coin`, newest first (the "Trades" tab beside the order book). */
const TradesTape = ({
  coin,
  assetLabel,
  header,
  isRTL
}: {
  coin: string
  assetLabel?: string
  header: React.ReactNode
  isRTL: boolean
}) => {
  const sdkSubscriptionClient = useHyperliquidStore((s) => s.sdkSubscriptionClient)
  const [trades, setTrades] = useState<Trade[]>([])

  useEffect(() => {
    if (!sdkSubscriptionClient || !coin) return
    let active = true
    let sub: hl.ISubscription | null = null
    setTrades([])
    sdkSubscriptionClient
      .trades({ coin }, (batch) => {
        if (!active) return
        // The first push is a snapshot (oldest → newest); later pushes are new prints.
        setTrades((prev) => {
          const seen = new Set(prev.map((t) => t.tid))
          const fresh = batch.filter((t) => !seen.has(t.tid))
          return [...fresh.reverse(), ...prev].sort((a, b) => b.time - a.time).slice(0, MAX_TRADES)
        })
      })
      .then((s) => {
        if (active) sub = s
        else s.unsubscribe()
      })
      .catch((error) => console.error('[TradesTape] subscribe failed', error))
    return () => {
      active = false
      sub?.unsubscribe()
    }
  }, [sdkSubscriptionClient, coin])

  return (
    <div
      className="flex flex-col bg-secondary rounded-md pt-2 gap-2 w-full h-full text-white/70 min-h-96"
      data-testid="trades-tape"
    >
      {header}
      <div className={cn('grid grid-cols-3 px-2 text-xs text-white/70', isRTL && 'direction-rtl')}>
        <span>{'Price'}</span>
        <span className="text-end">{`Size (${assetLabel ?? coin})`}</span>
        <span className="text-end">{'Time'}</span>
      </div>
      <div className="flex-1 overflow-y-auto no-scrollbar">
        {trades.length === 0 && (
          <p className="text-center text-xs text-white/50 py-6">{'Waiting for trades…'}</p>
        )}
        {trades.map((t) => (
          <div key={t.tid} className="grid grid-cols-3 px-2 py-0.5 text-xs hover:bg-white/5">
            <span className={t.side === 'B' ? 'text-green' : 'text-red'}>{t.px}</span>
            <span className="text-end text-white">{t.sz}</span>
            <span className="text-end inline-flex items-center justify-end gap-1">
              {new Date(t.time).toLocaleTimeString([], { hour12: false })}
              {t.hash && !/^0x0+$/.test(t.hash) && (
                <a
                  href={`${EXPLORER}${t.hash}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View in explorer"
                  className="text-white/40 hover:text-primary"
                >
                  <IconExternalLink className="size-3" />
                </a>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default TradesTape
