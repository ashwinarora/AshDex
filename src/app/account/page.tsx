'use client'
import { Suspense } from 'react'
import FooterCompact from '@/components/FooterCompact'
import AccountPage from '@/components/Account/AccountPage'

const Page = () => (
  <div className="w-full min-h-dvh text-white/70 pb-8 overflow-x-hidden flex flex-col items-center">
    <div className="w-11/12 md:w-4/5 flex-1 flex flex-col gap-1 py-4">
      {/* useSearchParams needs a Suspense boundary for static rendering. */}
      <Suspense>
        <AccountPage />
      </Suspense>
    </div>
    <FooterCompact />
  </div>
)

export default Page
