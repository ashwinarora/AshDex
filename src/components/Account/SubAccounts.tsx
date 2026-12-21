'use client'
import { useState } from 'react'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { toastSdkError } from '@/lib/toastSdkError'
import { toMicroUsd } from '@/utils/vaults'

const SUB_ACCOUNT_VOLUME = 100_000
const usd = (v: string | number) =>
  `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Sub-accounts: separate margin accounts under this wallet. Create, rename, move USDC in and out. */
const SubAccounts = () => {
  const { sdkInfoClient, client } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient, client: s.sdkL1ActionClient }))
  )
  const { address } = useTradingAccount()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const { data: subs } = useQuery({
    queryKey: ['subAccounts', address],
    enabled: !!sdkInfoClient && !!address,
    queryFn: async () =>
      (await sdkInfoClient!.subAccounts({ user: address as `0x${string}` })) ?? []
  })

  // Hyperliquid opens sub-accounts at $100k traded ("Cannot create sub-accounts until
  // enough volume traded. Required: $100000."); the referral endpoint reports that volume.
  const { data: volume } = useQuery({
    queryKey: ['referral', address],
    enabled: !!sdkInfoClient && !!address,
    queryFn: () => sdkInfoClient!.referral({ user: address as `0x${string}` }),
    select: (r) => Number(r.cumVlm)
  })
  const locked = volume !== undefined && volume < SUB_ACCOUNT_VOLUME

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (!client) return toast.error('Enable trading to sign this')
    setBusy(true)
    const toastId = toast.loading(`${label}…`)
    try {
      await fn()
      toast.success(`${label}: done`, { id: toastId })
      void queryClient.invalidateQueries({ queryKey: ['subAccounts'] })
    } catch (error) {
      toastSdkError(error, `${label} failed`, { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  const move = (sub: `0x${string}`, isDeposit: boolean) => {
    const micro = toMicroUsd(amounts[sub] ?? '')
    if (micro === null) return toast.error('Enter an amount')
    void run(isDeposit ? 'Move USDC to sub-account' : 'Move USDC to main account', () =>
      client!.subAccountTransfer({ subAccountUser: sub, isDeposit, usd: micro })
    )
  }

  return (
    <div className="flex flex-col gap-4" data-testid="sub-accounts">
      <section className="rounded-md bg-secondary p-4 flex flex-col gap-2">
        <h2 className="text-white font-semibold">{'New sub-account'}</h2>
        <p className="text-xs text-white/60">
          {
            'Sub-accounts have their own margin and positions, so a strategy can’t drain your main account. Hyperliquid opens them after enough trading volume.'
          }
        </p>
        <div className="flex gap-2 items-center flex-wrap">
          <Input
            className="max-w-56 text-sm"
            placeholder="Name"
            maxLength={16}
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="sub-name"
          />
          <Button
            disabled={busy || !name.trim() || locked}
            onClick={() =>
              run('Create sub-account', () => client!.createSubAccount({ name: name.trim() }))
            }
            data-testid="sub-create"
          >
            {'Create'}
          </Button>
        </div>
        {locked && (
          <p className="text-xs text-yellow-500" data-testid="sub-volume-needed">
            {`Hyperliquid opens sub-accounts after $${SUB_ACCOUNT_VOLUME.toLocaleString('en-US')} of trading volume. You have traded $${volume!.toLocaleString('en-US', { maximumFractionDigits: 0 })}.`}
          </p>
        )}
      </section>
      <section className="rounded-md bg-secondary p-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {['Name', 'Address', 'Perps value', 'Move USDC', ''].map((h) => (
                <TableHead key={h} className="text-white/60 text-xs">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(subs ?? []).length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-xs text-white/60">
                  {'No sub-accounts yet.'}
                </TableCell>
              </TableRow>
            )}
            {(subs ?? []).map((s) => (
              <TableRow key={s.subAccountUser} className="text-xs text-white">
                <TableCell>{s.name}</TableCell>
                <TableCell className="font-mono">{s.subAccountUser}</TableCell>
                <TableCell>{usd(s.clearinghouseState.marginSummary.accountValue)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Input
                      className="h-7 w-24 text-xs"
                      inputMode="decimal"
                      placeholder="USDC"
                      value={amounts[s.subAccountUser] ?? ''}
                      onChange={(e) =>
                        /^\d*\.?\d{0,6}$/.test(e.target.value) &&
                        setAmounts((a) => ({ ...a, [s.subAccountUser]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      className="h-7 text-xs"
                      disabled={busy}
                      onClick={() => move(s.subAccountUser, true)}
                    >
                      {'In'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={busy}
                      onClick={() => move(s.subAccountUser, false)}
                    >
                      {'Out'}
                    </Button>
                  </div>
                </TableCell>
                <TableCell className="text-end">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={busy}
                    onClick={() => {
                      const next = window.prompt('New name', s.name)?.trim()
                      if (next && next !== s.name) {
                        void run('Rename', () =>
                          client!.subAccountModify({ subAccountUser: s.subAccountUser, name: next })
                        )
                      }
                    }}
                  >
                    {'Rename'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}

export default SubAccounts
