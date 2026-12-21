import { describe, it, expect } from 'vitest'
import { privateKeyToAccount } from 'viem/accounts'
import type { Hex } from 'viem'
import type { TreasuryAgentRecord } from './agentKey'
import { findListing, handoffSlot, listedAgentName, parseHandoff, stripHash } from './handoff'

const KEY = ('0x' + '11'.repeat(32)) as Hex
const OTHER_KEY = ('0x' + '22'.repeat(32)) as Hex
const AGENT = privateKeyToAccount(KEY).address
const TREASURY = '0x146432842836EF7381187dfc5a279edaa668233e'
const q = (s: string) => new URLSearchParams(s)
const link = (extra = '') =>
  q(`network=testnet&treasury=${TREASURY}&agent=${AGENT.toLowerCase()}${extra}`)

describe('stripHash', () => {
  it('drops everything from the first #', () => {
    expect(stripHash(`http://x.test/treasury?a=1#key=${KEY}`)).toBe('http://x.test/treasury?a=1')
    expect(stripHash('http://x.test/treasury?a=1')).toBe('http://x.test/treasury?a=1')
    expect(stripHash('http://x.test/treasury#')).toBe('http://x.test/treasury')
  })
})

describe('parseHandoff', () => {
  it('is none without #key=', () => {
    expect(parseHandoff({ hash: '', params: link(), buildNetwork: 'testnet' })).toEqual({
      kind: 'none'
    })
    expect(parseHandoff({ hash: '#other=1', params: link(), buildNetwork: 'testnet' })).toEqual({
      kind: 'none'
    })
  })

  it('accepts a key that belongs to agent=, lower-casing the addresses', () => {
    expect(
      parseHandoff({
        hash: `#key=${KEY.toUpperCase().replace('0X', '0x')}`,
        params: q(`network=testnet&treasury=${TREASURY}&agent=${AGENT}`),
        buildNetwork: 'testnet'
      })
    ).toEqual({
      kind: 'valid',
      network: 'testnet',
      treasury: TREASURY.toLowerCase(),
      agent: AGENT.toLowerCase(),
      privateKey: KEY
    })
  })

  it('takes the hash with or without its leading #', () => {
    expect(parseHandoff({ hash: `key=${KEY}`, params: link(), buildNetwork: 'testnet' }).kind).toBe(
      'valid'
    )
  })

  it('drops a link for the other network without checking the key', () => {
    expect(parseHandoff({ hash: '#key=junk', params: link(), buildNetwork: 'mainnet' })).toEqual({
      kind: 'otherNetwork',
      network: 'testnet'
    })
  })

  it('rejects an unknown network', () => {
    const result = parseHandoff({
      hash: `#key=${KEY}`,
      params: q(`network=devnet&treasury=${TREASURY}&agent=${AGENT}`),
      buildNetwork: 'testnet'
    })
    expect(result.kind).toBe('invalid')
  })

  it.each([
    ['too short', '0x' + '11'.repeat(31)],
    ['no 0x', '11'.repeat(32)],
    ['not hex', '0x' + 'zz'.repeat(32)],
    ['zero key', '0x' + '00'.repeat(32)],
    ['empty', '']
  ])('rejects a malformed key (%s)', (_, key) => {
    const result = parseHandoff({ hash: `#key=${key}`, params: link(), buildNetwork: 'testnet' })
    expect(result).toEqual({
      kind: 'invalid',
      reason:
        "This link's trading key is not valid. Nothing was saved. Open the link again from hl-tools."
    })
  })

  it('rejects a key that is not agent=', () => {
    const result = parseHandoff({
      hash: `#key=${OTHER_KEY}`,
      params: link(),
      buildNetwork: 'testnet'
    })
    expect(result).toEqual({
      kind: 'invalid',
      reason:
        "This link's trading key doesn't match the API wallet it names. Nothing was saved. Open the link again from hl-tools."
    })
  })

  it('rejects a link without agent= or with a bad treasury', () => {
    expect(
      parseHandoff({
        hash: `#key=${KEY}`,
        params: q(`network=testnet&treasury=${TREASURY}`),
        buildNetwork: 'testnet'
      }).kind
    ).toBe('invalid')
    expect(
      parseHandoff({
        hash: `#key=${KEY}`,
        params: q(`network=testnet&treasury=0x1234&agent=${AGENT}`),
        buildNetwork: 'testnet'
      }).kind
    ).toBe('invalid')
  })
})

describe('listedAgentName', () => {
  it("drops hl-tools' valid_until suffix", () => {
    expect(listedAgentName('ashdex 7b67a1 valid_until 1794258383189')).toBe('ashdex 7b67a1')
    expect(listedAgentName('ashdex 7b67a1')).toBe('ashdex 7b67a1')
  })
})

describe('findListing', () => {
  it('matches the address whatever its casing', () => {
    const agents = [{ address: AGENT.toLowerCase(), name: 'ashdex 7b67a1', validUntil: 5 }]
    expect(findListing(agents, AGENT)).toBe(agents[0])
    expect(findListing(agents, privateKeyToAccount(OTHER_KEY).address)).toBeUndefined()
  })
})

describe('handoffSlot', () => {
  const listing = { address: AGENT, name: 'ashdex 7b67a1 valid_until 9000', validUntil: 9000 }
  const existing = (privateKey: Hex, extra: Partial<TreasuryAgentRecord> = {}) => ({
    privateKey,
    address: privateKeyToAccount(privateKey).address,
    name: 'ashdex 7b67a1',
    validUntil: 8000,
    createdAt: 1,
    ...extra
  })

  it('stores into an empty slot with the listed name and expiry', () => {
    expect(handoffSlot({ existing: null, privateKey: KEY, listing, now: 50 })).toEqual({
      outcome: 'stored',
      previous: null,
      record: {
        privateKey: KEY,
        address: AGENT,
        name: 'ashdex 7b67a1',
        validUntil: 9000,
        createdAt: 50,
        source: 'hltools'
      }
    })
  })

  it('stores a key not listed yet with no name and no expiry', () => {
    const { outcome, record } = handoffSlot({
      existing: null,
      privateKey: KEY,
      listing: undefined,
      now: 50
    })
    expect(outcome).toBe('stored')
    expect(record).toMatchObject({ name: '', validUntil: null })
  })

  it('says "same" for the key the slot already holds, keeping what it knew', () => {
    const held = existing(KEY)
    const result = handoffSlot({ existing: held, privateKey: KEY, listing: undefined, now: 50 })
    expect(result.outcome).toBe('same')
    expect(result.previous).toBeNull()
    expect(result.record).toMatchObject({ name: held.name, validUntil: 8000, createdAt: 1 })
  })

  it('replaces a different key and hands back the old one', () => {
    const held = existing(OTHER_KEY)
    const result = handoffSlot({ existing: held, privateKey: KEY, listing, now: 50 })
    expect(result.outcome).toBe('replaced')
    expect(result.previous).toBe(held)
    expect(result.record).toMatchObject({ address: AGENT, validUntil: 9000, createdAt: 50 })
  })

  it('does not carry the old key’s name or expiry into a replacement that is not listed yet', () => {
    const result = handoffSlot({
      existing: existing(OTHER_KEY),
      privateKey: KEY,
      listing: undefined,
      now: 50
    })
    expect(result.record).toMatchObject({ name: '', validUntil: null })
  })
})
