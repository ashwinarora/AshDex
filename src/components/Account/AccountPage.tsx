'use client'
import { useRouter, useSearchParams } from 'next/navigation'
import { useHasTradingAccount } from '@/hooks/useTradingAccount'
import WalletNotConnected from '@/components/ConnectWalletModal/DisconnectedWalletState'
import { cn } from '@/lib/utils'
import ApiWallets from './ApiWallets'
import BuilderFees from './BuilderFees'
import Referrals from './Referrals'
import SubAccounts from './SubAccounts'
import FeeSchedule from './FeeSchedule'

const TABS = [
  { id: 'fees', label: 'Fees', element: <FeeSchedule /> },
  { id: 'referrals', label: 'Referrals', element: <Referrals /> },
  { id: 'sub-accounts', label: 'Sub-accounts', element: <SubAccounts /> },
  { id: 'api', label: 'API wallets', element: <ApiWallets /> },
  { id: 'builders', label: 'Builder fees', element: <BuilderFees /> }
] as const

/** Account admin in one place: fees, referrals, sub-accounts, API wallets, builder approvals. */
const AccountPage = () => {
  const hasAccount = useHasTradingAccount()
  const router = useRouter()
  const params = useSearchParams()
  const active = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0]
  return (
    <div className="flex flex-col gap-4 w-full">
      <h1 className="text-2xl text-white font-semibold">{'Account'}</h1>
      <div className="flex gap-1 flex-wrap" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === active.id}
            data-testid={`account-tab-${t.id}`}
            className={cn(
              'px-3 py-1 rounded text-sm',
              t.id === active.id ? 'text-primary bg-white/5' : 'text-white/70'
            )}
            onClick={() => router.replace(`/account?tab=${t.id}`)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {hasAccount ? active.element : <WalletNotConnected />}
    </div>
  )
}

export default AccountPage
