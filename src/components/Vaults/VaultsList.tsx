'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { filterVaults, vaultAge, vaultRows, type VaultSort } from '@/utils/vaults'
import { useVaultEquities, useVaultFeed } from './useVaults'
import Sparkline from './Sparkline'

const PAGE = 50
const usd = (n: number) =>
  n >= 1e6
    ? `$${(n / 1e6).toFixed(2)}M`
    : n >= 1e3
      ? `$${(n / 1e3).toFixed(1)}K`
      : `$${n.toFixed(2)}`
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

/** All vaults: protocol (HLP) first, then user vaults, searchable and sortable. */
const VaultsList = () => {
  const { data: feed, isLoading, error } = useVaultFeed()
  const { data: equities } = useVaultEquities()
  const [search, setSearch] = useState('')
  const [showClosed, setShowClosed] = useState(false)
  const [sort, setSort] = useState<VaultSort>('tvl')
  const [shown, setShown] = useState(PAGE)

  const rows = useMemo(() => vaultRows(feed ?? [], equities ?? []), [feed, equities])
  const visible = useMemo(
    () => filterVaults(rows, { search, showClosed, sort }),
    [rows, search, showClosed, sort]
  )
  const protocol = visible.filter((r) => r.isProtocol)
  const user = visible.filter((r) => !r.isProtocol)
  const totalTvl = rows.reduce((s, r) => s + (r.isClosed ? 0 : r.tvl), 0)

  const header = (k: VaultSort | null, label: string) => (
    <TableHead className="text-white/60 text-xs">
      {k ? (
        <button
          type="button"
          className={cn('hover:text-white', sort === k && 'text-white')}
          onClick={() => setSort(k)}
        >
          {label}
          {sort === k ? ' ↓' : ''}
        </button>
      ) : (
        label
      )}
    </TableHead>
  )

  const table = (list: typeof visible, testid: string) => (
    <Table data-testid={testid}>
      <TableHeader>
        <TableRow>
          {header(null, 'Vault')}
          {header(null, 'Leader')}
          {header('apr', 'APR')}
          {header('tvl', 'TVL')}
          {header('yourDeposit', 'Your deposit')}
          {header('createdAt', 'Age')}
          {header(null, '30d PnL')}
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((r) => (
          <TableRow key={r.address} className="text-xs text-white">
            <TableCell>
              <Link
                href={`/vaults/${r.address}`}
                className="font-semibold hover:text-primary"
                data-testid={`vault-link-${r.address}`}
              >
                {r.name}
              </Link>
              {r.isClosed && <span className="ml-2 text-white/40">{'closed'}</span>}
            </TableCell>
            <TableCell className="text-white/70">{short(r.leader)}</TableCell>
            <TableCell
              className={r.apr >= 0 ? 'text-green' : 'text-red'}
            >{`${(r.apr * 100).toFixed(2)}%`}</TableCell>
            <TableCell>{usd(r.tvl)}</TableCell>
            <TableCell>{r.yourDeposit > 0 ? usd(r.yourDeposit) : '--'}</TableCell>
            <TableCell className="text-white/70">{vaultAge(r.createdAt)}</TableCell>
            <TableCell>
              <Sparkline points={r.spark} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl text-white font-semibold">{'Vaults'}</h1>
          <p className="text-sm text-white/60">
            {
              'Deposit USDC into a vault to follow its trading. Leaders take a share of profits; withdrawals open after a lock-up.'
            }
          </p>
        </div>
        <div className="text-sm text-white/70">
          {'Total value locked: '}
          <span className="text-white font-semibold">{usd(totalTvl)}</span>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          className="max-w-sm text-sm"
          placeholder="Search by vault name, address or leader"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setShown(PAGE)
          }}
          data-testid="vault-search"
        />
        <label className="flex items-center gap-2 text-xs text-white/70">
          <input
            type="checkbox"
            checked={showClosed}
            onChange={(e) => setShowClosed(e.target.checked)}
          />
          {'Show closed vaults'}
        </label>
      </div>
      {isLoading ? (
        <p className="text-sm text-white/60 p-6">{'Loading vaults…'}</p>
      ) : error ? (
        <p className="text-sm text-red p-6">{(error as Error).message}</p>
      ) : (
        <>
          {protocol.length > 0 && (
            <section className="rounded-md bg-secondary p-2 overflow-x-auto">
              <h2 className="text-white font-semibold px-2 py-1">{'Protocol vaults'}</h2>
              {table(protocol, 'vaults-protocol')}
            </section>
          )}
          <section className="rounded-md bg-secondary p-2 overflow-x-auto">
            <h2 className="text-white font-semibold px-2 py-1">{`User vaults (${user.length.toLocaleString()})`}</h2>
            {user.length === 0 ? (
              <p className="text-sm text-white/60 p-6 text-center" data-testid="vaults-empty">
                {'No vaults match.'}
              </p>
            ) : (
              table(user.slice(0, shown), 'vaults-user')
            )}
            {user.length > shown && (
              <div className="flex justify-center p-2">
                <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                  {`Show more (${(user.length - shown).toLocaleString()} left)`}
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default VaultsList
