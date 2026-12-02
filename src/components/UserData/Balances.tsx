'use client'
import { useHasTradingAccount } from '@/hooks/useTradingAccount'
import WalletNotConnected from '@/components/ConnectWalletModal/DisconnectedWalletState'
import { useState, useMemo, useEffect } from 'react'
import { useHyperliquidStore, useIsUnified } from '@/store/HyperliquidStore'
import { computeUnifiedUsdcAccount } from '@/utils/hyperliquid/unifiedAccount'
import { useShallow } from 'zustand/react/shallow'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  SortingState
} from '@tanstack/react-table'
import SendModal from './component/SendModal'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { IconChevronDown, IconChevronUp, IconSelector } from '@tabler/icons-react'
import { useScreenSize } from '@/hooks/useScreenSize'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useRouter } from 'next/navigation'
import { formatWithCommas } from '@/utils/format'
import SpotToPerpTransferModal from './component/transfers/spot-to-perp'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '../ui/collapsible'
import { WalletActionOrTreasuryLink } from '@/components/Treasury/TreasuryLinkOut'
import { treasurySendKind } from '@/utils/treasury/proposeLink'

type BalanceProps = {
  isRTL: boolean
  isHideSmallBalances: boolean
}

type BalanceData = {
  coin: string
  token: string | number
  total: string | number
  hold: string | number
  entryNtl: string | number
  usdcValue: string | number
  avgBuyPrice: string | number
  pnl: string | number
  pnlPercentage: string | number
}

const Balances = ({ isRTL, isHideSmallBalances }: BalanceProps) => {
  const isConnected = useHasTradingAccount()
  const { spotKeyToName } = useSpotMeta()

  const { clearingHouseState, spotState, spotAssetContext } = useHyperliquidStore(
    useShallow((state) => ({
      clearingHouseState: state.clearingHouseState,
      spotState: state.spotState,
      spotAssetContext: state.spotAssetContext
    }))
  )
  const isUnified = useIsUnified()

  const [sorting, setSorting] = useState<SortingState>([])
  const [isMounted, setIsMounted] = useState(false)
  const [isSendModalOpen, setIsSendModalOpen] = useState(false)
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false)
  const [coin, setCoin] = useState('')
  const [defaultToPerp, setDefaultToPerp] = useState(false)
  const columnHelper = useMemo(() => createColumnHelper<BalanceData>(), [])
  const { isTablet, isMobile } = useScreenSize()
  const router = useRouter()

  useEffect(() => {
    setIsMounted(true)
  }, [])

  const combinedData = useMemo(() => {
    if (!isConnected) return []

    // Unified/portfolio-margin: spot USDC IS the perp collateral, so there is
    // no separate "USDC(Perps)" bucket. Show a single USDC row whose Available
    // Balance reflects unified `withdrawable` (spot total - committed margin).
    const unified = isUnified ? computeUnifiedUsdcAccount(spotState, clearingHouseState) : null

    const perpData = unified
      ? null
      : {
          coin: 'USDC(Perps)',
          token: 'USDC',
          total: Number(clearingHouseState?.marginSummary?.accountValue ?? 0),
          hold: Number(clearingHouseState?.withdrawable ?? 0),
          usdcValue: Number(clearingHouseState?.marginSummary?.accountValue ?? 0),
          avgBuyPrice: '--',
          pnl: '--',
          pnlPercentage: '--',
          entryNtl: '--'
        }

    const spotData =
      spotState?.balances
        ?.filter((state): state is typeof state & { token: number } => 'token' in state)
        .map((state) => {
          const SpotAssetKey = spotKeyToName.entries().find((value) => value[1] === state.coin)?.[0]
          const markPxRaw = spotAssetContext.find((asset) => asset.coin === SpotAssetKey)?.markPx
          const markPx = Number(markPxRaw)
          const total = Number(state.total)
          const entryNtl = Number(state.entryNtl)
          const usdcValue = Number.isFinite(markPx) ? total * markPx : 0
          const pnl = usdcValue - entryNtl
          // Guard divide-by-zero: HL returns entryNtl = "0.0" for zero-cost
          // dust balances, which would otherwise yield Infinity/NaN.
          const pnlPercentage = entryNtl > 0 ? (pnl / entryNtl) * 100 : 0

          const isUsdc = state.coin === 'USDC'
          // In unified mode, the USDC row IS the trading account, so use the
          // unified helper's withdrawable for "Available Balance" instead of
          // spot's on-hold accounting.
          const hold = isUsdc && unified ? unified.withdrawable : total - Number(state.hold)

          return {
            ...state,
            coin: isUsdc ? (unified ? 'USDC' : 'USDC(Spot)') : state.coin,
            entryNtl: isUsdc ? '--' : entryNtl,
            avgBuyPrice: isUsdc ? '--' : total > 0 ? entryNtl / total : '--',
            pnl: isUsdc ? '--' : pnl,
            pnlPercentage: isUsdc ? '--' : pnlPercentage,
            usdcValue: isUsdc ? total : usdcValue,
            hold
          }
        })
        .filter((state) => state.usdcValue > (isHideSmallBalances ? 1 : 0)) || []

    return perpData ? [perpData, ...spotData] : spotData
  }, [
    isConnected,
    isUnified,
    clearingHouseState,
    spotState,
    spotAssetContext,
    spotKeyToName,
    isHideSmallBalances
  ])

  const columns = useMemo(
    () => [
      columnHelper.accessor('coin', {
        id: 'coin',
        header: () => <span className={cn('flex justify-start items-center gap-1')}>{'Coin'}</span>,
        cell: (info) => {
          const coin = info.getValue().replace('(', ' (')
          // Unified mode collapses the USDC(Perps) + USDC(Spot) rows into a
          // single "USDC" row; treat it the same as the other USDC labels.
          if (coin === 'USDC (Spot)' || coin === 'USDC (Perps)' || coin === 'USDC')
            return <span className="text-white text-xs">{coin}</span>
          return (
            <Button
              variant="link"
              size="defaultLink"
              className="text-accent-foreground font-bold text-xs hover:text-accent-foreground transition-all hover:no-underline"
              onClick={() => {
                router.push(`/spot/${info.getValue()}`)
              }}
            >
              {coin}
            </Button>
          )
        },
        enableSorting: true,
        meta: { label: 'Coin' }
      }),
      columnHelper.accessor((row) => ({ total: row.total, coin: row.coin }), {
        id: 'total',
        header: () => (
          <span className="flex justify-start items-center gap-1">{'Total Balance'}</span>
        ),
        cell: (info) => {
          return (
            <div
              className={cn('flex justify-start items-center gap-1', isRTL && 'flex-row-reverse')}
            >
              <span className="text-white font-semibold">
                {formatWithCommas(Number(info.getValue().total))}{' '}
              </span>
              <span className="text-white/70 text-xs">
                {info.getValue().coin === 'USDC(Spot)' || info.getValue().coin === 'USDC(Perps)'
                  ? 'USDC'
                  : info.getValue().coin}
              </span>
            </div>
          )
        },
        enableSorting: true,
        meta: { label: 'Total Balance' }
      }),
      columnHelper.accessor((row) => ({ hold: row.hold, coin: row.coin }), {
        id: 'hold',
        header: () => (
          <span className="flex justify-start items-center gap-1">{'Available Balance'}</span>
        ),
        cell: (info) => {
          return (
            <div
              className={cn('flex justify-start items-center gap-1', isRTL && 'flex-row-reverse')}
            >
              <span className="text-white font-semibold">
                {formatWithCommas(Number(info.getValue().hold))}{' '}
              </span>
              <span className={cn('text-white/70 text-xs')}>
                {info.getValue().coin === 'USDC(Spot)' || info.getValue().coin === 'USDC(Perps)'
                  ? 'USDC'
                  : info.getValue().coin}
              </span>
            </div>
          )
        },
        enableSorting: true,
        meta: { label: 'Hold' }
      }),
      columnHelper.accessor('usdcValue', {
        id: 'usdcValue',
        header: () => <span className="flex justify-start items-center gap-1">{'USDC Value'}</span>,
        cell: (info) => {
          const value = formatWithCommas(Number(info.getValue())) ?? '--'
          return <span className="text-white text-start text-xs">$ {value}</span>
        },
        enableSorting: true,
        meta: { label: 'USDC Value' }
      }),
      columnHelper.accessor('avgBuyPrice', {
        id: 'avgBuyPrice',
        header: () => (
          <span className="flex justify-start items-center gap-1">{'Avg Buy Price'}</span>
        ),
        cell: (info) => {
          const raw = info.getValue()
          const value = isNaN(Number(raw)) ? '--' : formatWithCommas(Number(raw))
          return (
            <span className="text-white text-start text-xs">
              {value === '--' ? '--' : `$ ${value}`}
            </span>
          )
        },
        enableSorting: true,
        meta: { label: 'Avg Buy Price' }
      }),
      columnHelper.accessor((row) => ({ pnl: row.pnl, pnlPercentage: row.pnlPercentage }), {
        id: 'pnl',
        header: () => <span className="flex justify-start items-center gap-1">{'PNL'}</span>,
        cell: (info) => {
          // const value =  formatWithCommas(Number(info.getValue().pnl)) ?? '--'
          const value = isNaN(Number(info.getValue().pnl))
            ? '--'
            : formatWithCommas(Number(info.getValue().pnl))
          const percentage = isNaN(Number(info.getValue().pnlPercentage))
            ? '--'
            : formatWithCommas(Number(info.getValue().pnlPercentage))
          // const percentage = formatWithCommas(Number(info.getValue().pnlPercentage)) ?? '--'
          return (
            <span
              className={cn(
                'text-white text-start text-xs',
                value === '--'
                  ? 'text-white/70'
                  : Number(info.getValue().pnl) > 0
                    ? 'text-green'
                    : 'text-red'
              )}
            >
              {value === '--'
                ? '--'
                : `${Number(value) < 0 ? '-' : ''} $${Math.abs(Number(value))} (${percentage}%)`}
            </span>
          )
        },
        enableSorting: true,
        meta: { label: 'PNL' }
      }),
      columnHelper.display({
        id: 'transfer',
        header: () => <span className="flex justify-start items-center gap-1">{'Transfer'}</span>,
        cell: (info) => {
          // Under unified/portfolio-margin the spot↔perp transfer action does
          // nothing meaningful, so hide the entry point entirely.
          if (isUnified) return <span className="text-white/70">--</span>
          if (info.row.original.coin !== 'USDC(Perps)' && info.row.original.coin !== 'USDC(Spot)')
            return <span className="text-white/70">--</span>

          return (
            <WalletActionOrTreasuryLink
              kind={'usdClassTransfer'}
              label="Transfer"
              className="text-xs !p-0"
              variant={'link'}
              size={'sm'}
            >
              <Button
                variant={'link'}
                size={'sm'}
                className="text-xs !p-0"
                onClick={() => {
                  setDefaultToPerp(info.row.original.coin !== 'USDC(Perps)')
                  setIsTransferModalOpen(true)
                }}
              >
                {info.row.original.coin === 'USDC(Perps)' ? 'Transfer to Spot' : 'Transfer to Perp'}
              </Button>
            </WalletActionOrTreasuryLink>
          )
        },
        enableSorting: false,
        meta: { label: 'Transfer' }
      }),
      columnHelper.display({
        id: 'send',
        header: () => <span className="flex justify-start items-center gap-1">{'Send'}</span>,
        cell: (info) => {
          const coin = info.row.original.coin
          return (
            <WalletActionOrTreasuryLink
              kind={treasurySendKind(coin)}
              label="Send"
              className="text-xs !p-0"
              variant={'link'}
              size={'sm'}
            >
              <Button
                variant={'link'}
                size={'sm'}
                className="text-xs !p-0"
                onClick={() => {
                  if (coin === 'USDC(Perps)') {
                    setCoin(() => '')
                    setIsSendModalOpen(true)
                    return
                  }
                  setCoin(() => coin)
                  setIsSendModalOpen(true)
                }}
              >
                {'Send'}
              </Button>
            </WalletActionOrTreasuryLink>
          )
        },
        enableSorting: false,
        meta: { label: 'Send' }
      })
    ],
    [columnHelper, isSendModalOpen, isUnified, isRTL, router]
  )

  const table = useReactTable({
    data: combinedData,
    columns: isRTL ? columns.reverse() : columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  })

  if (!isMounted) {
    return null
  }

  if (!isConnected) {
    return <WalletNotConnected />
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
            const coinName = row.original.coin.replace('(', ' (')
            const pnlValue = row.original.pnl
            const pnlPercentage = row.original.pnlPercentage

            return (
              <Collapsible key={row.id} className="w-full">
                <CollapsibleTrigger className="w-full">
                  <div className="w-full flex items-center justify-between p-4 bg-background rounded-md">
                    <span className="text-white font-semibold text-xs">{coinName}</span>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'text-xs',
                          pnlValue === '--' || isNaN(Number(pnlValue))
                            ? 'text-white/70'
                            : Number(pnlValue) > 0
                              ? 'text-green'
                              : 'text-red'
                        )}
                      >
                        {pnlValue === '--' || isNaN(Number(pnlValue))
                          ? ''
                          : `${Number(pnlValue) < 0 ? '-' : ''}$${formatWithCommas(Math.abs(Number(pnlValue)))} (${formatWithCommas(pnlPercentage)}%)`}
                      </span>
                      <IconChevronDown className="size-4 text-white/70" />
                    </div>
                  </div>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="p-4 pt-2 bg-background rounded-b-md flex flex-col gap-2 -mt-2">
                    {/* Info rows - skip coin (index 0) and action columns (last 2) */}
                    {header.slice(1, -2).map((item, index) => (
                      <div
                        className={cn(
                          'flex items-center justify-between',
                          isRTL && 'flex-row-reverse'
                        )}
                        key={index}
                      >
                        <span className="text-white/70 text-xs">{item}</span>
                        <span className="text-white text-xs">{cell[index + 1]}</span>
                      </div>
                    ))}
                    {/* Action buttons footer */}
                    <Separator className="my-2 bg-white/10" />
                    <div
                      className={cn(
                        'flex items-center gap-4 justify-end',
                        isRTL && 'flex-row-reverse justify-start'
                      )}
                    >
                      {/* Only show Transfer for USDC coins */}
                      {(row.original.coin === 'USDC(Perps)' ||
                        row.original.coin === 'USDC(Spot)') &&
                        cell[cell.length - 2]}
                      {cell[cell.length - 1]} {/* Send */}
                    </div>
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
    <div className="w-full h-full flex flex-col rounded-md gap-2">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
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
                    isRTL
                      ? header.id === 'send' || header.id === 'transfer'
                        ? 'justify-start'
                        : 'justify-end'
                      : header.id === 'send' || header.id === 'transfer'
                        ? 'justify-end'
                        : 'justify-start',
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
            <TableRow className="h-8" key={row.id}>
              {row.getVisibleCells().map((cell) => {
                return (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      'font-medium text-white text-xs',
                      // isRTL ? 'first:text-start text-end' : 'text-start last:text-end'
                      isRTL
                        ? cell.column.id === 'send' || cell.column.id === 'transfer'
                          ? 'text-start'
                          : 'text-end'
                        : cell.column.id === 'send' || cell.column.id === 'transfer'
                          ? 'text-end'
                          : 'text-start'
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {isSendModalOpen && (
        <SendModal
          isOpen={isSendModalOpen}
          onClose={() => setIsSendModalOpen(false)}
          spotDefaultName={coin}
        />
      )}
      {isTransferModalOpen && (
        <SpotToPerpTransferModal
          isOpen={isTransferModalOpen}
          onClose={() => setIsTransferModalOpen(false)}
          defaultToPerp={defaultToPerp}
        />
      )}
    </div>
  )
}

export default Balances
