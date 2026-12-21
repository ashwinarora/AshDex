'use client'
import { useParams } from 'next/navigation'
import FooterCompact from '@/components/FooterCompact'
import VaultDetail from '@/components/Vaults/VaultDetail'

const Page = () => {
  const { address } = useParams<{ address: string }>()
  const valid = /^0x[0-9a-fA-F]{40}$/.test(address ?? '')
  return (
    <div className="w-full min-h-dvh text-white/70 pb-8 overflow-x-hidden flex flex-col items-center">
      <div className="w-11/12 md:w-4/5 flex-1 flex flex-col gap-1 py-4">
        {valid ? (
          <VaultDetail address={address.toLowerCase() as `0x${string}`} />
        ) : (
          <p className="text-sm text-red p-6">{'That is not a vault address.'}</p>
        )}
      </div>
      <FooterCompact />
    </div>
  )
}

export default Page
