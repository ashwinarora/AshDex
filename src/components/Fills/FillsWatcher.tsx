'use client'
import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type * as hl from '@nktkas/hyperliquid'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useSettingsStore } from '@/store/SettingsStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { useOutcomeCoinLabel } from '@/hooks/useOutcomeMarket'
import { userFillsKey } from '@/hooks/useUserFills'
import { splitPerpCoin } from '@/utils/hip3'
import { describeFill, groupFillsByOrder } from '@/utils/fillAlert'

// A taker fill this soon after the user clicked or typed is the order they just
// placed, which the order toast already reported.
const OWN_ACTION_WINDOW_MS = 3000

const beep = () => {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 880
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.2)
    osc.onended = () => void ctx.close()
  } catch {
    /* no audio available */
  }
}

/**
 * One userFills subscription for the trading account: refreshes the shared
 * fills query (Trade History, chart markers) and raises fill alerts (toast,
 * sound, background notification) per the Settings panel.
 */
const FillsWatcher = () => {
  const { address } = useTradingAccount()
  const client = useHyperliquidStore((s) => s.sdkSubscriptionClient)
  const queryClient = useQueryClient()
  const { spotKeyToName } = useSpotMeta()
  const outcomeLabel = useOutcomeCoinLabel()
  const labelRef = useRef((coin: string) => coin)
  labelRef.current = (coin: string) =>
    coin.startsWith('@') || spotKeyToName.has(coin)
      ? (spotKeyToName.get(coin) ?? coin)
      : coin.startsWith('#') || coin.startsWith('+')
        ? outcomeLabel(coin)
        : splitPerpCoin(coin).base
  const lastActionRef = useRef(0)

  useEffect(() => {
    const mark = () => (lastActionRef.current = Date.now())
    window.addEventListener('pointerdown', mark, true)
    window.addEventListener('keydown', mark, true)
    return () => {
      window.removeEventListener('pointerdown', mark, true)
      window.removeEventListener('keydown', mark, true)
    }
  }, [])

  useEffect(() => {
    if (!client || !address) return
    let sub: hl.ISubscription | undefined
    let cancelled = false
    let refetchTimer: ReturnType<typeof setTimeout> | undefined
    const onFills = (event: hl.UserFillsWsEvent) => {
      if (event.isSnapshot || event.fills.length === 0) return
      // Several fills often land together; refetch once.
      clearTimeout(refetchTimer)
      refetchTimer = setTimeout(
        () => void queryClient.invalidateQueries({ queryKey: userFillsKey(address) }),
        400
      )

      const settings = useSettingsStore.getState()
      const recentAction = Date.now() - lastActionRef.current < OWN_ACTION_WINDOW_MS
      const alerts = groupFillsByOrder(event.fills).filter((f) => !(f.crossed && recentAction))
      if (alerts.length === 0) return
      if (settings.fillSounds) beep()
      for (const f of alerts) {
        const text = describeFill(f, labelRef.current(f.coin))
        if (settings.fillToasts) toast.success(`Filled · ${text}`)
        if (
          settings.backgroundFillNotifications &&
          document.hidden &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          new Notification('AshDex fill', { body: text })
        }
      }
    }
    void client
      .userFills({ user: address as `0x${string}` }, onFills)
      .then((s) => {
        if (cancelled) void s.unsubscribe()
        else sub = s
      })
      .catch((error) => console.error('[fills] subscription failed', error))
    return () => {
      cancelled = true
      clearTimeout(refetchTimer)
      void sub?.unsubscribe().catch(() => {})
    }
  }, [client, address, queryClient])

  return null
}

export default FillsWatcher
