import { describe, it, expect } from 'vitest'
import { privateKeyToAccount } from 'viem/accounts'
import type { Hex } from 'viem'
import type { TreasuryAgentRecord } from './agentKey'
import type { ExtraAgent } from './agentStatus'
import { pillAccounts, storedTreasuries } from './accounts'

const T1 = '0x146432842836ef7381187dfc5a279edaa668233e' as Hex
const T2 = '0x2222222222222222222222222222222222222222' as Hex
const T3 = '0x3333333333333333333333333333333333333333' as Hex
const NOW = 1_000_000
const DAY = 86_400_000

const record = (seed: string, validUntil: number | null = null): TreasuryAgentRecord => {
  const privateKey = `0x${seed.repeat(32)}` as Hex
  return {
    privateKey,
    address: privateKeyToAccount(privateKey).address,
    name: 'ashdex 7b676e',
    validUntil,
    createdAt: 1
  }
}
const listed = (r: TreasuryAgentRecord, validUntil: number | null): ExtraAgent => ({
  address: r.address,
  name: r.name,
  validUntil
})
const formatDate = (ms: number) => `day ${Math.round(ms / DAY)}`

describe('storedTreasuries', () => {
  it("keeps this network's well-formed slots, lower-cased and sorted", () => {
    expect(
      storedTreasuries(
        [
          `treasuryAgent_testnet_${T2}`,
          `treasuryAgent_testnet_${T1.toUpperCase().replace('0X', '0x')}`,
          `treasuryAgent_mainnet_${T3}`,
          'treasuryAgent_testnet_0x1234',
          'agentPrivateKey_0x1111111111111111111111111111111111111111',
          'ashdexTreasuryMode'
        ],
        'testnet'
      )
    ).toEqual([T1, T2])
  })
})

describe('pillAccounts', () => {
  const ready = record('11')
  const expired = record('22', NOW - 1)
  const removed = record('33', NOW + DAY)
  const agents: Record<string, ExtraAgent[]> = {
    [T1]: [listed(ready, NOW + 6 * DAY)],
    [T2]: [listed(expired, NOW - 1)],
    [T3]: []
  }
  const base = {
    stored: [
      { treasury: T3, record: removed },
      { treasury: T2, record: expired },
      { treasury: T1, record: ready }
    ],
    agentsOf: (t: Hex) => agents[t],
    now: NOW,
    formatDate
  }

  it('lists every treasury with where its key stands; expired and removed cannot be picked', () => {
    expect(
      pillAccounts({ ...base, current: null }).map(({ treasury, detail, selectable, current }) => ({
        treasury,
        detail,
        selectable,
        current
      }))
    ).toEqual([
      { treasury: T1, detail: 'key until day 6', selectable: true, current: false },
      { treasury: T2, detail: 'key expired', selectable: false, current: false },
      { treasury: T3, detail: 'key removed', selectable: false, current: false }
    ])
  })

  it('puts the current treasury first', () => {
    const list = pillAccounts({ ...base, current: T2 })
    expect(list.map((a) => [a.treasury, a.current])).toEqual([
      [T2, true],
      [T1, false],
      [T3, false]
    ])
  })

  it('adds the current treasury when this browser has no key for it', () => {
    const list = pillAccounts({ ...base, stored: [], current: T1 })
    expect(list).toEqual([
      {
        treasury: T1,
        status: { status: 'noKey' },
        selectable: true,
        current: true,
        detail: 'no key in this browser'
      }
    ])
  })

  it('says checking until extraAgents loads, and waiting for a key not listed yet', () => {
    const list = pillAccounts({
      ...base,
      stored: [
        { treasury: T1, record: ready },
        { treasury: T3, record: record('44') }
      ],
      agentsOf: (t) => (t === T3 ? [] : undefined),
      current: null
    })
    expect(list.map((a) => a.detail)).toEqual(['checking…', 'waiting for approval'])
  })

  it('reads a key with no expiry', () => {
    const [entry] = pillAccounts({
      ...base,
      stored: [{ treasury: T1, record: ready }],
      agentsOf: () => [listed(ready, null)],
      current: null
    })
    expect(entry.detail).toBe('key with no set expiry')
  })
})
