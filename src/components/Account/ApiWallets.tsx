'use client'
import { useState } from 'react'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { zeroAddress } from 'viem'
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
import { AGENT_NAME } from '@/utils/constants'
import { agentNameProblem, agentNameWithExpiry, MAX_AGENT_DAYS } from '@/utils/account'

/**
 * API wallets (Hyperliquid "agents"): keys that can trade for this account but
 * never withdraw. Generate one here, copy its private key once, authorize it.
 */
const ApiWallets = () => {
  const { sdkInfoClient, sdkUserSignerClient } = useHyperliquidStore(
    useShallow((s) => ({
      sdkInfoClient: s.sdkInfoClient,
      sdkUserSignerClient: s.sdkUserSignerClient
    }))
  )
  const { address } = useTradingAccount()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [days, setDays] = useState('180')
  const [key, setKey] = useState<{ privateKey: `0x${string}`; address: `0x${string}` } | null>(null)
  const [busy, setBusy] = useState(false)

  const { data: agents = [] } = useQuery({
    queryKey: ['extraAgents', address],
    enabled: !!sdkInfoClient && !!address,
    queryFn: () => sdkInfoClient!.extraAgents({ user: address as `0x${string}` })
  })
  const problem = agentNameProblem(
    name,
    agents.map((a) => a.name)
  )

  const generate = () => {
    const privateKey = generatePrivateKey()
    setKey({ privateKey, address: privateKeyToAccount(privateKey).address })
  }

  const authorize = async () => {
    if (!sdkUserSignerClient || !key || problem) return
    setBusy(true)
    const toastId = toast.loading('Confirm in your wallet…')
    try {
      await sdkUserSignerClient.approveAgent({
        agentAddress: key.address,
        agentName: agentNameWithExpiry(name, Number(days) || null)
      })
      toast.success(`API wallet ${name} authorized`, { id: toastId })
      setKey(null)
      setName('')
      void queryClient.invalidateQueries({ queryKey: ['extraAgents'] })
    } catch (error) {
      toastSdkError(error, 'Could not authorize the API wallet', { id: toastId })
    } finally {
      setBusy(false)
    }
  }

  // Removing is approving the zero address under the wallet's exact listed name.
  const remove = async (agentName: string) => {
    if (!sdkUserSignerClient) return
    const isAshdex = agentName.split(' valid_until ')[0] === AGENT_NAME
    if (
      isAshdex &&
      !window.confirm(
        'This is the key AshDex trades with. Removing it signs you out of trading here until you enable trading again. Remove it?'
      )
    ) {
      return
    }
    const toastId = toast.loading('Confirm in your wallet…')
    try {
      await sdkUserSignerClient.approveAgent({ agentAddress: zeroAddress, agentName })
      toast.success('API wallet removed', { id: toastId })
      void queryClient.invalidateQueries({ queryKey: ['extraAgents'] })
    } catch (error) {
      toastSdkError(error, 'Could not remove the API wallet', { id: toastId })
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="api-wallets">
      <section className="rounded-md bg-secondary p-4 flex flex-col gap-3">
        <h2 className="text-white font-semibold">{'New API wallet'}</h2>
        <p className="text-xs text-white/60">
          {
            'An API wallet can place and cancel orders for this account, but cannot withdraw or transfer funds. Use one key per bot.'
          }
        </p>
        <div className="flex gap-2 flex-wrap items-center">
          <Input
            className="max-w-48 text-sm"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="api-name"
          />
          <Input
            className="max-w-28 text-sm"
            inputMode="numeric"
            aria-label="Days valid"
            value={days}
            onChange={(e) => /^\d{0,3}$/.test(e.target.value) && setDays(e.target.value)}
          />
          <span className="text-xs text-white/60">{`days valid (max ${MAX_AGENT_DAYS})`}</span>
          <Button variant="outline" size="sm" onClick={generate} data-testid="api-generate">
            {key ? 'Generate another' : 'Generate key'}
          </Button>
        </div>
        {key && (
          <div className="rounded border border-yellow-500/40 bg-yellow-500/5 p-3 flex flex-col gap-1 text-xs">
            <span className="text-white/70">{`Address: ${key.address}`}</span>
            <span className="text-yellow-500">
              {'Private key — copy it now; AshDex does not keep it:'}
            </span>
            <code className="break-all text-white select-all" data-testid="api-private-key">
              {key.privateKey}
            </code>
            <div className="flex gap-2 mt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(key.privateKey)}
              >
                {'Copy private key'}
              </Button>
              <Button
                size="sm"
                disabled={!!problem || busy || !sdkUserSignerClient}
                onClick={authorize}
                data-testid="api-authorize"
              >
                {'Authorize'}
              </Button>
            </div>
          </div>
        )}
        {name && problem && <p className="text-xs text-red">{problem}</p>}
      </section>
      <section className="rounded-md bg-secondary p-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {['Name', 'Address', 'Valid until', ''].map((h) => (
                <TableHead key={h} className="text-white/60 text-xs">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {agents.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-xs text-white/60">
                  {'No API wallets.'}
                </TableCell>
              </TableRow>
            )}
            {agents.map((a) => (
              <TableRow key={a.address} className="text-xs text-white">
                <TableCell>
                  {a.name.split(' valid_until ')[0]}
                  {a.name.startsWith(AGENT_NAME) && (
                    <span className="ml-2 text-primary">{'AshDex'}</span>
                  )}
                </TableCell>
                <TableCell className="font-mono">{a.address}</TableCell>
                <TableCell>
                  {a.validUntil ? new Date(a.validUntil).toLocaleString() : 'No expiry'}
                </TableCell>
                <TableCell className="text-end">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={!sdkUserSignerClient}
                    onClick={() => void remove(a.name)}
                  >
                    {'Remove'}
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

export default ApiWallets
