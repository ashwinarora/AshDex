'use client'

// Map raw Hyperliquid order statuses onto short humanized labels. Anything
// unknown falls back to a camelCase-split of the status. The raw status is
// exposed via a `title` attr on the badge for hover-to-see-full.
const KNOWN_STATUS_LABELS: Record<string, string> = {
  badAloPxRejected: 'Rejected (crosses)',
  minTradeNtlRejected: 'Rejected (< $10)',
  reduceOnlyCanceled: 'Cancelled (reduce-only)',
  perpNotAllowedByLevel: 'Rejected (leverage)',
  insufficientMargin: 'Rejected (margin)',
  waitingForFill: 'Waiting',
  waitingForTrigger: 'Waiting (trigger)'
}
function humaniseOrderStatus(raw: string): string {
  if (raw in KNOWN_STATUS_LABELS) return KNOWN_STATUS_LABELS[raw]
  // Split camelCase into words and title-case the first character.
  const spaced = raw.replace(/([a-z])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

import React, { useMemo, useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useHistoryExport, useHistoryFilters } from './component/HistoryToolbar'
import { csvName, passesFilters } from '@/utils/historyFilters'
import { downloadCsv, toCsv } from '@/utils/csv'
import { useHasTradingAccount, useTradingAccount } from '@/hooks/useTradingAccount'
import {
  createColumnHelper,
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  flexRender
} from '@tanstack/react-table'
import WalletNotConnected from '@/components/ConnectWalletModal/DisconnectedWalletState'
import dynamic from 'next/dynamic'
// import ResponsiveDataCard from '@/components/Trading/ResponsiveDataCard'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useShallow } from 'zustand/react/shallow'
import { formatTimestamp } from '@/utils/format'
import { IconChevronUp, IconChevronDown, IconSelector, IconHistory } from '@tabler/icons-react'
import ReactiveText from '@/components/reactive-text'
import type { HistoricalOrdersResponse } from '@nktkas/hyperliquid/api/info'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { useScreenSize } from '@/hooks/useScreenSize'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { useOutcomeCoinLabel } from '@/hooks/useOutcomeMarket'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import PerpCoinLabel from '@/components/Trading/PerpCoinLabel'

const OrderHistoryTable: React.FC<{ isRTL: boolean }> = ({ isRTL }) => {
  const isConnected = useHasTradingAccount()
  const { address } = useTradingAccount()
  const { sdkInfoClient } = useHyperliquidStore(
    useShallow((state) => ({
      sdkInfoClient: state.sdkInfoClient
    }))
  )
  const [mounted, setMounted] = useState(false)
  const { isTablet, isMobile } = useScreenSize()
  // Use useEffect to set mounted to true after hydration
  useEffect(() => {
    setMounted(true)
  }, [])

  const { data: orderHistory = [] } = useQuery<HistoricalOrdersResponse>({
    queryKey: ['orderHistory', address],
    queryFn: async () => {
      if (!sdkInfoClient || !address) return []
      return sdkInfoClient.historicalOrders({
        user: address
      })
    },
    enabled: !!address && !!sdkInfoClient,
    initialData: []
  })

  const [sorting, setSorting] = useState<SortingState>([])
  const { spotKeyToName } = useSpotMeta()
  const outcomeLabel = useOutcomeCoinLabel()

  const columnHelper = createColumnHelper<
    HistoricalOrdersResponse[number] & { meta?: { label: string } }
  >()

  const columns = useMemo(
    () => [
      columnHelper.accessor((row) => formatTimestamp(row.order.timestamp), {
        id: 'timestamp',
        header: () => 'Time',
        cell: (info) => info.getValue(),
        enableSorting: true,
        meta: { label: 'Time' }
      }),
      columnHelper.accessor((row) => row.order.coin, {
        id: 'coin',
        header: () => 'Coin',
        cell: (info) => {
          const name = info.getValue()
          if (name.startsWith('#')) {
            return outcomeLabel(name, 'full')
          }
          if (name.includes('@')) {
            return spotKeyToName.get(name)
          }
          return <PerpCoinLabel coin={name} />
        },
        enableSorting: true,
        meta: { label: 'Coin' }
      }),
      columnHelper.accessor((row) => row.order.side, {
        id: 'side',
        header: () => 'Direction',
        cell: (info) => {
          const side = info.getValue()
          return (
            <p
              className={`${side.toLowerCase() === 'buy' || side.toUpperCase() === 'B' ? 'text-green' : 'text-red'}`}
            >
              {side.toUpperCase() === 'B' ? 'Buy' : side.toUpperCase() === 'A' ? 'Sell' : side}
            </p>
          )
        },
        enableSorting: true,
        meta: { label: 'Direction' }
      }),
      columnHelper.accessor((row) => row.order.limitPx, {
        id: 'limitPx',
        header: () => 'Price',
        cell: (info) => (
          <ReactiveText
            value={info.getValue()}
            type="currency"
            precision={info.row.original.order.coin.startsWith('#') ? 5 : 2}
          />
        ),
        enableSorting: true,
        meta: { label: 'Price' }
      }),
      columnHelper.accessor((row) => row.order.sz, {
        id: 'sz',
        header: () => 'Size',
        cell: (info) => (
          <>
            {info.row.original.order.origSz === info.getValue() ? (
              <ReactiveText value={info.getValue()} type="number" precision={5} />
            ) : (
              '--'
            )}
          </>
        ),
        enableSorting: true,
        meta: { label: 'Size' }
      }),
      columnHelper.accessor((row) => row.order.origSz, {
        id: 'origSz',
        header: () => 'Filled Size',
        cell: (info) => (
          <>
            {info.row.original.order.sz !== info.getValue() ? (
              <ReactiveText value={info.getValue()} type="number" precision={5} />
            ) : (
              '--'
            )}
          </>
        ),
        enableSorting: true,
        meta: { label: 'Size' }
      }),
      columnHelper.accessor((row) => row.order.reduceOnly, {
        id: 'reduceOnly',
        header: () => 'Reduce Only',
        cell: (info) => (info.row.original.order.reduceOnly ? 'Yes' : 'No'),
        enableSorting: false,
        meta: { label: 'Reduce Only' }
      }),
      columnHelper.accessor('status', {
        id: 'status',
        header: () => (
          <div
            className={cn(
              'flex !w-full justify-end items-center gap-2',
              isRTL && 'flex-row-reverse'
            )}
          >
            {'Status'}
          </div>
        ),
        cell: (info) => {
          return (
            <div
              className={cn(
                'flex !w-full justify-end items-center gap-2',
                isRTL && 'flex-row-reverse justify-start'
              )}
            >
              {info.getValue() === 'filled' ? (
                <div className="bg-green/10 px-2 py-0.5 rounded-lg text-end  text-green text-xs w-fit">
                  Filled
                </div>
              ) : info.getValue() === 'rejected' ? (
                <div className="bg-red/10 px-2 py-0.5 rounded-lg text-end  text-red text-xs w-fit">
                  Rejected
                </div>
              ) : info.getValue() === 'canceled' ? (
                <div className="bg-gray-500/10 px-2 py-0.5 w-fit  text-end rounded-lg text-gray-500 text-xs">
                  Canceled
                </div>
              ) : info.getValue() === 'open' ? (
                <div className="bg-yellow-500/10 px-2 py-0.5 w-fit  text-end rounded-lg text-yellow-500 text-xs">
                  Open
                </div>
              ) : (
                // BUG-L5: previously we hard-truncated the raw status string
                // to 15 chars with `...` and no hover, so users saw
                // "reduceOnlyCance…" / "minTradeNtlReje…" / "badAloPxRejecte…"
                // with no way to read the full reason. Humanise the well-known
                // Hyperliquid statuses and expose the raw string via `title`
                // as a fallback for anything unrecognised.
                <div
                  className="bg-gray-500/10 px-2 py-0.5 w-fit text-end rounded-lg text-gray-500 text-xs"
                  title={info.getValue()}
                >
                  {humaniseOrderStatus(info.getValue())}
                </div>
              )}
            </div>
          )
        },
        enableSorting: true,
        meta: { label: 'Status' }
      }),
      columnHelper.accessor((row) => row.order.oid, {
        id: 'orderId',
        header: () => 'Order ID',
        cell: (info) => info.getValue().toString(),
        enableSorting: true,
        meta: { label: 'Order ID' }
      })
    ],
    [columnHelper, isRTL, outcomeLabel, spotKeyToName]
  )

  const filters = useHistoryFilters()
  const rows = useMemo(
    () =>
      orderHistory.filter((h) =>
        passesFilters({ coin: h.order.coin, side: h.order.side }, filters)
      ),
    [orderHistory, filters]
  )
  useHistoryExport(() =>
    downloadCsv(
      csvName('order-history'),
      toCsv(rows, [
        { header: 'Time (UTC)', value: (h) => new Date(h.order.timestamp).toISOString() },
        {
          header: 'Market',
          value: (h) =>
            h.order.coin.startsWith('#')
              ? outcomeLabel(h.order.coin, 'full')
              : (spotKeyToName.get(h.order.coin) ?? h.order.coin)
        },
        { header: 'Type', value: (h) => h.order.orderType },
        { header: 'Side', value: (h) => (h.order.side === 'B' ? 'Buy' : 'Sell') },
        { header: 'Price', value: (h) => h.order.limitPx },
        { header: 'Size', value: (h) => h.order.origSz },
        {
          header: 'Filled',
          value: (h) => (Number(h.order.origSz) - Number(h.order.sz)).toString()
        },
        { header: 'Trigger', value: (h) => (h.order.isTrigger ? h.order.triggerCondition : '') },
        { header: 'Reduce only', value: (h) => (h.order.reduceOnly ? 'Yes' : 'No') },
        { header: 'Status', value: (h) => h.status },
        { header: 'Order ID', value: (h) => h.order.oid }
      ])
    )
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  })

  if (!isConnected) {
    return <WalletNotConnected />
  }

  // During server-side rendering and initial client render, show a placeholder
  if (!mounted) {
    return <div className="w-full h-full bg-secondary"></div>
  }

  if (table.getRowModel().rows.length === 0) {
    return (
      <div className="w-full h-full flex flex-col items-center py-12 justify-center gap-2">
        <IconHistory className="size-10 text-white" />
        <span className="text-white">{'No Order History Found'}</span>
        <p className="text-white/70 text-center text-xs">
          {'Start trading to see your order history here'}
        </p>
      </div>
    )
  }

  if (isTablet || isMobile) {
    const header = table.getHeaderGroups()[0].headers.map((header) => {
      return flexRender(header.column.columnDef.header, header.getContext())
    })
    return (
      <div className="w-full min-h-48 h-full flex flex-col rounded-md pt-2 gap-2">
        <div className="flex xl:hidden flex-col items-center justify-start gap-2">
          {table.getRowModel().rows.map((row) => {
            const cell = row.getVisibleCells().map((cell) => {
              return flexRender(cell.column.columnDef.cell, cell.getContext())
            })
            const coinName = row.original.order.coin.startsWith('#')
              ? outcomeLabel(row.original.order.coin)
              : row.original.order.coin.includes('@')
                ? spotKeyToName.get(row.original.order.coin)
                : row.original.order.coin
            const side = row.original.order.side
            const isBuy = side.toLowerCase() === 'buy' || side.toUpperCase() === 'B'
            const status = row.original.status

            return (
              <Collapsible key={row.id} className="w-full">
                <CollapsibleTrigger className="w-full">
                  <div className="w-full flex items-center justify-between p-4 bg-background rounded-md">
                    <div className="flex items-center gap-2">
                      <span className="text-white font-semibold text-xs">{coinName}</span>
                      <span
                        className={cn(
                          'text-xs px-1.5 py-0.5 rounded',
                          isBuy ? 'bg-green/20 text-green' : 'bg-red/20 text-red'
                        )}
                      >
                        {isBuy ? 'Buy' : 'Sell'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'text-xs px-1.5 py-0.5 rounded',
                          status === 'filled'
                            ? 'bg-green/10 text-green'
                            : status === 'rejected'
                              ? 'bg-red/10 text-red'
                              : status === 'canceled'
                                ? 'bg-gray-500/10 text-gray-500'
                                : status === 'open'
                                  ? 'bg-yellow-500/10 text-yellow-500'
                                  : 'bg-gray-500/10 text-gray-500'
                        )}
                      >
                        {status === 'filled'
                          ? 'Filled'
                          : status === 'rejected'
                            ? 'Rejected'
                            : status === 'canceled'
                              ? 'Canceled'
                              : status === 'open'
                                ? 'Open'
                                : status.slice(0, 10)}
                      </span>
                      <IconChevronDown className="size-4 text-white/70" />
                    </div>
                  </div>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="p-4 pt-2 bg-background rounded-b-md flex flex-col gap-2 -mt-2">
                    {/* Info rows - skip coin (index 1), direction (index 2), and status (index 7) */}
                    {header.map((item, index) => {
                      // Skip coin, direction, and status as they're in the header
                      if (index === 1 || index === 2 || index === 7) return null
                      return (
                        <div
                          className={cn(
                            'flex items-center justify-between',
                            isRTL && 'flex-row-reverse'
                          )}
                          key={index}
                        >
                          <span className="text-white/70 text-xs">{item}</span>
                          <span className="text-white text-xs">{cell[index]}</span>
                        </div>
                      )
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex flex-col gap-2">
      <Table>
        <TableHeader className={cn('sticky top-0 bg-secondary', isRTL && 'flex-row-reverse')}>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow className={cn(isRTL && 'flex-row-reverse')} key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  onClick={() => {
                    if (header.column.getCanSort()) {
                      header.column.toggleSorting()
                    }
                  }}
                  className={cn(
                    'cursor-pointer w-full',
                    header.id === 'timestamp'
                      ? isRTL
                        ? 'justify-end'
                        : 'justify-start'
                      : isRTL
                        ? 'justify-start'
                        : 'justify-end',
                    header.column.columnDef.enableSorting
                      ? 'hover:text-accent-foreground'
                      : 'hover:text-white/70',
                    header.column.getIsSorted() === 'asc' || header.column.getIsSorted() === 'desc'
                      ? 'text-accent-foreground'
                      : 'text-white/70'
                  )}
                >
                  {header.isPlaceholder ? null : (
                    <>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {header.column.columnDef.enableSorting ? (
                        header.column.getIsSorted() === 'asc' ? (
                          <IconChevronUp className="text-inherit size-4" />
                        ) : header.column.getIsSorted() === 'desc' ? (
                          <IconChevronDown className="text-inherit size-4" />
                        ) : (
                          <IconSelector className="text-inherit size-4" />
                        )
                      ) : null}
                    </>
                  )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow className={cn('h-8', isRTL && 'flex-row-reverse')} key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell
                  key={cell.id}
                  className={cn(
                    'font-medium text-white text-xs',
                    cell.column.id === 'timestamp' || cell.column.id === 'status'
                      ? isRTL
                        ? 'justify-end text-end !w-36'
                        : 'justify-start text-start !w-36'
                      : isRTL
                        ? 'justify-start text-start flex-2'
                        : 'justify-end text-end flex-2'
                  )}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {/* <ResponsiveDataCard
        columns={columns.map((col) => ({
          key: col?.id as string,
          label: col?.meta && 'label' in col?.meta ? String(col?.meta?.label) : ''
        }))}
        data={table.getRowModel().rows.map((row) => {
          const rowData: Record<string, unknown> = {}
          row.getVisibleCells().forEach((cell) => {
            rowData[cell?.column?.id] = cell?.getValue()
          })
          return rowData
        })}
        renderRow={(item) => (
          <RenderRowData
            item={item}
            columns={columns.map((col) => ({
              key: col?.id as string,
              label: col?.meta && 'label' in col?.meta ? String(col?.meta?.label) : ''
            }))}
          />
        )}
      /> */}
    </div>
  )
}

// Export a dynamic version of the component with ssr disabled
export default dynamic(() => Promise.resolve(OrderHistoryTable), { ssr: false })
