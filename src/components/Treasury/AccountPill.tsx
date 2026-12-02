'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueries } from '@tanstack/react-query'
import { useConnection } from 'wagmi'
import { useShallow } from 'zustand/react/shallow'
import type { Hex } from 'viem'
import {
  IconBuildingBank,
  IconCheck,
  IconChevronDown,
  IconExternalLink,
  IconSettings
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useWalletModal } from '@/context/WalletModalContext'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { cn } from '@/lib/utils'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { HLTOOLS_APP_URL, HYPERLIQUID_NETWORK } from '@/utils/constants'
import { truncateAddress } from '@/utils/utils'
import { loadTreasuryAgent, type TreasuryAgentRecord } from '@/utils/treasury/agentKey'
import { pillAccounts, storedTreasuries } from '@/utils/treasury/accounts'
import { buildApiWalletsDocsUrl } from '@/utils/treasury/proposeLink'
import { treasuryPageHref } from '@/utils/treasury/route'

type Stored = { treasury: Hex; record: TreasuryAgentRecord | null }[]

const readStored = (): Stored => {
  let keys: string[] = []
  try {
    keys = Object.keys(localStorage)
  } catch {
    return []
  }
  return storedTreasuries(keys, HYPERLIQUID_NETWORK).map((treasury) => ({
    treasury,
    record: loadTreasuryAgent(localStorage, HYPERLIQUID_NETWORK, treasury)
  }))
}

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' })

/**
 * Header pill for the account being traded: "Treasuries" while trading as the
 * wallet, "Treasury 0x…" while trading for one. Its menu switches between the
 * wallet and every treasury this browser holds a key for. Shown with or
 * without a connected wallet: a treasury's key needs none.
 */
const AccountPill = () => {
  const router = useRouter()
  const { address: wallet, isConnected } = useConnection()
  const { openConnectWalletModal } = useWalletModal()
  const { mode, treasury } = useTradingAccount()
  const { sdkInfoClient, setTreasury, treasuryAgent } = useHyperliquidStore(
    useShallow((s) => ({
      sdkInfoClient: s.sdkInfoClient,
      setTreasury: s.setTreasury,
      treasuryAgent: s.treasuryAgent
    }))
  )
  const [open, setOpen] = useState(false)
  // Read on the client only; re-read when the menu opens or the key in use changes.
  const [stored, setStored] = useState<Stored>([])
  useEffect(() => {
    setStored(readStored())
  }, [open, treasury, treasuryAgent])
  useEffect(() => {
    const reread = () => setStored(readStored())
    window.addEventListener('storage', reread)
    return () => window.removeEventListener('storage', reread)
  }, [])

  // Shares the cache with treasury setup and EstablishConnection.
  const agentQueries = useQueries({
    queries: stored.map(({ treasury: t }) => ({
      queryKey: ['treasuryExtraAgents', t],
      queryFn: () => sdkInfoClient!.extraAgents({ user: t }),
      enabled: !!sdkInfoClient,
      staleTime: 30_000
    }))
  })
  const accounts = pillAccounts({
    stored,
    current: treasury?.address ?? null,
    agentsOf: (t) => agentQueries[stored.findIndex((s) => s.treasury === t)]?.data,
    now: Date.now(),
    formatDate
  })

  // "My wallet" with no wallet connected: connect first, then switch.
  const switchOnConnect = useRef(false)
  useEffect(() => {
    if (!isConnected || !switchOnConnect.current) return
    switchOnConnect.current = false
    setTreasury(null)
  }, [isConnected, setTreasury])
  const pickWallet = useCallback(() => {
    if (isConnected) {
      setTreasury(null)
      return
    }
    switchOnConnect.current = true
    openConnectWalletModal()
  }, [isConnected, setTreasury, openConnectWalletModal])

  const isTreasury = mode === 'treasury' && !!treasury
  const docsHref = buildApiWalletsDocsUrl(HLTOOLS_APP_URL)
  const label = isTreasury ? `Treasury ${truncateAddress(treasury.address)}` : 'Treasuries'

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            'flex items-center gap-1.5 text-xs',
            isTreasury
              ? 'bg-primary/15 text-primary ring-1 ring-primary/40 hover:bg-primary/25 hover:text-primary'
              : 'text-white/70'
          )}
          title={isTreasury ? `Trading for treasury ${treasury.address}` : 'Trade for a treasury'}
          aria-label={isTreasury ? `Trading for treasury ${treasury.address}` : 'Treasuries'}
          data-testid="account-pill"
          data-mode={isTreasury ? 'treasury' : 'wallet'}
        >
          <IconBuildingBank className="size-4" />
          {/* Icon only on phones, where the header row has no room to spare. */}
          <span className="max-sm:hidden font-medium">{label}</span>
          <IconChevronDown className="size-3 max-sm:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" align="end" data-testid="account-pill-menu">
        {accounts.length === 0 ? (
          <>
            <DropdownMenuItem
              onClick={() => router.push(treasuryPageHref(HYPERLIQUID_NETWORK))}
              data-testid="account-pill-trade-for-treasury"
            >
              {'Trade for a multisig treasury →'}
            </DropdownMenuItem>
            {docsHref && (
              <DropdownMenuItem asChild>
                <a
                  href={docsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="account-pill-docs"
                >
                  {'How it works'}
                  <IconExternalLink className="size-3 ml-auto text-inherit" />
                </a>
              </DropdownMenuItem>
            )}
          </>
        ) : (
          <>
            <DropdownMenuLabel className="text-xs font-normal text-white/50">
              {'Trading as'}
            </DropdownMenuLabel>
            <AccountItem
              title="My wallet"
              detail={wallet ? truncateAddress(wallet) : 'connect a wallet'}
              checked={!isTreasury}
              onSelect={pickWallet}
              testId="account-pill-wallet"
            />
            {accounts.map((a) => (
              <AccountItem
                key={a.treasury}
                title={`Treasury ${truncateAddress(a.treasury)}`}
                fullAddress={a.treasury}
                detail={a.detail}
                checked={a.current}
                disabled={!a.selectable}
                onSelect={() => setTreasury({ address: a.treasury, network: HYPERLIQUID_NETWORK })}
                testId={`account-pill-treasury-${a.treasury}`}
              />
            ))}
            <DropdownMenuSeparator />
            {isTreasury && (
              <DropdownMenuItem
                onClick={() => router.push(treasuryPageHref(treasury.network, treasury.address))}
                data-testid="account-pill-setup"
              >
                <IconSettings className="size-4 text-inherit" />
                {'Treasury setup'}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => router.push(treasuryPageHref(HYPERLIQUID_NETWORK))}
              data-testid="account-pill-trade-for-treasury"
            >
              {'Trade for another treasury →'}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const AccountItem = ({
  title,
  fullAddress,
  detail,
  checked,
  disabled,
  onSelect,
  testId
}: {
  title: string
  fullAddress?: string
  detail: string
  checked: boolean
  disabled?: boolean
  onSelect: () => void
  testId: string
}) => (
  <DropdownMenuItem
    disabled={disabled}
    onClick={onSelect}
    title={fullAddress}
    className="flex items-start gap-2"
    data-testid={testId}
    data-checked={checked}
    aria-checked={checked}
    role="menuitemradio"
  >
    <IconCheck className={cn('size-4 mt-0.5 shrink-0', !checked && 'invisible')} />
    <span className="flex flex-col">
      <span className="text-white">{title}</span>
      <span className="text-[11px] text-white/50">{detail}</span>
    </span>
  </DropdownMenuItem>
)

export default AccountPill
