'use client'
import { useEffect, useRef } from 'react'
import { IconDownload } from '@tabler/icons-react'
import { useShallow } from 'zustand/react/shallow'
import { useHistoryFiltersStore, type SideFilter } from '@/store/HistoryFiltersStore'
import { cn } from '@/lib/utils'

export type HistoryKind = 'trades' | 'funding' | 'orders' | 'deposits'

const chip = 'px-2 py-1 rounded text-xs whitespace-nowrap'

/** Filters and CSV export for the active history tab (Trade, Funding, Order, Deposits). */
const HistoryToolbar = ({ kind }: { kind: HistoryKind }) => {
  const f = useHistoryFiltersStore(
    useShallow((s) => ({
      currentOnly: s.currentOnly,
      side: s.side,
      aggregate: s.aggregate,
      currentCoin: s.currentCoin,
      exporter: s.exporter,
      set: s.set
    }))
  )
  return (
    <div className="flex items-center gap-1 text-white/70" data-testid="history-toolbar">
      {f.currentCoin && kind !== 'deposits' && (
        <button
          type="button"
          data-testid="history-current-only"
          aria-pressed={f.currentOnly}
          className={cn(chip, f.currentOnly ? 'bg-white/10 text-primary' : 'hover:text-white')}
          onClick={() => f.set({ currentOnly: !f.currentOnly })}
        >
          {'This market'}
        </button>
      )}
      {(kind === 'trades' || kind === 'orders') && (
        <select
          aria-label="Side"
          data-testid="history-side"
          className="bg-transparent text-xs rounded px-1 py-1 hover:text-white"
          value={f.side}
          onChange={(e) => f.set({ side: e.target.value as SideFilter })}
        >
          <option value="all">{'All sides'}</option>
          <option value="buy">{'Buys'}</option>
          <option value="sell">{'Sells'}</option>
        </select>
      )}
      {kind === 'trades' && (
        <button
          type="button"
          data-testid="history-aggregate"
          aria-pressed={f.aggregate}
          title="Merge the partial fills of one order into one row"
          className={cn(chip, f.aggregate ? 'bg-white/10 text-primary' : 'hover:text-white')}
          onClick={() => f.set({ aggregate: !f.aggregate })}
        >
          {'Aggregate'}
        </button>
      )}
      <button
        type="button"
        data-testid="history-export"
        disabled={!f.exporter}
        className={cn(chip, 'flex items-center gap-1 hover:text-white disabled:opacity-40')}
        onClick={() => f.exporter?.()}
      >
        <IconDownload className="size-3.5" />
        {'CSV'}
      </button>
    </div>
  )
}

/** Register the mounted history tab's CSV export with the toolbar. */
export function useHistoryExport(exportCsv: () => void) {
  const ref = useRef(exportCsv)
  ref.current = exportCsv
  useEffect(() => {
    const run = () => ref.current()
    useHistoryFiltersStore.getState().setExporter(run)
    return () => {
      if (useHistoryFiltersStore.getState().exporter === run) {
        useHistoryFiltersStore.getState().setExporter(null)
      }
    }
  }, [])
}

/** The filter values a history tab needs to filter its rows. */
export const useHistoryFilters = () =>
  useHistoryFiltersStore(
    useShallow((s) => ({
      currentOnly: s.currentOnly,
      side: s.side,
      aggregate: s.aggregate,
      currentCoin: s.currentCoin
    }))
  )

export default HistoryToolbar
