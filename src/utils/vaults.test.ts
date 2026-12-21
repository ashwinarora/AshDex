import { describe, expect, it } from 'vitest'
import {
  filterVaults,
  toMicroUsd,
  vaultAge,
  vaultRows,
  vaultTransferProblem,
  type VaultFeedItem
} from './vaults'

const item = (
  name: string,
  tvl: string,
  type: 'normal' | 'parent' | 'child',
  extra: Partial<VaultFeedItem['summary']> = {}
): VaultFeedItem => ({
  apr: 0.1,
  pnls: [['month', ['0', '1.5', '3']]],
  summary: {
    name,
    vaultAddress: `0x${name.toLowerCase().padEnd(40, '0')}`,
    leader: '0xleader',
    tvl,
    isClosed: false,
    relationship: { type },
    createTimeMillis: 0,
    ...extra
  }
})

describe('vaultRows / filterVaults', () => {
  const rows = vaultRows(
    [
      item('HLP', '1000', 'parent'),
      item('Child', '900', 'child'),
      item('Alpha', '50', 'normal'),
      item('Dead', '10', 'normal', { isClosed: true })
    ],
    [
      {
        vaultAddress: `0x${'alpha'.padEnd(40, '0')}`.toUpperCase().replace('0X', '0x'),
        equity: '12.5'
      }
    ]
  )
  it('drops strategy children and marks protocol vaults', () => {
    expect(rows.map((r) => r.name)).toEqual(['HLP', 'Alpha', 'Dead'])
    expect(rows[0].isProtocol).toBe(true)
  })
  it('carries your deposit (address match ignores case) and the month PnL', () => {
    expect(rows[1].yourDeposit).toBe(12.5)
    expect(rows[1].spark).toEqual([0, 1.5, 3])
  })
  it('hides closed vaults unless asked, searches, sorts', () => {
    expect(
      filterVaults(rows, { search: '', showClosed: false, sort: 'tvl' }).map((r) => r.name)
    ).toEqual(['HLP', 'Alpha'])
    expect(
      filterVaults(rows, { search: 'alp', showClosed: true, sort: 'tvl' }).map((r) => r.name)
    ).toEqual(['Alpha'])
    expect(filterVaults(rows, { search: '', showClosed: true, sort: 'yourDeposit' })[0].name).toBe(
      'Alpha'
    )
  })
})

describe('toMicroUsd', () => {
  it('converts exactly, without float drift', () => {
    expect(toMicroUsd('10')).toBe(10_000_000)
    expect(toMicroUsd('12.5')).toBe(12_500_000)
    expect(toMicroUsd('0.1')).toBe(100_000)
    expect(toMicroUsd('1.2345678')).toBe(1_234_567)
    expect(toMicroUsd('')).toBeNull()
    expect(toMicroUsd('0')).toBeNull()
    expect(toMicroUsd('1e3')).toBeNull()
  })
})

describe('vaultTransferProblem', () => {
  it('checks balance and lock-up', () => {
    expect(vaultTransferProblem('deposit', '20', { available: 10 })).toBe(
      'More than your available USDC'
    )
    expect(vaultTransferProblem('deposit', '10', { available: 10 })).toBeNull()
    expect(
      vaultTransferProblem('withdraw', '5', { available: 10, lockupUntil: 2_000, now: 1_000 })
    ).toMatch(/^Locked until/)
    expect(
      vaultTransferProblem('withdraw', '5', { available: 10, lockupUntil: 500, now: 1_000 })
    ).toBeNull()
  })
})

describe('vaultAge', () => {
  it('reads days, months, years', () => {
    const d = 86_400_000
    expect(vaultAge(0, 3 * d)).toBe('3d')
    expect(vaultAge(0, 65 * d)).toBe('2mo')
    expect(vaultAge(0, 800 * d)).toBe('2y')
  })
})
