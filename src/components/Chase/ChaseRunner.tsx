'use client'
import { useEffect } from 'react'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { chaseEngine } from '@/lib/chaseEngine'

/**
 * Keeps the chase engine in step with the app: chases belong to the trading
 * account, so switching account or disconnecting ends them, and they can't
 * outlive the tab. In both cases the order stays on the book as a limit.
 */
const ChaseRunner = () => {
  const { address } = useTradingAccount()

  useEffect(() => {
    void chaseEngine.setAccount(address ?? null)
  }, [address])

  useEffect(() => {
    const onLeave = () =>
      chaseEngine.terminateAll(
        'Tab closed or reloaded; the order stays on the book as a limit order'
      )
    window.addEventListener('pagehide', onLeave)
    return () => window.removeEventListener('pagehide', onLeave)
  }, [])

  return null
}

export default ChaseRunner
