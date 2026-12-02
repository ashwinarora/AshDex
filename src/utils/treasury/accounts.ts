// The account pill's "Trading as" list: every treasury this browser holds a
// key for on this build's network, with where each key stands.
import type { Hex } from 'viem'
import type { HyperliquidNetwork } from '@/utils/tradingAccount'
import { treasuryAgentStoragePrefix, type TreasuryAgentRecord } from './agentKey'
import { treasuryAgentStatus, type ExtraAgent, type TreasuryAgentStatus } from './agentStatus'
import { isHexAddress } from './route'

/** Treasuries with a slot for `network` among `keys` (localStorage keys), lower-cased and sorted. */
export const storedTreasuries = (keys: readonly string[], network: HyperliquidNetwork): Hex[] => {
  const prefix = treasuryAgentStoragePrefix(network)
  const found = new Set<string>()
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue
    const address = key.slice(prefix.length)
    if (isHexAddress(address)) found.add(address.toLowerCase())
  }
  return [...found].sort() as Hex[]
}

export type PillAccount = {
  treasury: Hex
  /** `checking` until its extraAgents has loaded. */
  status: TreasuryAgentStatus | { status: 'checking' }
  /** Expired and removed keys can't trade, so they can't be picked. */
  selectable: boolean
  /** The treasury being traded for now. */
  current: boolean
  /** e.g. "key until 7 Dec 2026", "key expired". */
  detail: string
}

const detailFor = (status: PillAccount['status'], formatDate: (ms: number) => string): string => {
  switch (status.status) {
    case 'ready':
      return status.validUntil === null
        ? 'key with no set expiry'
        : `key until ${formatDate(status.validUntil)}`
    case 'expired':
      return 'key expired'
    case 'removed':
      return 'key removed'
    case 'pending':
      return 'waiting for approval'
    case 'noKey':
      return 'no key in this browser'
    case 'checking':
      return 'checking…'
  }
}

/**
 * One entry per stored treasury, plus the current one when this browser has
 * no key for it. The current treasury comes first, the rest in address order.
 */
export const pillAccounts = ({
  stored,
  current,
  agentsOf,
  now,
  formatDate
}: {
  stored: readonly { treasury: Hex; record: TreasuryAgentRecord | null }[]
  /** The treasury being traded for, or `null` in wallet mode. */
  current: Hex | null
  /** extraAgents for a treasury, `undefined` until loaded. */
  agentsOf: (treasury: Hex) => readonly ExtraAgent[] | undefined
  now: number
  formatDate: (ms: number) => string
}): PillAccount[] => {
  const currentLower = current?.toLowerCase() ?? null
  const entries = stored.map((s) => ({ ...s, treasury: s.treasury.toLowerCase() as Hex }))
  if (currentLower && !entries.some((e) => e.treasury === currentLower)) {
    entries.push({ treasury: currentLower as Hex, record: null })
  }
  return entries
    .map(({ treasury, record }): PillAccount => {
      const agents = agentsOf(treasury)
      const status: PillAccount['status'] = !record
        ? { status: 'noKey' }
        : agents
          ? treasuryAgentStatus({
              keyAddress: record.address,
              cachedValidUntil: record.validUntil,
              extraAgents: agents,
              now
            })
          : { status: 'checking' }
      return {
        treasury,
        status,
        selectable: status.status !== 'expired' && status.status !== 'removed',
        current: treasury === currentLower,
        detail: detailFor(status, formatDate)
      }
    })
    .sort((a, b) =>
      a.current !== b.current ? (a.current ? -1 : 1) : a.treasury.localeCompare(b.treasury)
    )
}
