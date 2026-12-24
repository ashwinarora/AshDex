import type { Metadata } from 'next'
import { Inter, Geist_Mono } from 'next/font/google'
import Header from '@/components/Header'
import { WalletModalProvider } from '@/context/WalletModalContext'
import { GoogleAnalytics } from '@next/third-parties/google'
import './globals.css'
import '@/styles/table.css'
import OnboardingModal from '@/components/onboarding-modal'
import { EstablishConnectionProvider } from '@/context/EstablishConnection'
import HyperLiquidInitializer from './HyperliquidInitializer'
import TreasuryBanner from '@/components/Treasury/TreasuryBanner'
import OutcomeSettlementToaster from '@/components/Outcomes/OutcomeSettlementToaster'
import ChaseRunner from '@/components/Chase/ChaseRunner'
import FillsWatcher from '@/components/Fills/FillsWatcher'
import dynamic from 'next/dynamic'
import WagmiProvider from './WagmiProvider'
import { DEFAULT_PAGE_TITLE } from '@/config/appMeta'
import { NO_CONTACT } from '@/config/noContact'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter'
})

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-mono'
})

export const metadata: Metadata = {
  title: DEFAULT_PAGE_TITLE,
  description: 'A precision derivatives terminal on Hyperliquid. Perps and spot, self-custodial.',
  openGraph: {
    title: DEFAULT_PAGE_TITLE,
    description: 'A precision derivatives terminal on Hyperliquid. Perps and spot, self-custodial.',
    type: 'website'
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_PAGE_TITLE,
    description: 'A precision derivatives terminal on Hyperliquid. Perps and spot, self-custodial.'
  },
  // The no-contact deployment is a copy of the real site, so it stays out of search results.
  ...(NO_CONTACT && { robots: { index: false, follow: false } })
}

const DynamicUseToastOptions = dynamic(() =>
  import('@/components/ui/toast-config').then((mod) => mod.Toast)
)

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html suppressHydrationWarning lang="en">
      <body
        className={`${inter.variable} ${geistMono.variable} bg-surface-0 text-text-1 no-scrollbar`}
      >
        <GoogleAnalytics gaId="G-KR3QTG3TBY" />
        <WagmiProvider>
          <HyperLiquidInitializer />
          <ChaseRunner />
          <FillsWatcher />
          <OutcomeSettlementToaster />
          <WalletModalProvider>
            <EstablishConnectionProvider>
              <div className="overscroll-none">
                <Header />
                <TreasuryBanner />
                <OnboardingModal />
                <DynamicUseToastOptions />
                {children}
              </div>
            </EstablishConnectionProvider>
          </WalletModalProvider>
        </WagmiProvider>
      </body>
    </html>
  )
}
