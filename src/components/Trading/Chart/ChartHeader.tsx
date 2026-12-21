'use client'
import IntervalSelector from './IntervalSelector'
import OhlcReadout from './OhlcReadout'
import ChartToolbar from './ChartToolbar'
import { useChartToolsStore } from '@/store/ChartToolsStore'

const ChartHeader = ({ coin }: { coin?: string }) => {
  const isPerp = !!coin && !/^[@#+]/.test(coin) && !coin.includes('/')
  const fundingView = useChartToolsStore((s) => s.view === 'funding') && isPerp
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {!fundingView && <IntervalSelector />}
        {coin && <ChartToolbar coin={coin} />}
      </div>
      {!fundingView && <OhlcReadout />}
    </div>
  )
}

export default ChartHeader
