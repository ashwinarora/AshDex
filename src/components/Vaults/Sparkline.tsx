/** A tiny PnL line: green when the period ended up, red when down. */
const Sparkline = ({
  points,
  width = 80,
  height = 24
}: {
  points: number[]
  width?: number
  height?: number
}) => {
  if (points.length < 2) return <span className="text-white/30">{'--'}</span>
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const d = points
    .map(
      (p, i) =>
        `${((i / (points.length - 1)) * width).toFixed(1)},${(height - ((p - min) / span) * height).toFixed(1)}`
    )
    .join(' ')
  const up = points[points.length - 1] >= points[0]
  return (
    <svg width={width} height={height} aria-hidden>
      <polyline points={d} fill="none" stroke={up ? '#10b981' : '#f43f5e'} strokeWidth={1.5} />
    </svg>
  )
}

export default Sparkline
