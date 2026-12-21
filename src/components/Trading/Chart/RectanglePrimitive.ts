import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp
} from 'lightweight-charts'
import { rectFromCorners } from './chartModel'

type Corner = { time: number; price: number }
type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]

/**
 * A box between two time/price corners on the price pane: a light fill under
 * the candles and an outline. The corners are converted on every repaint, so
 * the box follows panning, zooming and price-scale changes.
 */
export class RectanglePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private readonly view: IPrimitivePaneView

  constructor(
    private readonly from: Corner,
    private readonly to: Corner,
    private readonly color: string
  ) {
    this.view = { zOrder: () => 'bottom', renderer: () => this.renderer() }
  }

  attached({ chart, series }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.series = series
  }

  detached() {
    this.chart = null
    this.series = null
  }

  paneViews() {
    return [this.view]
  }

  private renderer(): IPrimitivePaneRenderer | null {
    const { chart, series } = this
    if (!chart || !series) return null
    const timeScale = chart.timeScale()
    const box = rectFromCorners(
      {
        x: timeScale.timeToCoordinate(this.from.time as UTCTimestamp),
        y: series.priceToCoordinate(this.from.price)
      },
      {
        x: timeScale.timeToCoordinate(this.to.time as UTCTimestamp),
        y: series.priceToCoordinate(this.to.price)
      }
    )
    if (!box) return null
    const color = this.color
    return {
      draw: (target: DrawTarget) =>
        target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
          const x = Math.round(box.x * horizontalPixelRatio)
          const y = Math.round(box.y * verticalPixelRatio)
          const width = Math.round(box.width * horizontalPixelRatio)
          const height = Math.round(box.height * verticalPixelRatio)
          context.globalAlpha = 0.15
          context.fillStyle = color
          context.fillRect(x, y, width, height)
          context.globalAlpha = 1
          context.lineWidth = Math.max(1, Math.round(horizontalPixelRatio))
          context.strokeStyle = color
          context.strokeRect(x, y, width, height)
        })
    }
  }
}
