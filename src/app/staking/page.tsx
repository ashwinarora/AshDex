'use client'
import FooterCompact from '@/components/FooterCompact'
import StakingPage from '@/components/Staking/StakingPage'

const Page = () => (
  <div className="w-full min-h-dvh text-white/70 pb-8 overflow-x-hidden flex flex-col items-center">
    <div className="w-11/12 md:w-4/5 flex-1 flex flex-col gap-1 py-4">
      <StakingPage />
    </div>
    <FooterCompact />
  </div>
)

export default Page
