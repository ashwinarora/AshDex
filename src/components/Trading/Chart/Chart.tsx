'use client'
import { useEffect, useRef, useState } from 'react'
import { RectanglePrimitive } from './RectanglePrimitive'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useChartHoverStore } from '@/store/ChartHoverStore'
import { useChartToolsStore, type ChartType, type Indicator } from '@/store/ChartToolsStore'
import { useSettingsStore } from '@/store/SettingsStore'
import { useShallow } from 'zustand/react/shallow'
import * as hl from '@nktkas/hyperliquid'
import {
  createChart,
  createSeriesMarkers,
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type IPriceLine,
  type LogicalRange,
  type MouseEventParams,
  type TickMarkType,
  type SeriesType,
  type Time,
  type UTCTimestamp
} from 'lightweight-charts'
import type { IntervalType } from './ChartTypes'
import { intervalToSeconds, toHyperliquidInterval, toLwcBar, type LwcCandle } from './toLwcBar'
import { bollinger, ema, heikinAshi, macd, rsi, sma, vwap, type Point } from '@/utils/indicators'
import {
  barIndexAtOrBefore,
  dragProblem,
  extendLine,
  fillMarkers,
  formatPnl,
  measureLabel,
  orderLineSpec,
  snapToBar
} from './chartModel'
import { toast } from 'sonner'
import { toastSdkError } from '@/lib/toastSdkError'
import { cn } from '@/lib/utils'
import { useUserFills } from '@/hooks/useUserFills'
import { useOrderMarket } from '@/hooks/useOrderMarket'
import { modifyOpenOrder } from '@/components/UserData/component/modifyOpenOrder'
import { chaseEngine } from '@/lib/chaseEngine'
import FundingChart from './FundingChart'
import { crosshairTime, tickMark } from './timeFormat'
import { useChartUIStore } from '@/store/ChartUIStore'

// Aligned with the Ember palette in src/app/globals.css.
const BG_COLOR = '#0f1216' // --surface-1
const UP_COLOR = '#10b981' // --buy
const DOWN_COLOR = '#f43f5e' // --sell
const ACCENT = '#ff6b35' // --accent-1
const DRAW_COLOR = '#60a5fa'
const GRID_COLOR = 'rgba(255, 255, 255, 0.05)'
const TEXT_COLOR = '#8b929e' // --text-3
const BORDER_COLOR = '#232830' // --surface-3
const INDICATOR_COLORS = ['#f59e0b', '#a855f7', '#22d3ee', '#ec4899', '#84cc16']
const OSCILLATOR_PANE_HEIGHT = 110
// How close (px) the pointer must be to an order line to grab it.
const GRAB_PX = 5

const HISTORY_PAGE_BARS = 500

// Range presets pick a sensible interval for the span, like TradingView's.
const DAY = 86_400
const RANGE_PRESETS: { label: string; seconds: number | 'all'; interval: IntervalType }[] = [
  { label: '1D', seconds: DAY, interval: '5' },
  { label: '5D', seconds: 5 * DAY, interval: '15' },
  { label: '1M', seconds: 30 * DAY, interval: '60' },
  { label: '3M', seconds: 90 * DAY, interval: '240' },
  { label: '1Y', seconds: 365 * DAY, interval: '1D' },
  { label: 'All', seconds: 'all', interval: '1W' }
]

type OpenOrder = ReturnType<typeof useHyperliquidStore.getState>['openOrders'][number]

interface Props {
  selectedAsset: string
  selectedInterval: IntervalType
}

const lineOpts = (color: string) => ({
  color,
  lineWidth: 1 as const,
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false
})

/** Main series data in the shape the chart type needs. */
const mainData = (bars: LwcCandle[], type: ChartType) => {
  if (type === 'line' || type === 'area') return bars.map((b) => ({ time: b.time, value: b.close }))
  if (type === 'heikin')
    return heikinAshi(bars).map((b) => ({ ...b, time: b.time as UTCTimestamp }))
  return bars
}

const toLine = (times: UTCTimestamp[], values: Point[]) =>
  times.map((time, i) => (values[i] === null ? { time } : { time, value: values[i] as number }))

const Chart = (props: Props) => {
  const view = useChartToolsStore((s) => s.view)
  // Funding only exists for perps; spot and outcome coins always show the price chart.
  const isPerp = !/^[@#+]/.test(props.selectedAsset) && !props.selectedAsset.includes('/')
  if (view === 'funding' && isPerp) return <FundingChart coin={props.selectedAsset} />
  return <PriceChart {...props} />
}

const PriceChart = ({ selectedAsset, selectedInterval }: Props) => {
  const chartContainerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null)

  // Raw candles and volumes, oldest first: the source for every transform below.
  const barsRef = useRef<LwcCandle[]>([])
  const volumesRef = useRef<number[]>([])

  const earliestBarTimeRef = useRef<number | null>(null)
  const loadingOlderRef = useRef(false)
  const wsCleanupRef = useRef<(() => void) | null>(null)
  const selectedAssetRef = useRef(selectedAsset)
  const selectedIntervalRef = useRef(selectedInterval)
  selectedAssetRef.current = selectedAsset
  selectedIntervalRef.current = selectedInterval

  const orderLinesRef = useRef<Map<number, { line: IPriceLine; order: OpenOrder }>>(new Map())
  const positionLineRef = useRef<IPriceLine | null>(null)
  const liquidationLineRef = useRef<IPriceLine | null>(null)
  const drawingLinesRef = useRef<IPriceLine[]>([])
  const drawingSeriesRef = useRef<ISeriesApi<'Line'>[]>([])
  const drawingRectsRef = useRef<RectanglePrimitive[]>([])
  const indicatorSeriesRef = useRef<{ ind: Indicator; series: ISeriesApi<SeriesType>[] }[]>([])
  const pendingTrendRef = useRef<{ time: number; price: number } | null>(null)
  const pendingRangeRef = useRef<number | 'all' | null>(null)
  // The measure tool's result: a dashed segment and a readout (not saved).
  const [measure, setMeasure] = useState<{
    from: { time: number; price: number }
    to: { time: number; price: number }
    label: string
  } | null>(null)
  const setSelectedInterval = useChartUIStore((s) => s.setSelectedInterval)

  const isHoveringRef = useRef(false)
  const setFocusedBar = useChartHoverStore((s) => s.setFocusedBar)

  const [chartReady, setChartReady] = useState(false)
  // Bumped when the bars are replaced (load, older page) or the main series is rebuilt,
  // so markers, indicators and drawings re-derive from the new data.
  const [dataVersion, setDataVersion] = useState(0)
  const [seriesVersion, setSeriesVersion] = useState(0)
  // A × beside each order line (cancel), kept level with its line.
  const [chips, setChips] = useState<{ oid: number; y: number; x: number; isBuy: boolean }[]>([])

  const { chartType, indicators, scale, tool, drawings, timezone } = useChartToolsStore(
    useShallow((s) => ({
      timezone: s.timezone,
      chartType: s.chartType,
      indicators: s.indicators,
      scale: s.scale,
      tool: s.tool,
      drawings: s.drawings[selectedAsset]
    }))
  )
  // The viewer's zone is unknown on the server (UTC on Railway), so the label is
  // filled in after mount; rendering it directly broke hydration (#418).
  const [zoneLabel, setZoneLabel] = useState('')
  useEffect(() => setZoneLabel(localZoneLabel()), [])
  const { showFillsOnChart, showPositionPnlOnChart } = useSettingsStore(
    useShallow((s) => ({
      showFillsOnChart: s.showFillsOnChart,
      showPositionPnlOnChart: s.showPositionPnlOnChart
    }))
  )
  const { data: fills } = useUserFills()
  const orderMarket = useOrderMarket()
  const orderMarketRef = useRef(orderMarket)
  orderMarketRef.current = orderMarket

  const {
    sdkInfoClient,
    subscribeToCandle,
    unsubscribeFromCandle,
    clearingHouseState,
    openOrders
  } = useHyperliquidStore(
    useShallow((state) => ({
      sdkInfoClient: state.sdkInfoClient,
      subscribeToCandle: state.subscribeToCandle,
      unsubscribeFromCandle: state.unsubscribeFromCandle,
      clearingHouseState: state.clearingHouseState,
      openOrders: state.openOrders
    }))
  )

  // Create chart once on mount, destroy on unmount.
  useEffect(() => {
    if (!chartContainerRef.current) return

    const chart = createChart(chartContainerRef.current, {
      autoSize: true,
      layout: {
        background: { color: BG_COLOR },
        textColor: TEXT_COLOR,
        panes: { separatorColor: BORDER_COLOR }
      },
      grid: {
        vertLines: { color: GRID_COLOR },
        horzLines: { color: GRID_COLOR }
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: BORDER_COLOR,
        rightOffset: 6
      },
      rightPriceScale: {
        borderColor: BORDER_COLOR,
        scaleMargins: { top: 0.1, bottom: 0.25 }
      },
      crosshair: {
        vertLine: { color: BORDER_COLOR, width: 1, style: LineStyle.Dashed },
        horzLine: { color: BORDER_COLOR, width: 1, style: LineStyle.Dashed }
      }
    })

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: 'volume',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false
    })
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.85, bottom: 0 }
    })

    chartRef.current = chart
    volumeSeriesRef.current = volumeSeries

    // Historical pagination — load older bars when user scrolls to the left edge.
    const timeScale = chart.timeScale()
    const onLogicalRange = (range: LogicalRange | null) => {
      if (!range || loadingOlderRef.current) return
      // Only paginate when the visible range extends past the earliest loaded bar.
      if (range.from < 0) void loadOlder()
    }
    timeScale.subscribeVisibleLogicalRangeChange(onLogicalRange)

    // Crosshair — push the hovered bar to the hover store so the OHLC readout
    // can show it. When the crosshair leaves, fall back to the last bar.
    const onCrosshairMove = (param: MouseEventParams<Time>) => {
      const bars = barsRef.current
      if (!param.time) {
        isHoveringRef.current = false
        if (bars.length > 0) setFocusedBar(bars[bars.length - 1])
        return
      }
      isHoveringRef.current = true
      // Always show the real OHLC (not Heikin-Ashi or a close-only line).
      const bar = bars.find((b) => b.time === param.time)
      if (bar) setFocusedBar(bar)
    }
    chart.subscribeCrosshairMove(onCrosshairMove)

    setChartReady(true)

    return () => {
      timeScale.unsubscribeVisibleLogicalRangeChange(onLogicalRange)
      chart.unsubscribeCrosshairMove(onCrosshairMove)
      chart.remove()
      chartRef.current = null
      mainSeriesRef.current = null
      volumeSeriesRef.current = null
      markersRef.current = null
      setChartReady(false)
      setFocusedBar(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // (Re)build the main series when the chart type changes. Price lines and
  // markers belong to the series, so their effects re-run via seriesVersion.
  useEffect(() => {
    const chart = chartRef.current
    if (!chartReady || !chart) return
    if (mainSeriesRef.current) {
      chart.removeSeries(mainSeriesRef.current)
      orderLinesRef.current.clear()
      positionLineRef.current = null
      liquidationLineRef.current = null
      drawingLinesRef.current = []
      drawingRectsRef.current = []
    }
    const candleColors = {
      upColor: UP_COLOR,
      downColor: DOWN_COLOR,
      borderVisible: false,
      wickUpColor: UP_COLOR,
      wickDownColor: DOWN_COLOR
    }
    let series: ISeriesApi<SeriesType>
    if (chartType === 'bars') {
      series = chart.addSeries(BarSeries, { upColor: UP_COLOR, downColor: DOWN_COLOR }, 0)
    } else if (chartType === 'line') {
      series = chart.addSeries(LineSeries, { color: ACCENT, lineWidth: 2 }, 0)
    } else if (chartType === 'area') {
      series = chart.addSeries(
        AreaSeries,
        {
          lineColor: ACCENT,
          topColor: 'rgba(255,107,53,0.35)',
          bottomColor: 'rgba(255,107,53,0)',
          lineWidth: 2
        },
        0
      )
    } else if (chartType === 'hollow') {
      series = chart.addSeries(
        CandlestickSeries,
        {
          ...candleColors,
          upColor: 'rgba(0,0,0,0)',
          borderVisible: true,
          borderUpColor: UP_COLOR,
          borderDownColor: DOWN_COLOR
        },
        0
      )
    } else {
      series = chart.addSeries(CandlestickSeries, candleColors, 0)
    }
    series.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.25 } })
    if (barsRef.current.length > 0) series.setData(mainData(barsRef.current, chartType))
    mainSeriesRef.current = series
    markersRef.current = createSeriesMarkers(series, [])
    setSeriesVersion((v) => v + 1)
  }, [chartReady, chartType])

  // Axis and crosshair times in the viewer's zone or UTC.
  useEffect(() => {
    const chart = chartRef.current
    if (!chartReady || !chart) return
    const utc = timezone === 'utc'
    chart.applyOptions({
      localization: { timeFormatter: (t: Time) => crosshairTime(utc)(t as number) },
      timeScale: {
        tickMarkFormatter: (t: Time, type: TickMarkType) => tickMark(utc)(t as number, type)
      }
    })
  }, [chartReady, timezone])

  /** Show the last `seconds` of history (older bars page in if needed). */
  const frameRange = (seconds: number | 'all') => {
    const chart = chartRef.current
    const last = barsRef.current.at(-1)?.time as number | undefined
    if (!chart || last === undefined) return
    if (seconds === 'all') chart.timeScale().fitContent()
    else
      chart
        .timeScale()
        .setVisibleRange({ from: (last - seconds) as UTCTimestamp, to: last as UTCTimestamp })
  }

  const pickRange = (preset: (typeof RANGE_PRESETS)[number]) => {
    if (preset.interval === selectedIntervalRef.current) frameRange(preset.seconds)
    else {
      pendingRangeRef.current = preset.seconds
      setSelectedInterval(preset.interval)
    }
  }

  // Price scale mode: normal / logarithmic / percentage.
  useEffect(() => {
    if (!chartReady || !mainSeriesRef.current) return
    mainSeriesRef.current.priceScale().applyOptions({
      mode:
        scale === 'log'
          ? PriceScaleMode.Logarithmic
          : scale === 'percent'
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal
    })
  }, [chartReady, scale, seriesVersion])

  /** Recompute indicator values; `full` re-sets every point, otherwise just the last one. */
  const refreshIndicators = (full: boolean) => {
    const bars = barsRef.current
    if (bars.length === 0) return
    const times = bars.map((b) => b.time)
    const closes = bars.map((b) => b.close)
    const last = bars.length - 1
    const push = (series: ISeriesApi<SeriesType>, values: Point[]) => {
      if (full) series.setData(toLine(times, values))
      else if (values[last] !== null)
        series.update({ time: times[last], value: values[last] as number })
    }
    for (const { ind, series } of indicatorSeriesRef.current) {
      const period = ind.period ?? 20
      if (ind.type === 'sma') push(series[0], sma(closes, period))
      else if (ind.type === 'ema') push(series[0], ema(closes, period))
      else if (ind.type === 'vwap')
        push(series[0], vwap(bars.map((b, i) => ({ ...b, volume: volumesRef.current[i] ?? 0 }))))
      else if (ind.type === 'rsi') push(series[0], rsi(closes, period))
      else if (ind.type === 'bb') {
        const { upper, mid, lower } = bollinger(closes, period)
        push(series[0], upper)
        push(series[1], mid)
        push(series[2], lower)
      } else if (ind.type === 'macd') {
        const { line, signal, hist } = macd(closes)
        push(series[0], line)
        push(series[1], signal)
        if (full) {
          series[2].setData(
            times.map((time, i) =>
              hist[i] === null
                ? { time }
                : {
                    time,
                    value: hist[i] as number,
                    color: (hist[i] as number) >= 0 ? UP_COLOR : DOWN_COLOR
                  }
            )
          )
        } else if (hist[last] !== null) {
          const v = hist[last] as number
          series[2].update({ time: times[last], value: v, color: v >= 0 ? UP_COLOR : DOWN_COLOR })
        }
      }
    }
  }

  // Indicator series: overlays share the price pane; RSI and MACD get a pane each.
  useEffect(() => {
    const chart = chartRef.current
    if (!chartReady || !chart) return
    for (const { series } of indicatorSeriesRef.current)
      series.forEach((s) => chart.removeSeries(s))
    indicatorSeriesRef.current = []
    // Drop oscillator panes left empty (pane 0 holds the price series).
    for (let i = chart.panes().length - 1; i > 0; i--) {
      if (chart.panes()[i].getSeries().length === 0) chart.removePane(i)
    }
    let nextPane = 1
    indicators.forEach((ind, n) => {
      const color = INDICATOR_COLORS[n % INDICATOR_COLORS.length]
      const series: ISeriesApi<SeriesType>[] = []
      if (ind.type === 'sma' || ind.type === 'ema' || ind.type === 'vwap') {
        series.push(chart.addSeries(LineSeries, lineOpts(color), 0))
      } else if (ind.type === 'bb') {
        series.push(chart.addSeries(LineSeries, lineOpts(color), 0))
        series.push(
          chart.addSeries(LineSeries, { ...lineOpts(color), lineStyle: LineStyle.Dashed }, 0)
        )
        series.push(chart.addSeries(LineSeries, lineOpts(color), 0))
      } else if (ind.type === 'rsi') {
        const pane = nextPane++
        const s = chart.addSeries(LineSeries, { ...lineOpts(color), lastValueVisible: true }, pane)
        s.createPriceLine({
          price: 70,
          color: TEXT_COLOR,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: ''
        })
        s.createPriceLine({
          price: 30,
          color: TEXT_COLOR,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: ''
        })
        series.push(s)
      } else if (ind.type === 'macd') {
        const pane = nextPane++
        series.push(
          chart.addSeries(LineSeries, { ...lineOpts('#3b82f6'), lastValueVisible: true }, pane)
        )
        series.push(chart.addSeries(LineSeries, lineOpts('#f59e0b'), pane))
        series.push(
          chart.addSeries(
            HistogramSeries,
            { priceLineVisible: false, lastValueVisible: false },
            pane
          )
        )
      }
      indicatorSeriesRef.current.push({ ind, series })
    })
    // A fifth of the chart each, so a phone-height chart keeps room for price.
    const paneHeight = Math.max(
      60,
      Math.min(
        OSCILLATOR_PANE_HEIGHT,
        Math.floor((chartContainerRef.current?.clientHeight ?? 500) * 0.2)
      )
    )
    chart.panes().forEach((p, i) => i > 0 && p.setHeight(paneHeight))
    refreshIndicators(true)
    chartContainerRef.current?.setAttribute('data-panes', String(chart.panes().length))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartReady, indicators, dataVersion])

  // Load history + subscribe to WS on symbol/interval change.
  useEffect(() => {
    if (!chartReady || !selectedAsset || selectedAsset.trim() === '' || !sdkInfoClient) return
    const volumeSeries = volumeSeriesRef.current
    if (!volumeSeries || !mainSeriesRef.current) return

    let cancelled = false
    const hlInterval = toHyperliquidInterval(selectedInterval)
    const intervalSec = intervalToSeconds(selectedInterval)
    pendingTrendRef.current = null

    const load = async () => {
      const now = Date.now()
      const startTime = now - HISTORY_PAGE_BARS * intervalSec * 1000
      try {
        const raw = await sdkInfoClient.candleSnapshot({
          coin: selectedAsset,
          interval: hlInterval,
          startTime,
          endTime: now
        })
        if (cancelled) return

        const mapped = raw.map(toLwcBar)
        const candles = mapped.map((m) => m.candle)
        const volumes = mapped.map((m) => m.volume)
        barsRef.current = candles
        volumesRef.current = volumes.map((v) => v.value)

        mainSeriesRef.current?.setData(mainData(candles, useChartToolsStore.getState().chartType))
        volumeSeries.setData(volumes)

        earliestBarTimeRef.current = candles.length > 0 ? (candles[0].time as number) : null

        // Expose for debugging + e2e assertions.
        if (chartContainerRef.current && candles.length > 0) {
          chartContainerRef.current.setAttribute(
            'data-last-bar',
            JSON.stringify(candles[candles.length - 1])
          )
          chartContainerRef.current.setAttribute('data-bar-count', String(candles.length))
        }

        // Seed the OHLC readout with the last bar (unless the user is hovering).
        if (candles.length > 0 && !isHoveringRef.current) {
          setFocusedBar(candles[candles.length - 1])
        }

        // Frame a range preset picked before this interval loaded; otherwise fit everything.
        const range = pendingRangeRef.current
        pendingRangeRef.current = null
        if (range && candles.length > 0) frameRange(range)
        else chartRef.current?.timeScale().fitContent()
        setDataVersion((v) => v + 1)
      } catch (err) {
        console.error('Chart: history load failed', err)
      }
    }

    const candleHandler = (payload: hl.CandleWsEvent) => {
      if (cancelled) return
      const { candle, volume } = toLwcBar(payload)
      try {
        const bars = barsRef.current
        const lastTime = bars.length ? bars[bars.length - 1].time : -1
        if (candle.time < lastTime) return
        const isNewBar = candle.time > lastTime
        if (isNewBar) {
          bars.push(candle)
          volumesRef.current.push(volume.value)
        } else {
          bars[bars.length - 1] = candle
          volumesRef.current[volumesRef.current.length - 1] = volume.value
        }
        const currentType = useChartToolsStore.getState().chartType
        const series = mainSeriesRef.current
        if (series) {
          if (currentType === 'heikin') {
            // Heikin-Ashi opens depend on the previous HA bar; derive from the tail.
            const tail = heikinAshi(bars).at(-1)!
            series.update({ ...tail, time: tail.time as UTCTimestamp })
          } else if (currentType === 'line' || currentType === 'area') {
            series.update({ time: candle.time, value: candle.close })
          } else {
            series.update(candle)
          }
        }
        volumeSeries.update(volume)
        refreshIndicators(false)
        if (chartContainerRef.current) {
          chartContainerRef.current.setAttribute('data-last-bar', JSON.stringify(candle))
        }
        // Update the OHLC readout only when the user isn't hovering — otherwise
        // their hovered bar would get overwritten by every WS tick.
        if (!isHoveringRef.current) {
          setFocusedBar(candle)
        }
        // A new bar can carry fills that had no bar to sit on yet.
        if (isNewBar) setDataVersion((v) => v + 1)
      } catch (err) {
        console.error('Chart: realtime update failed', err)
      }
    }

    void load().then(() => {
      if (cancelled) return
      subscribeToCandle(selectedAsset, hlInterval, candleHandler)
      wsCleanupRef.current = () => {
        void unsubscribeFromCandle(selectedAsset, hlInterval).catch((e) =>
          console.error('Chart: unsubscribe failed', e)
        )
      }
    })

    return () => {
      cancelled = true
      wsCleanupRef.current?.()
      wsCleanupRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    chartReady,
    selectedAsset,
    selectedInterval,
    sdkInfoClient,
    subscribeToCandle,
    unsubscribeFromCandle
  ])

  // Historical pagination: prepend older bars when scrolled to the left edge.
  const loadOlder = async () => {
    const series = mainSeriesRef.current
    const volumeSeries = volumeSeriesRef.current
    const store = useHyperliquidStore.getState()
    const client = store.sdkInfoClient
    const earliest = earliestBarTimeRef.current
    const asset = selectedAssetRef.current
    const interval = selectedIntervalRef.current
    if (!series || !volumeSeries || !client || !earliest || !asset) return

    loadingOlderRef.current = true
    try {
      const hlInterval = toHyperliquidInterval(interval)
      const intervalSec = intervalToSeconds(interval)
      const endTime = earliest * 1000 - 1
      const startTime = endTime - HISTORY_PAGE_BARS * intervalSec * 1000
      const raw = await client.candleSnapshot({
        coin: asset,
        interval: hlInterval,
        startTime,
        endTime
      })
      if (raw.length === 0 || asset !== selectedAssetRef.current) return

      const mapped = raw.map(toLwcBar).filter((m) => (m.candle.time as number) < earliest)
      if (mapped.length === 0) return

      barsRef.current = [...mapped.map((m) => m.candle), ...barsRef.current]
      volumesRef.current = [...mapped.map((m) => m.volume.value), ...volumesRef.current]
      const currentVolumes = volumeSeries.data() as unknown as {
        time: UTCTimestamp
        value: number
        color?: string
      }[]

      // Price lines survive setData.
      series.setData(mainData(barsRef.current, useChartToolsStore.getState().chartType))
      volumeSeries.setData([
        ...mapped.map((m) => m.volume),
        ...currentVolumes.map((v) => ({ ...v, color: v.color ?? UP_COLOR }))
      ])

      earliestBarTimeRef.current = mapped[0].candle.time as number
      chartContainerRef.current?.setAttribute('data-bar-count', String(barsRef.current.length))
      setDataVersion((v) => v + 1)
    } catch (err) {
      console.error('Chart: loadOlder failed', err)
    } finally {
      loadingOlderRef.current = false
    }
  }

  // Fill markers: your buys and sells on this coin.
  useEffect(() => {
    const markers = markersRef.current
    if (!chartReady || !markers) return
    if (!showFillsOnChart) {
      markers.setMarkers([])
      chartContainerRef.current?.setAttribute('data-fill-markers', '0')
      return
    }
    const barTimes = barsRef.current.map((b) => b.time as number)
    const list = fillMarkers(fills ?? [], selectedAsset, barTimes)
    markers.setMarkers(
      list.map((m) => ({
        time: m.time as UTCTimestamp,
        position: m.side === 'B' ? ('belowBar' as const) : ('aboveBar' as const),
        shape: m.side === 'B' ? ('arrowUp' as const) : ('arrowDown' as const),
        color: m.side === 'B' ? UP_COLOR : DOWN_COLOR,
        text: `${m.side === 'B' ? 'B' : 'S'}${m.count > 1 ? `×${m.count}` : ''}`,
        size: 1
      }))
    )
    chartContainerRef.current?.setAttribute('data-fill-markers', String(list.length))
  }, [chartReady, fills, selectedAsset, showFillsOnChart, dataVersion, seriesVersion])

  // Open-order lines, one per order (limits, TP/SL, trailing stops).
  useEffect(() => {
    const series = mainSeriesRef.current
    if (!chartReady || !series) return
    const mine = openOrders.filter((o) => o.coin === selectedAsset)
    const keep = new Set(mine.map((o) => o.oid))
    for (const [oid, { line }] of orderLinesRef.current) {
      if (!keep.has(oid)) {
        series.removePriceLine(line)
        orderLinesRef.current.delete(oid)
      }
    }
    for (const order of mine) {
      const spec = orderLineSpec(order)
      const options = {
        price: spec.price,
        color: spec.isBuy ? UP_COLOR : DOWN_COLOR,
        lineWidth: 1 as const,
        lineStyle: spec.dashed ? LineStyle.Dashed : LineStyle.Solid,
        axisLabelVisible: true,
        title: spec.label
      }
      const existing = orderLinesRef.current.get(order.oid)
      if (existing) {
        existing.line.applyOptions(options)
        existing.order = order
      } else {
        orderLinesRef.current.set(order.oid, { line: series.createPriceLine(options), order })
      }
    }
    chartContainerRef.current?.setAttribute('data-order-lines', String(orderLinesRef.current.size))
  }, [openOrders, selectedAsset, chartReady, seriesVersion])

  // Position entry (with live PnL) and liquidation lines.
  useEffect(() => {
    const series = mainSeriesRef.current
    if (!chartReady || !series) return
    const p = clearingHouseState?.assetPositions?.find(
      (ap) => ap.position.coin === selectedAsset
    )?.position
    if (!p || Number(p.szi) === 0) {
      if (positionLineRef.current) series.removePriceLine(positionLineRef.current)
      if (liquidationLineRef.current) series.removePriceLine(liquidationLineRef.current)
      positionLineRef.current = null
      liquidationLineRef.current = null
      return
    }
    const isLong = Number(p.szi) > 0
    const title = `${isLong ? 'Long' : 'Short'} ${p.szi}${
      showPositionPnlOnChart ? ` · ${formatPnl(Number(p.unrealizedPnl))}` : ''
    }`
    const entry = {
      price: Number(p.entryPx),
      color: isLong ? UP_COLOR : DOWN_COLOR,
      lineWidth: 2 as const,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title
    }
    if (positionLineRef.current) positionLineRef.current.applyOptions(entry)
    else positionLineRef.current = series.createPriceLine(entry)

    const liqPx = Number(p.liquidationPx)
    if (Number.isFinite(liqPx) && liqPx > 0) {
      const liq = {
        price: liqPx,
        color: '#ff9800',
        lineWidth: 1 as const,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'Liq.'
      }
      if (liquidationLineRef.current) liquidationLineRef.current.applyOptions(liq)
      else liquidationLineRef.current = series.createPriceLine(liq)
    } else if (liquidationLineRef.current) {
      series.removePriceLine(liquidationLineRef.current)
      liquidationLineRef.current = null
    }
  }, [clearingHouseState, chartReady, selectedAsset, showPositionPnlOnChart, seriesVersion])

  // Drawings: horizontal lines are price lines; trend lines are two-point line
  // series; rectangles are primitives on the main series.
  useEffect(() => {
    const chart = chartRef.current
    const series = mainSeriesRef.current
    if (!chartReady || !chart || !series) return
    drawingLinesRef.current.forEach((l) => series.removePriceLine(l))
    drawingSeriesRef.current.forEach((s) => chart.removeSeries(s))
    drawingRectsRef.current.forEach((r) => series.detachPrimitive(r))
    drawingLinesRef.current = []
    drawingSeriesRef.current = []
    drawingRectsRef.current = []
    const barTimes = barsRef.current.map((b) => b.time as number)
    for (const d of drawings ?? []) {
      if (d.kind === 'hline') {
        drawingLinesRef.current.push(
          series.createPriceLine({
            price: d.price,
            color: DRAW_COLOR,
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: ''
          })
        )
      } else {
        const a = snapToBar(barTimes, d.from.time)
        const b = snapToBar(barTimes, d.to.time)
        if (a === null || b === null) continue
        // A rectangle may sit on one bar (a thin box); a line needs two.
        if (d.kind === 'rect') {
          const rect = new RectanglePrimitive(
            { time: a, price: d.from.price },
            { time: b, price: d.to.price },
            DRAW_COLOR
          )
          series.attachPrimitive(rect)
          drawingRectsRef.current.push(rect)
          continue
        }
        if (a === b) continue
        const pts = [
          { time: a as UTCTimestamp, value: d.from.price },
          { time: b as UTCTimestamp, value: d.to.price }
        ]
        if (d.kind === 'ray') {
          // On through the second point to the edge of the loaded bars.
          const edge = b > a ? barTimes[barTimes.length - 1] : barTimes[0]
          if (edge !== b) {
            pts.push({
              time: edge as UTCTimestamp,
              value: extendLine(
                { time: a, price: d.from.price },
                { time: b, price: d.to.price },
                edge
              )
            })
          }
        }
        pts.sort((x, y) => x.time - y.time)
        const s = chart.addSeries(LineSeries, { ...lineOpts(DRAW_COLOR), lineWidth: 2 }, 0)
        s.setData(pts)
        drawingSeriesRef.current.push(s)
      }
    }
    chartContainerRef.current?.setAttribute('data-drawings', String((drawings ?? []).length))
  }, [chartReady, drawings, dataVersion, seriesVersion])

  // Clicks place drawings while a drawing tool is active. Read from the DOM, not
  // lightweight-charts' click events: those drop a second click that comes
  // within 500 ms but lands elsewhere, which is how people draw a trend line.
  useEffect(() => {
    const el = chartContainerRef.current
    const chart = chartRef.current
    if (!chartReady || !el || !chart) return
    let down: { x: number; y: number } | null = null
    const pos = (e: MouseEvent) => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const onDown = (e: MouseEvent) => {
      if (e.button === 0 && useChartToolsStore.getState().tool !== 'none') down = pos(e)
    }
    const onUp = (e: MouseEvent) => {
      const st = useChartToolsStore.getState()
      const series = mainSeriesRef.current
      const start = down
      down = null
      if (!start || st.tool === 'none' || !series) return
      const p = pos(e)
      // A drag pans the chart; only a click places a point.
      if (Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > 4) return
      // Only the price pane (oscillator panes sit below it).
      if (p.y > chart.panes()[0].getHeight()) return
      const price = series.coordinateToPrice(p.y)
      if (price === null) return
      const time =
        (chart.timeScale().coordinateToTime(p.x) as number | null) ??
        (barsRef.current.at(-1)?.time as number | undefined)
      if (time === undefined) return
      const coin = selectedAssetRef.current
      const id = `${Date.now().toString(36)}`
      if (st.tool === 'hline') {
        st.addDrawing(coin, { id, kind: 'hline', price })
        st.setTool('none')
      } else if (!pendingTrendRef.current) {
        pendingTrendRef.current = { time, price }
        if (st.tool === 'measure') setMeasure(null)
      } else if (st.tool === 'measure') {
        const from = pendingTrendRef.current
        const times = barsRef.current.map((bar) => bar.time as number)
        const bars = Math.abs(
          barIndexAtOrBefore(times, time) - barIndexAtOrBefore(times, from.time)
        )
        setMeasure({ from, to: { time, price }, label: measureLabel(from, { time, price }, bars) })
        pendingTrendRef.current = null
        st.setTool('none')
      } else {
        st.addDrawing(coin, {
          id,
          kind: st.tool === 'ray' ? 'ray' : st.tool === 'rect' ? 'rect' : 'trend',
          from: pendingTrendRef.current,
          to: { time, price }
        })
        pendingTrendRef.current = null
        st.setTool('none')
      }
    }
    el.addEventListener('mousedown', onDown, true)
    el.addEventListener('mouseup', onUp)
    return () => {
      el.removeEventListener('mousedown', onDown, true)
      el.removeEventListener('mouseup', onUp)
    }
  }, [chartReady])

  useEffect(() => {
    if (tool === 'none') pendingTrendRef.current = null
  }, [tool])

  // Draw the measured segment; switching market or interval clears it.
  useEffect(() => {
    const chart = chartRef.current
    if (!chartReady || !chart || !measure) return
    const times = barsRef.current.map((b) => b.time as number)
    const a = snapToBar(times, measure.from.time)
    const b = snapToBar(times, measure.to.time)
    if (a === null || b === null || a === b) return
    const s = chart.addSeries(
      LineSeries,
      { ...lineOpts('#e5e7eb'), lineStyle: LineStyle.Dashed },
      0
    )
    s.setData(
      [
        { time: a as UTCTimestamp, value: measure.from.price },
        { time: b as UTCTimestamp, value: measure.to.price }
      ].sort((x, y) => x.time - y.time)
    )
    return () => chart.removeSeries(s)
  }, [chartReady, measure, dataVersion])

  useEffect(() => setMeasure(null), [selectedAsset, selectedInterval])

  // Drag an order line to move the order (limit price or trigger price).
  useEffect(() => {
    const el = chartContainerRef.current
    const chart = chartRef.current
    if (!chartReady || !el || !chart) return
    let drag: { oid: number; startY: number; field: 'price' | 'triggerPx'; label: string } | null =
      null

    const yOf = (e: MouseEvent) => e.clientY - el.getBoundingClientRect().top
    const lineNear = (y: number) => {
      const series = mainSeriesRef.current
      if (!series) return null
      for (const [oid, { line, order }] of orderLinesRef.current) {
        const spec = orderLineSpec(order)
        if (!spec.drag) continue
        const ly = series.priceToCoordinate(line.options().price)
        if (ly !== null && Math.abs(ly - y) <= GRAB_PX) return { oid, spec }
      }
      return null
    }
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || useChartToolsStore.getState().tool !== 'none') return
      const hit = lineNear(yOf(e))
      if (!hit || !hit.spec.drag) return
      e.preventDefault()
      e.stopPropagation()
      drag = { oid: hit.oid, startY: yOf(e), field: hit.spec.drag, label: hit.spec.label }
      chart.applyOptions({ handleScroll: false, handleScale: false })
    }
    const onMove = (e: MouseEvent) => {
      const series = mainSeriesRef.current
      if (!series) return
      if (!drag) {
        el.style.cursor =
          useChartToolsStore.getState().tool !== 'none'
            ? 'crosshair'
            : lineNear(yOf(e))
              ? 'ns-resize'
              : ''
        return
      }
      const price = series.coordinateToPrice(yOf(e))
      const entry = orderLinesRef.current.get(drag.oid)
      if (price === null || !entry) return
      entry.line.applyOptions({ price, title: `${drag.label} → ${price.toPrecision(6)}` })
    }
    const onUp = async (e: MouseEvent) => {
      if (!drag) return
      const d = drag
      drag = null
      chart.applyOptions({ handleScroll: true, handleScale: true })
      const series = mainSeriesRef.current
      const entry = orderLinesRef.current.get(d.oid)
      if (!series || !entry) return
      const spec = orderLineSpec(entry.order)
      const reset = () => entry.line.applyOptions({ price: spec.price, title: spec.label })
      const price = series.coordinateToPrice(yOf(e))
      if (price === null || Math.abs(yOf(e) - d.startY) < 3) return reset()
      const store = useHyperliquidStore.getState()
      const problem = dragProblem(entry.order, d.field, price, {
        midPx: Number(store.allMids[entry.order.coin]),
        markPx: (() => {
          const i = store.perpsMeta?.universe.findIndex((u) => u.name === entry.order.coin) ?? -1
          return Number(
            (i >= 0 ? store.perpAssetContext[i]?.markPx : null) ?? store.allMids[entry.order.coin]
          )
        })()
      })
      if (problem) {
        toast.error(problem)
        return reset()
      }
      const market = orderMarketRef.current(entry.order.coin)
      if (!market) return reset()
      // A chase re-prices its own order; a manual move ends the chase first.
      if (chaseEngine.isChaseCloid(entry.order.cloid)) {
        chaseEngine.detachByCloid(
          entry.order.cloid!,
          'The order was moved on the chart, so the chase stopped'
        )
      }
      const ok = await modifyOpenOrder({
        client: store.sdkL1ActionClient,
        order: entry.order,
        market,
        edits: d.field === 'price' ? { price } : { triggerPx: price },
        midPx: Number(store.allMids[entry.order.coin])
      })
      if (!ok) reset()
    }
    el.addEventListener('mousedown', onDown, true)
    el.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      el.removeEventListener('mousedown', onDown, true)
      el.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [chartReady])

  // Keep the cancel chips on their lines through pans, zooms and autoscale.
  useEffect(() => {
    if (!chartReady) return
    let frame = 0
    let last = ''
    const tick = () => {
      const chart = chartRef.current
      const series = mainSeriesRef.current
      if (chart && series) {
        const paneHeight = chart.panes()[0]?.getHeight() ?? 0
        const x = chart.timeScale().width() - 20
        const next: { oid: number; y: number; x: number; isBuy: boolean }[] = []
        for (const [oid, { line, order }] of orderLinesRef.current) {
          const y = series.priceToCoordinate(line.options().price)
          if (y !== null && y > 8 && y < paneHeight - 8)
            next.push({ oid, y: Math.round(y), x, isBuy: order.side === 'B' })
        }
        const key = JSON.stringify(next)
        if (key !== last) {
          last = key
          setChips(next)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [chartReady])

  const cancelFromChart = async (oid: number) => {
    const entry = orderLinesRef.current.get(oid)
    const store = useHyperliquidStore.getState()
    if (!entry) return
    if (!store.sdkL1ActionClient) {
      toast.error('Enable trading to cancel orders')
      return
    }
    const market = orderMarketRef.current(entry.order.coin)
    if (!market) return
    if (chaseEngine.isChaseCloid(entry.order.cloid)) {
      chaseEngine.detachByCloid(entry.order.cloid!, 'The order was cancelled from the chart')
    }
    const toastId = toast.loading('Cancelling order...')
    try {
      await store.sdkL1ActionClient.cancel({ cancels: [{ a: market.assetId, o: oid }] })
      toast.success('Order cancelled', { id: toastId })
    } catch (error) {
      toastSdkError(error, 'Error cancelling order', { id: toastId })
    }
  }

  return (
    <div className="rounded-md p-2 bg-secondary w-full h-full md:h-[576px] xl:h-full flex flex-col gap-1">
      <div className="relative w-full flex-1 min-h-0">
        <div ref={chartContainerRef} className="w-full h-full" data-testid="lwc-chart" />
        {chips.map((c) => (
          <button
            key={c.oid}
            type="button"
            aria-label="Cancel order"
            title="Cancel order"
            data-testid={`chart-cancel-${c.oid}`}
            onClick={() => void cancelFromChart(c.oid)}
            className={cn(
              'absolute z-10 size-4 rounded-sm text-[11px] leading-none flex items-center justify-center text-white hover:brightness-125',
              c.isBuy ? 'bg-green' : 'bg-red'
            )}
            style={{ top: c.y - 8, left: c.x }}
          >
            {'×'}
          </button>
        ))}
      </div>
      <div
        className="flex items-center justify-between text-[11px] text-white/60"
        data-testid="chart-range-bar"
      >
        <div className="flex items-center gap-1">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              data-testid={`chart-range-${p.label}`}
              className="px-1.5 py-0.5 rounded hover:bg-white/10 hover:text-white"
              onClick={() => pickRange(p)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {measure && (
          <button
            type="button"
            data-testid="chart-measure"
            title="Clear the measurement"
            className={cn(
              'px-1.5 rounded hover:bg-white/10',
              measure.to.price >= measure.from.price ? 'text-green' : 'text-red'
            )}
            onClick={() => setMeasure(null)}
          >
            {`${measure.label} ×`}
          </button>
        )}
        <button
          type="button"
          data-testid="chart-timezone"
          title="Show times in UTC or your local time zone"
          className="px-1.5 py-0.5 rounded hover:bg-white/10 hover:text-white"
          onClick={() =>
            useChartToolsStore.getState().setTimezone(timezone === 'utc' ? 'local' : 'utc')
          }
        >
          {timezone === 'utc' ? 'UTC' : zoneLabel}
        </button>
      </div>
    </div>
  )
}

/** "UTC+5:30"-style label for the viewer's zone. */
const localZoneLabel = () => {
  const offset = -new Date().getTimezoneOffset()
  if (offset === 0) return 'UTC (local)'
  const h = Math.floor(Math.abs(offset) / 60)
  const m = Math.abs(offset) % 60
  return `UTC${offset > 0 ? '+' : '-'}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

export default Chart
