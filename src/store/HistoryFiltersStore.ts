import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type SideFilter = 'all' | 'buy' | 'sell'

type HistoryFiltersState = {
  /** Only rows for the market on screen. */
  currentOnly: boolean
  side: SideFilter
  /** Trade History: merge the partial fills of one order at one time. */
  aggregate: boolean
  /** The coin the trade page shows (`BTC`, `@107`, `#1210`); null off the trade pages. */
  currentCoin: string | null
  /** CSV export of the active history tab, registered by that tab. */
  exporter: (() => void) | null
  set: (patch: Partial<Pick<HistoryFiltersState, 'currentOnly' | 'side' | 'aggregate'>>) => void
  setCurrentCoin: (coin: string | null) => void
  setExporter: (exporter: (() => void) | null) => void
}

export const useHistoryFiltersStore = create<HistoryFiltersState>()(
  persist(
    (set) => ({
      currentOnly: false,
      side: 'all',
      aggregate: true,
      currentCoin: null,
      exporter: null,
      set: (patch) => set(patch),
      setCurrentCoin: (currentCoin) => set({ currentCoin }),
      setExporter: (exporter) => set({ exporter })
    }),
    {
      name: 'history-filters',
      storage: createJSONStorage(() => localStorage),
      partialize: ({ currentOnly, side, aggregate }) => ({ currentOnly, side, aggregate })
    }
  )
)
