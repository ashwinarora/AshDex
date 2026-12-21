// hl-tools makes a treasury's trading key and, once the co-signers approved
// it, hands it to AshDex in a link:
//   /treasury?network=<n>&treasury=<addr>&agent=<agent addr>#key=0x<64 hex>
// The key travels only after `#`, so it never reaches a server. The page reads
// the hash, strips it from the address bar at once, then checks and stores it.
import type { Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { HyperliquidNetwork } from '@/utils/tradingAccount'
import { parsePrivateKey, type TreasuryAgentRecord } from './agentKey'
import type { ExtraAgent } from './agentStatus'
import { isHexAddress } from './route'

/** `href` without its `#…` part. */
export const stripHash = (href: string): string => {
  const at = href.indexOf('#')
  return at === -1 ? href : href.slice(0, at)
}

/** What a `/treasury` link with `#key=` asks for. */
export type Handoff =
  /** No `#key=` in the link: a plain treasury link. */
  | { kind: 'none' }
  /** The link is for the other network's build. The key is dropped, not forwarded. */
  | { kind: 'otherNetwork'; network: HyperliquidNetwork }
  /** Malformed key, missing or bad addresses, or a key that isn't `agent=`'s. Nothing is stored. */
  | { kind: 'invalid'; reason: string }
  | {
      kind: 'valid'
      network: HyperliquidNetwork
      treasury: Hex
      agent: Hex
      privateKey: Hex
    }

const AGAIN = 'Nothing was saved. Open the link again from hl-tools.'

/** Check the handoff in `hash` against the link's query. */
export const parseHandoff = ({
  hash,
  params,
  buildNetwork
}: {
  /** `location.hash`, with or without the leading `#`. */
  hash: string
  params: { get: (key: string) => string | null }
  buildNetwork: HyperliquidNetwork
}): Handoff => {
  const rawKey = new URLSearchParams(hash.replace(/^#/, '')).get('key')
  if (rawKey === null) return { kind: 'none' }

  const network = params.get('network')?.trim() || buildNetwork
  if (network !== 'mainnet' && network !== 'testnet') {
    return { kind: 'invalid', reason: `This link names an unknown network. ${AGAIN}` }
  }
  if (network !== buildNetwork) return { kind: 'otherNetwork', network }

  const privateKey = parsePrivateKey(rawKey)
  if (!privateKey) {
    return { kind: 'invalid', reason: `This link's trading key is not valid. ${AGAIN}` }
  }
  const treasury = params.get('treasury')?.trim() ?? ''
  if (!isHexAddress(treasury)) {
    return { kind: 'invalid', reason: `This link has no valid treasury address. ${AGAIN}` }
  }
  const agent = params.get('agent')?.trim() ?? ''
  const derived = privateKeyToAccount(privateKey).address.toLowerCase()
  if (!isHexAddress(agent) || agent.toLowerCase() !== derived) {
    return {
      kind: 'invalid',
      reason: `This link's trading key doesn't match the API wallet it names. ${AGAIN}`
    }
  }
  return {
    kind: 'valid',
    network,
    treasury: treasury.toLowerCase() as Hex,
    agent: derived as Hex,
    privateKey
  }
}

/** extraAgents may report the name with hl-tools' ` valid_until <ms>` suffix. */
export const listedAgentName = (name: string): string =>
  name.replace(/ valid_until \d+$/, '').trim()

export type HandoffSlot = {
  /**
   * - `stored`: the slot was empty.
   * - `same`: the slot already held this key ("Already set up").
   * - `replaced`: the slot held another key, now `previous`.
   */
  outcome: 'stored' | 'same' | 'replaced'
  record: TreasuryAgentRecord
  previous: TreasuryAgentRecord | null
}

/**
 * The record to store for a handed-over key, given what the slot holds and
 * the key's extraAgents entry (when Hyperliquid lists it yet). The name and
 * expiry come from the listing; until it is listed the name is empty and the
 * expiry unknown.
 */
export const handoffSlot = ({
  existing,
  privateKey,
  listing,
  now
}: {
  existing: TreasuryAgentRecord | null
  privateKey: Hex
  listing: ExtraAgent | undefined
  now: number
}): HandoffSlot => {
  const same = !!existing && existing.privateKey.toLowerCase() === privateKey.toLowerCase()
  const kept = same ? existing : null
  const record: TreasuryAgentRecord = {
    privateKey,
    address: privateKeyToAccount(privateKey).address,
    name: listing ? listedAgentName(listing.name) : (kept?.name ?? ''),
    validUntil: listing ? listing.validUntil : (kept?.validUntil ?? null),
    createdAt: kept?.createdAt ?? now,
    source: 'hltools'
  }
  if (same) return { outcome: 'same', record, previous: null }
  return { outcome: existing ? 'replaced' : 'stored', record, previous: existing }
}

/** `agent`'s entry in extraAgents, if listed. */
export const findListing = (
  extraAgents: readonly ExtraAgent[],
  agent: string
): ExtraAgent | undefined =>
  extraAgents.find((a) => a.address.toLowerCase() === agent.toLowerCase())
