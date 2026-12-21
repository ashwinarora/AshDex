'use client'
import { useEffect, useState } from 'react'
import type * as hl from '@nktkas/hyperliquid'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { exactBookClient } from '@/lib/exactBookSocket'

/**
 * Full-precision L2 book for `coin` (no price grouping), for order maths such
 * as slippage estimates and chase pricing. Uses a dedicated socket so the
 * order book panel's grouped frames never mix in (see exactBookSocket).
 */
export function useL2Book(coin: string | undefined, enabled = true) {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const [book, setBook] = useState<hl.L2BookWsEvent | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !coin || !enabled) return
    const sdkSubscriptionClient = exactBookClient()
    let active = true
    let sub: hl.ISubscription | null = null
    setBook(null)
    // A subscription shared with another listener doesn't replay its last
    // frame to a new one, so seed from REST first.
    sdkInfoClient
      ?.l2Book({ coin })
      .then((snap) => {
        if (active && snap) setBook((prev) => prev ?? (snap as hl.L2BookWsEvent))
      })
      .catch(() => {})
    sdkSubscriptionClient
      .l2Book({ coin }, (data) => {
        if (active) setBook(data)
      })
      .then((s) => {
        if (active) sub = s
        else s.unsubscribe()
      })
      .catch((error) => console.error('[useL2Book] subscribe failed', error))
    return () => {
      active = false
      sub?.unsubscribe()
    }
  }, [sdkInfoClient, coin, enabled])

  return book?.coin === coin ? book : null
}
