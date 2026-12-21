'use client'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { IconRun } from '@tabler/icons-react'
import { useChaseStore } from '@/store/ChaseStore'
import { useShallow } from 'zustand/react/shallow'
import { chaseEngine } from '@/lib/chaseEngine'
import { avgFillPx, isLive, percentComplete, type Chase } from '@/utils/chase/state'
import { formatTimestamp } from '@/utils/format'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'

const STATUS_TEXT: Record<Chase['status'], string> = {
  starting: 'Starting',
  active: 'Chasing',
  capped: 'At max distance',
  filled: 'Filled',
  terminated: 'Stopped',
  cancelled: 'Cancelled',
  failed: 'Failed'
}

/** Chase tab: chases running in this tab, and finished ones for this account. */
const ChaseOrders = ({ isRTL }: { isRTL: boolean }) => {
  const [view, setView] = useState<'active' | 'history'>('active')
  const active = useChaseStore(useShallow((s) => s.chases.filter(isLive)))
  const history = useChaseStore((s) => s.history)
  const rows = view === 'active' ? active : history

  const headers = [
    'Market',
    'Side',
    'Size',
    'Executed Size',
    'Average Price',
    view === 'active' ? 'Chase Price' : 'Status',
    'Max Distance',
    '% Completed',
    'Reduce Only',
    'Creation Time',
    view === 'active' ? 'Terminate' : 'Details'
  ]

  return (
    <div className="w-full h-full flex flex-col gap-2" data-testid="chase-orders">
      <ToggleGroup
        type="single"
        size="sm"
        className={cn('w-fit bg-white/10 m-2', isRTL && 'self-end')}
        value={view}
        onValueChange={(v) => v && setView(v as 'active' | 'history')}
      >
        <ToggleGroupItem
          value="active"
          className="text-xs px-3"
        >{`Active (${active.length})`}</ToggleGroupItem>
        <ToggleGroupItem value="history" className="text-xs px-3">
          {'History'}
        </ToggleGroupItem>
      </ToggleGroup>
      {rows.length === 0 ? (
        <div className="w-full flex flex-col items-center py-10 gap-2">
          <IconRun className="size-10 text-white" />
          <span className="text-white">
            {view === 'active' ? 'No active chases' : 'No chases yet'}
          </span>
          <p className="text-white/70 text-xs text-center">
            {
              'Pick Chase in the order form to post an order that follows the best price until it fills.'
            }
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {headers.map((h) => (
                  <TableHead key={h} className="text-white/70 justify-end">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id} className="h-8" data-testid={`chase-row-${c.id}`}>
                  <TableCell className="text-xs">{c.coin}</TableCell>
                  <TableCell className={cn('text-xs', c.isBuy ? 'text-green' : 'text-red')}>
                    {c.isBuy ? 'Buy' : 'Sell'}
                  </TableCell>
                  <TableCell className="text-xs">{c.size}</TableCell>
                  <TableCell className="text-xs">
                    {Number(c.filledSz.toFixed(c.szDecimals))}
                  </TableCell>
                  <TableCell className="text-xs">
                    {c.filledSz > 0 ? Number(avgFillPx(c).toPrecision(6)) : '--'}
                  </TableCell>
                  <TableCell className="text-xs">
                    {view === 'active' ? (c.restingPx ?? '--') : STATUS_TEXT[c.status]}
                  </TableCell>
                  <TableCell className="text-xs">{c.maxDistance ?? '--'}</TableCell>
                  <TableCell className="text-xs">{`${percentComplete(c).toFixed(2)}%`}</TableCell>
                  <TableCell className="text-xs">{c.reduceOnly ? 'Yes' : 'No'}</TableCell>
                  <TableCell className="text-xs">{formatTimestamp(c.createdAt)}</TableCell>
                  <TableCell className="text-xs">
                    {view === 'active' ? (
                      <Button
                        variant="link"
                        className="p-0 h-fit text-xs"
                        data-testid="chase-terminate"
                        onClick={() => chaseEngine.terminate(c.id)}
                      >
                        {'Terminate'}
                      </Button>
                    ) : (
                      <span className="text-white/60">{c.reason ?? ''}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

export default dynamic(() => Promise.resolve(ChaseOrders), { ssr: false })
