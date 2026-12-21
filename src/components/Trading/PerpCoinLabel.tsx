import { splitPerpCoin } from '@/utils/hip3'

/** `xyz:TSLA` → "TSLA" with an "xyz" dex badge; main-dex coins render as-is. */
const PerpCoinLabel = ({ coin }: { coin: string }) => {
  const { dex, base } = splitPerpCoin(coin)
  if (!dex) return <>{coin}</>
  return (
    <span className="inline-flex items-center gap-1">
      {base}
      <span className="px-1 rounded bg-primary/15 text-[10px] text-primary">{dex}</span>
    </span>
  )
}

export default PerpCoinLabel
