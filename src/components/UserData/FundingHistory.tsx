'use client'
import { useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useQuery } from '@tanstack/react-query'
import { useHistoryExport, useHistoryFilters } from './component/HistoryToolbar'
import { csvName, passesFilters } from '@/utils/historyFilters'
import { IconPercentage } from '@tabler/icons-react'
import WalletNotConnected from '@/components/ConnectWalletModal/DisconnectedWalletState'
import { useHasTradingAccount, useTradingAccount } from '@/hooks/useTradingAccount'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { formatTimestamp } from '@/utils/format'
import { downloadCsv, toCsv } from '@/utils/csv'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import PerpCoinLabel from '@/components/Trading/PerpCoinLabel'

type FundingRow = {
  time: number
  coin: string
  usdc: number
  szi: number
  fundingRate: number
}

const PAGE = 500 // userFunding returns at most 500 entries per call
const MAX_PAGES = 6
const LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000

/** Hourly funding payments on the trading account's perp positions (last 90 days). */
const FundingHistory = ({ isRTL }: { isRTL: boolean }) => {
  const isConnected = useHasTradingAccount()
  const { address } = useTradingAccount()
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const { data: allRows = [], isLoading } = useQuery({
    queryKey: ['userFunding', address],
    enabled: !!address && !!sdkInfoClient,
    // Funding settles hourly; a minute is plenty fresh.
    refetchInterval: 60_000,
    queryFn: async (): Promise<FundingRow[]> => {
      if (!address || !sdkInfoClient) return []
      const out: FundingRow[] = []
      let startTime = Date.now() - LOOKBACK_MS
      for (let page = 0; page < MAX_PAGES; page++) {
        const batch = await sdkInfoClient.userFunding({ user: address, startTime })
        for (const entry of batch) {
          out.push({
            time: entry.time,
            coin: entry.delta.coin,
            usdc: Number(entry.delta.usdc),
            szi: Number(entry.delta.szi),
            fundingRate: Number(entry.delta.fundingRate)
          })
        }
        if (batch.length < PAGE) break
        startTime = batch[batch.length - 1].time + 1
      }
      return out.sort((a, b) => b.time - a.time)
    }
  })

  const filters = useHistoryFilters()
  const rows = useMemo(() => allRows.filter((r) => passesFilters(r, filters)), [allRows, filters])
  const total = useMemo(() => rows.reduce((sum, r) => sum + r.usdc, 0), [rows])
  useHistoryExport(() =>
    downloadCsv(
      csvName('funding-history'),
      toCsv(rows, [
        { header: 'Time (UTC)', value: (r) => new Date(r.time).toISOString() },
        { header: 'Market', value: (r) => r.coin },
        { header: 'Size', value: (r) => Math.abs(r.szi) },
        { header: 'Side', value: (r) => (r.szi >= 0 ? 'Long' : 'Short') },
        { header: 'Payment (USDC)', value: (r) => r.usdc },
        { header: 'Rate', value: (r) => r.fundingRate }
      ])
    )
  )

  if (!mounted) return <div className="w-full h-full bg-secondary" />
  if (!isConnected) return <WalletNotConnected />

  if (!isLoading && rows.length === 0) {
    return (
      <div className="w-full h-full flex flex-col items-center py-12 justify-center gap-2">
        <IconPercentage className="size-10 text-white" />
        <span className="text-white">{'No funding payments yet'}</span>
        <p className="text-white/70 text-center text-xs">
          {'Funding is paid or received every hour while you hold a perp position.'}
        </p>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex flex-col gap-2" data-testid="funding-history">
      <div
        className={cn(
          'flex items-center justify-between px-2 pt-2 text-xs',
          isRTL && 'flex-row-reverse'
        )}
      >
        <span className="text-white/70">
          {'Net funding (90d): '}
          <span className={cn(total > 0 ? 'text-green' : total < 0 ? 'text-red' : 'text-white')}>
            {`${total < 0 ? '-' : ''}$${Math.abs(total).toFixed(2)}`}
          </span>
        </span>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {['Time', 'Market', 'Size', 'Side', 'Payment', 'Rate'].map((h) => (
                <TableHead
                  key={h}
                  className={cn(
                    'text-white/70',
                    h === 'Time' ? 'justify-start !w-40' : 'justify-end'
                  )}
                >
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.time}-${r.coin}`} className="h-8">
                <TableCell className="text-xs text-start !w-40">
                  {formatTimestamp(r.time)}
                </TableCell>
                <TableCell className="text-xs text-end">
                  <PerpCoinLabel coin={r.coin} />
                </TableCell>
                <TableCell className="text-xs text-end">{Math.abs(r.szi)}</TableCell>
                <TableCell
                  className={cn('text-xs text-end', r.szi >= 0 ? 'text-green' : 'text-red')}
                >
                  {r.szi >= 0 ? 'Long' : 'Short'}
                </TableCell>
                <TableCell
                  className={cn('text-xs text-end', r.usdc >= 0 ? 'text-green' : 'text-red')}
                >
                  {`${r.usdc < 0 ? '-' : ''}$${Math.abs(r.usdc).toFixed(4)}`}
                </TableCell>
                <TableCell className="text-xs text-end">{`${(r.fundingRate * 100).toFixed(4)}%`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export default dynamic(() => Promise.resolve(FundingHistory), { ssr: false })
