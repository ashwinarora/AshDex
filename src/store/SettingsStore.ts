import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

/**
 * Trader preferences (the header ⚙ Settings panel). Defaults follow
 * Hyperliquid's app, except order confirmations, which stay off: a
 * market-order confirmation was declined for AshDex (QA_ISSUES BUG-010), so
 * they are opt-in here.
 */
export type Settings = {
  confirmOpenOrder: boolean
  confirmReverse: boolean
  holdToCloseAll: boolean
  /** Expire signed actions after a few seconds so a delayed request can't land late. */
  transactionDelayProtection: boolean
  orderBookClickSetsSize: boolean
  animateOrderBook: boolean
  showFillsOnChart: boolean
  showPositionPnlOnChart: boolean
  fillToasts: boolean
  fillSounds: boolean
  backgroundFillNotifications: boolean
  verboseErrors: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  confirmOpenOrder: false,
  confirmReverse: true,
  holdToCloseAll: false,
  transactionDelayProtection: false,
  orderBookClickSetsSize: true,
  animateOrderBook: true,
  showFillsOnChart: true,
  showPositionPnlOnChart: true,
  fillToasts: true,
  fillSounds: false,
  backgroundFillNotifications: false,
  verboseErrors: false
}

type SettingsState = Settings & {
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  reset: () => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (key, value) => set({ [key]: value } as Partial<Settings>),
      reset: () => set(DEFAULT_SETTINGS)
    }),
    {
      name: 'ashdex-settings',
      storage: createJSONStorage(() => localStorage),
      // Keep only known boolean keys, so a stale or hand-edited blob can't break the app.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Record<string, unknown>
        const next = { ...current }
        for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
          if (typeof p[key] === 'boolean') next[key] = p[key] as boolean
        }
        return next
      }
    }
  )
)
