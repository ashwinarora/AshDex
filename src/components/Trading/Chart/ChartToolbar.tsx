'use client'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import {
  IconArrowUpRight,
  IconChartCandle,
  IconChevronDown,
  IconLine,
  IconMathFunction,
  IconMinus,
  IconRectangle,
  IconRuler,
  IconTrash,
  IconX
} from '@tabler/icons-react'
import {
  INDICATOR_LABELS,
  useChartToolsStore,
  type ChartType,
  type IndicatorType
} from '@/store/ChartToolsStore'
import { useShallow } from 'zustand/react/shallow'
import { useSettingsStore } from '@/store/SettingsStore'

const TYPES: { value: ChartType; label: string }[] = [
  { value: 'candles', label: 'Candles' },
  { value: 'hollow', label: 'Hollow candles' },
  { value: 'heikin', label: 'Heikin-Ashi' },
  { value: 'bars', label: 'Bars' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' }
]

const btn =
  'h-7 px-2 rounded text-xs flex items-center gap-1 text-white/70 hover:text-white hover:bg-white/10'

/** Chart controls: Chart/Funding view, type, indicators, scale, fill markers and drawing tools. */
const ChartToolbar = ({ coin }: { coin: string }) => {
  const s = useChartToolsStore(
    useShallow((st) => ({
      view: st.view,
      chartType: st.chartType,
      indicators: st.indicators,
      scale: st.scale,
      tool: st.tool,
      drawingCount: st.drawings[coin]?.length ?? 0,
      setView: st.setView,
      setChartType: st.setChartType,
      addIndicator: st.addIndicator,
      updateIndicator: st.updateIndicator,
      removeIndicator: st.removeIndicator,
      setScale: st.setScale,
      setTool: st.setTool,
      clearDrawings: st.clearDrawings
    }))
  )

  const showFills = useSettingsStore((st) => st.showFillsOnChart)
  const setSetting = useSettingsStore((st) => st.set)
  // Funding only exists for perps (not spot `@n`/`PURR/USDC` or outcome `#n` coins).
  const isPerp = !/^[@#+]/.test(coin) && !coin.includes('/')
  const view = isPerp ? s.view : 'chart'

  return (
    <div className="flex items-center gap-1 flex-wrap" data-testid="chart-toolbar">
      {(isPerp ? (['chart', 'funding'] as const) : []).map((v) => (
        <button
          key={v}
          type="button"
          data-testid={`chart-view-${v}`}
          onClick={() => s.setView(v)}
          className={cn(btn, view === v && 'text-white bg-white/10')}
        >
          {v === 'chart' ? 'Chart' : 'Funding'}
        </button>
      ))}
      {view === 'chart' && (
        <>
          <span className="w-px h-4 bg-white/10 mx-1" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={btn} data-testid="chart-type-trigger">
                <IconChartCandle className="size-4" />
                <span className="hidden lg:inline">
                  {TYPES.find((t) => t.value === s.chartType)?.label}
                </span>
                <IconChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {TYPES.map((t) => (
                <DropdownMenuItem
                  key={t.value}
                  data-testid={`chart-type-${t.value}`}
                  className={cn(s.chartType === t.value && 'text-primary')}
                  onClick={() => s.setChartType(t.value)}
                >
                  {t.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={btn} data-testid="indicators-trigger">
                <IconMathFunction className="size-4" />
                {'Indicators'}
                {s.indicators.length > 0 && (
                  <span className="text-primary">{s.indicators.length}</span>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-xs text-white/60">{'Add'}</DropdownMenuLabel>
              {(Object.keys(INDICATOR_LABELS) as IndicatorType[]).map((type) => (
                <DropdownMenuItem
                  key={type}
                  data-testid={`indicator-add-${type}`}
                  // Stay open so several indicators can be added in one go.
                  onSelect={(e) => {
                    e.preventDefault()
                    s.addIndicator(type)
                  }}
                >
                  {INDICATOR_LABELS[type]}
                </DropdownMenuItem>
              ))}
              {s.indicators.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-white/60">
                    {'On chart'}
                  </DropdownMenuLabel>
                  {s.indicators.map((ind) => (
                    <div
                      key={ind.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 text-xs"
                    >
                      <span>{INDICATOR_LABELS[ind.type]}</span>
                      <span className="flex items-center gap-1">
                        {ind.period !== undefined && (
                          <input
                            aria-label={`${INDICATOR_LABELS[ind.type]} period`}
                            className="w-12 bg-background border border-white/20 rounded px-1 text-end"
                            defaultValue={ind.period}
                            onKeyDown={(e) => e.stopPropagation()}
                            onBlur={(e) => {
                              const n = Number(e.target.value)
                              if (n > 0) s.updateIndicator(ind.id, n)
                            }}
                          />
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${INDICATOR_LABELS[ind.type]}`}
                          onClick={() => s.removeIndicator(ind.id)}
                          className="text-white/50 hover:text-red"
                        >
                          <IconX className="size-3" />
                        </button>
                      </span>
                    </div>
                  ))}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="hidden md:flex items-center gap-1">
            <span className="w-px h-4 bg-white/10 mx-1" />
            <button
              type="button"
              className={cn(btn, s.tool === 'hline' && 'text-primary bg-white/10')}
              title="Horizontal line: click the chart to place it"
              data-testid="draw-hline"
              onClick={() => s.setTool(s.tool === 'hline' ? 'none' : 'hline')}
            >
              <IconMinus className="size-4" />
            </button>
            <button
              type="button"
              className={cn(btn, s.tool === 'trend' && 'text-primary bg-white/10')}
              title="Trend line: click two points"
              data-testid="draw-trend"
              onClick={() => s.setTool(s.tool === 'trend' ? 'none' : 'trend')}
            >
              <IconLine className="size-4" />
            </button>
            <button
              type="button"
              className={cn(btn, s.tool === 'ray' && 'text-primary bg-white/10')}
              title="Ray: click two points; it runs on through the second"
              data-testid="draw-ray"
              onClick={() => s.setTool(s.tool === 'ray' ? 'none' : 'ray')}
            >
              <IconArrowUpRight className="size-4" />
            </button>
            <button
              type="button"
              className={cn(btn, s.tool === 'rect' && 'text-primary bg-white/10')}
              title="Rectangle: click two opposite corners"
              data-testid="draw-rect"
              onClick={() => s.setTool(s.tool === 'rect' ? 'none' : 'rect')}
            >
              <IconRectangle className="size-4" />
            </button>
            <button
              type="button"
              className={cn(btn, s.tool === 'measure' && 'text-primary bg-white/10')}
              title="Measure: click two points to see the move"
              data-testid="draw-measure"
              onClick={() => s.setTool(s.tool === 'measure' ? 'none' : 'measure')}
            >
              <IconRuler className="size-4" />
            </button>
            {s.drawingCount > 0 && (
              <button
                type="button"
                className={btn}
                title="Remove all drawings on this market"
                data-testid="draw-clear"
                onClick={() => s.clearDrawings(coin)}
              >
                <IconTrash className="size-4" />
              </button>
            )}
            <span className="w-px h-4 bg-white/10 mx-1" />
            {(['log', 'percent'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                data-testid={`scale-${sc}`}
                className={cn(btn, s.scale === sc && 'text-primary bg-white/10')}
                onClick={() => s.setScale(s.scale === sc ? 'normal' : sc)}
              >
                {sc === 'log' ? 'log' : '%'}
              </button>
            ))}
            <button
              type="button"
              data-testid="toggle-fills"
              className={cn(btn, showFills && 'text-primary bg-white/10')}
              title="Show your buys and sells on the chart"
              onClick={() => setSetting('showFillsOnChart', !showFills)}
            >
              {'Fills'}
            </button>
          </span>
        </>
      )}
    </div>
  )
}

export default ChartToolbar
