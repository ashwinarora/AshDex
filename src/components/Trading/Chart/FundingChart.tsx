'use client'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createChart, HistogramSeries, LineSeries, type UTCTimestamp } from 'lightweight-charts'
import { cn } from '@/lib/utils'
import { useHyperliquidStore } from '@/store/HyperliquidStore'

const DAYS = 30
// fundingHistory returns at most 500 rows per call (≈ 20 days of hourly funding).
const MAX_PAGES = 4

// Hyperliquid pays funding hourly; show it per hour, per 8 h (CEX convention) or annualised.
const UNITS = { '1h': 1, '8h': 8, APR: 24 * 365 } as const
type Unit = keyof typeof UNITS

/** Hourly funding history for a perp (last 30 days), as % per hour, with the average and APR. */
const FundingChart = ({ coin }: { coin: string }) => {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const containerRef = useRef<HTMLDivElement>(null)
  const [unit, setUnit] = useState<Unit>('1h')

  const { data, isLoading } = useQuery({
    queryKey: ['fundingHistory', coin],
    enabled: !!sdkInfoClient,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows: { time: number; fundingRate: string }[] = []
      let start = Date.now() - DAYS * 86_400_000
      for (let page = 0; page < MAX_PAGES; page++) {
        const batch = await sdkInfoClient!.fundingHistory({ coin, startTime: start })
        rows.push(...batch)
        if (batch.length < 500) break
        start = batch[batch.length - 1].time + 1
      }
      return rows
    }
  })

  useEffect(() => {
    const el = containerRef.current
    if (!el || !data || data.length === 0) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: '#0f1216' }, textColor: '#8b929e' },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.05)' },
        horzLines: { color: 'rgba(255,255,255,0.05)' }
      },
      timeScale: { timeVisible: true, borderColor: '#232830' },
      rightPriceScale: { borderColor: '#232830' }
    })
    const mult = UNITS[unit] * 100
    const decimals = unit === 'APR' ? 2 : 4
    const series = chart.addSeries(HistogramSeries, {
      priceFormat: {
        type: 'custom',
        formatter: (v: number) => `${v.toFixed(decimals)}%`,
        minMove: 0.0001
      }
    })
    // Cumulative funding (what a 1x position paid or earned over the window), on the left scale.
    const cumulative = chart.addSeries(LineSeries, {
      color: '#ff6b35',
      lineWidth: 2,
      priceScaleId: 'left',
      priceLineVisible: false,
      priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(3)}%`, minMove: 0.001 }
    })
    chart.priceScale('left').applyOptions({ visible: true, borderColor: '#232830' })
    const byTime = new Map<number, number>()
    for (const r of data) byTime.set(Math.floor(r.time / 1000), Number(r.fundingRate))
    const rows = [...byTime.entries()].sort((a, b) => a[0] - b[0])
    series.setData(
      rows.map(([time, rate]) => ({
        time: time as UTCTimestamp,
        value: rate * mult,
        color: rate >= 0 ? '#10b981' : '#f43f5e'
      }))
    )
    let sum = 0
    cumulative.setData(
      rows.map(([time, rate]) => {
        sum += rate * 100
        return { time: time as UTCTimestamp, value: sum }
      })
    )
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [data, unit])

  const avg =
    data && data.length ? data.reduce((a, r) => a + Number(r.fundingRate), 0) / data.length : null

  return (
    <div
      className="rounded-md p-2 bg-secondary w-full h-full md:h-[576px] xl:h-full flex flex-col gap-1"
      data-testid="funding-chart"
    >
      <div className="flex items-center gap-4 text-xs text-white/70 px-1 flex-wrap">
        <span>{`Funding, last ${DAYS} days`}</span>
        <span className="flex items-center rounded bg-white/10">
          {(Object.keys(UNITS) as Unit[]).map((u) => (
            <button
              key={u}
              type="button"
              data-testid={`funding-unit-${u}`}
              onClick={() => setUnit(u)}
              className={cn(
                'px-2 py-0.5 rounded',
                unit === u ? 'bg-primary text-white' : 'text-white/70'
              )}
            >
              {u}
            </button>
          ))}
        </span>
        <span className="text-[#ff6b35]">{'— cumulative (left)'}</span>
        {avg !== null && (
          <>
            <span>
              {'Avg '}
              <span
                className={avg >= 0 ? 'text-green' : 'text-red'}
              >{`${(avg * 100).toFixed(4)}%`}</span>
            </span>
            <span>
              {'APR '}
              <span
                className={avg >= 0 ? 'text-green' : 'text-red'}
              >{`${(avg * 24 * 365 * 100).toFixed(2)}%`}</span>
            </span>
          </>
        )}
      </div>
      {isLoading ? (
        <div className="flex-1 flex items-center justify-center text-xs text-white/50">
          {'Loading funding…'}
        </div>
      ) : !data || data.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-white/50">
          {'No funding history for this market yet'}
        </div>
      ) : (
        <div ref={containerRef} className="flex-1 min-h-0" />
      )}
    </div>
  )
}

export default FundingChart
