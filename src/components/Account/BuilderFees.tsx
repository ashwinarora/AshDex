'use client'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { toastSdkError } from '@/lib/toastSdkError'
import { BUILDER_ADDRESS } from '@/utils/constants'
import { builderFeePct } from '@/utils/account'

/** Builders this account lets charge a fee on its orders, and revoking them. */
const BuilderFees = () => {
  const { sdkInfoClient, sdkUserSignerClient } = useHyperliquidStore(
    useShallow((s) => ({
      sdkInfoClient: s.sdkInfoClient,
      sdkUserSignerClient: s.sdkUserSignerClient
    }))
  )
  const { address } = useTradingAccount()
  const queryClient = useQueryClient()
  const user = address as `0x${string}` | undefined
  const { data: builders = [] } = useQuery({
    queryKey: ['builders', user],
    enabled: !!sdkInfoClient && !!user,
    queryFn: async () => {
      const list = await sdkInfoClient!.approvedBuilders({ user: user! })
      return Promise.all(
        list.map(async (b) => ({
          address: b,
          max: await sdkInfoClient!.maxBuilderFee({ user: user!, builder: b })
        }))
      )
    }
  })

  const revoke = async (builder: `0x${string}`) => {
    if (!sdkUserSignerClient) return
    const isAshdex = builder.toLowerCase() === BUILDER_ADDRESS?.toLowerCase()
    if (
      isAshdex &&
      !window.confirm(
        'AshDex attaches this builder to your orders. Revoking it means trading here asks you to approve it again. Revoke?'
      )
    ) {
      return
    }
    const toastId = toast.loading('Confirm in your wallet…')
    try {
      await sdkUserSignerClient.approveBuilderFee({ builder, maxFeeRate: '0%' })
      toast.success('Builder fee revoked', { id: toastId })
      void queryClient.invalidateQueries({ queryKey: ['builders'] })
    } catch (error) {
      toastSdkError(error, 'Could not revoke', { id: toastId })
    }
  }

  return (
    <section className="rounded-md bg-secondary p-2 overflow-x-auto" data-testid="builder-fees">
      <p className="text-xs text-white/60 px-2 py-1">
        {
          'Front ends like AshDex can add a small fee to orders you place through them, up to the maximum you approve. Revoking sets the maximum to zero.'
        }
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            {['Builder', 'Max fee', ''].map((h) => (
              <TableHead key={h} className="text-white/60 text-xs">
                {h}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {builders.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="text-center text-xs text-white/60">
                {'No builder approvals.'}
              </TableCell>
            </TableRow>
          )}
          {builders.map((b) => (
            <TableRow key={b.address} className="text-xs text-white">
              <TableCell className="font-mono">
                {b.address}
                {b.address.toLowerCase() === BUILDER_ADDRESS?.toLowerCase() && (
                  <span className="ml-2 text-primary font-sans">{'AshDex'}</span>
                )}
              </TableCell>
              <TableCell>{builderFeePct(b.max)}</TableCell>
              <TableCell className="text-end">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={!sdkUserSignerClient || b.max === 0}
                  onClick={() => void revoke(b.address)}
                >
                  {'Revoke'}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

export default BuilderFees
