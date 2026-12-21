import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type ChartType = 'candles' | 'hollow' | 'heikin' | 'bars' | 'line' | 'area'
export type IndicatorType = 'sma' | 'ema' | 'bb' | 'vwap' | 'rsi' | 'macd'
export type Indicator = { id: string; type: IndicatorType; period?: number }
export type Drawing =
  | { id: string; kind: 'hline'; price: number }
  | {
      id: string
      /** A ray runs through `to` on to the latest bar; a rect spans both corners. */
      kind: 'trend' | 'ray' | 'rect'
      from: { time: number; price: number }
      to: { time: number; price: number }
    }
export type DrawTool = 'none' | 'hline' | 'trend' | 'ray' | 'rect' | 'measure'

export const INDICATOR_LABELS: Record<IndicatorType, string> = {
  sma: 'Moving Average',
  ema: 'Exponential MA',
  bb: 'Bollinger Bands',
  vwap: 'VWAP',
  rsi: 'RSI',
  macd: 'MACD'
}
export const DEFAULT_PERIOD: Partial<Record<IndicatorType, number>> = {
  sma: 20,
  ema: 50,
  bb: 20,
  rsi: 14
}

type ChartToolsState = {
  view: 'chart' | 'funding'
  chartType: ChartType
  indicators: Indicator[]
  scale: 'normal' | 'log' | 'percent'
  /** Axis and crosshair times: the viewer's zone or UTC. */
  timezone: 'local' | 'utc'
  /** Drawings per coin. */
  drawings: Record<string, Drawing[]>
  /** Not persisted: the active drawing tool. */
  tool: DrawTool
  setView: (view: 'chart' | 'funding') => void
  setChartType: (type: ChartType) => void
  addIndicator: (type: IndicatorType) => void
  updateIndicator: (id: string, period: number) => void
  removeIndicator: (id: string) => void
  setScale: (scale: 'normal' | 'log' | 'percent') => void
  setTimezone: (timezone: 'local' | 'utc') => void
  setTool: (tool: DrawTool) => void
  addDrawing: (coin: string, drawing: Drawing) => void
  clearDrawings: (coin: string) => void
}

export const useChartToolsStore = create<ChartToolsState>()(
  persist(
    (set) => ({
      view: 'chart',
      chartType: 'candles',
      indicators: [],
      scale: 'normal',
      timezone: 'local',
      drawings: {},
      tool: 'none',
      setView: (view) => set({ view }),
      setChartType: (chartType) => set({ chartType }),
      addIndicator: (type) =>
        set((s) => ({
          indicators: [
            ...s.indicators,
            { id: `${type}-${Date.now().toString(36)}`, type, period: DEFAULT_PERIOD[type] }
          ]
        })),
      updateIndicator: (id, period) =>
        set((s) => ({
          indicators: s.indicators.map((i) =>
            i.id === id ? { ...i, period: Math.max(2, Math.min(500, Math.round(period))) } : i
          )
        })),
      removeIndicator: (id) =>
        set((s) => ({ indicators: s.indicators.filter((i) => i.id !== id) })),
      setScale: (scale) => set({ scale }),
      setTimezone: (timezone) => set({ timezone }),
      setTool: (tool) => set({ tool }),
      addDrawing: (coin, drawing) =>
        set((s) => ({
          drawings: { ...s.drawings, [coin]: [...(s.drawings[coin] ?? []), drawing] }
        })),
      clearDrawings: (coin) =>
        set((s) => {
          const drawings = { ...s.drawings }
          delete drawings[coin]
          return { drawings }
        })
    }),
    {
      name: 'chart-tools',
      storage: createJSONStorage(() => localStorage),
      // The drawing tool is a momentary mode; never restore it.
      partialize: (state) => {
        const { tool, ...rest } = state
        void tool
        return rest
      }
    }
  )
)
