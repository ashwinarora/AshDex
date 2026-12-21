import { describe, expect, it } from 'vitest'
import { stakingHistoryLabel, stakingProblem, toWei, validatorRows } from './staking'

const v = (name: string, stake: number, extra = {}) => ({
  validator: `0x${name.padEnd(40, '0')}`,
  name,
  stake,
  isJailed: false,
  isActive: true,
  commission: '0.05',
  stats: [['week', { uptimeFraction: '0.99', predictedApr: '0.021', nSamples: 1 }]] as [
    string,
    { uptimeFraction: string; predictedApr: string; nSamples: number }
  ][],
  ...extra
})

describe('validatorRows', () => {
  const rows = validatorRows(
    [v('aaa', 5e8), v('bbb', 30e8), v('ccc', 1e8, { isJailed: true })],
    [
      {
        validator: `0x${'aaa'.padEnd(40, '0')}`.toUpperCase().replace('0X', '0x'),
        amount: '0.5',
        lockedUntilTimestamp: 99
      }
    ]
  )
  it('puts your validators first, then by stake, in HYPE', () => {
    expect(rows.map((r) => [r.name, r.stake])).toEqual([
      ['aaa', 5],
      ['bbb', 30],
      ['ccc', 1]
    ])
  })
  it('reads weekly APR, uptime, commission and status', () => {
    expect(rows[0]).toMatchObject({
      apr: 0.021,
      uptime: 0.99,
      commission: 0.05,
      status: 'Active',
      yourStake: 0.5,
      lockedUntil: 99
    })
    expect(rows[2].status).toBe('Jailed')
  })
})

describe('toWei', () => {
  it('converts exactly', () => {
    expect(toWei('1')).toBe(100_000_000)
    expect(toWei('0.00998')).toBe(998_000)
    expect(toWei('0.123456789')).toBe(12_345_678)
    expect(toWei('0')).toBeNull()
    expect(toWei('abc')).toBeNull()
  })
})

describe('stakingProblem', () => {
  it('checks balances and the delegation lock', () => {
    expect(stakingProblem('toStaking', '1', { available: 0.5 })).toBe(
      'More HYPE than your spot balance'
    )
    expect(stakingProblem('delegate', '0.1', { available: 0.5 })).toBeNull()
    expect(
      stakingProblem('undelegate', '0.1', { available: 0.5, lockedUntil: 2000, now: 1000 })
    ).toMatch(/locked until/)
    expect(
      stakingProblem('undelegate', '0.1', { available: 0.5, lockedUntil: 500, now: 1000 })
    ).toBeNull()
  })
})

describe('stakingHistoryLabel', () => {
  const name = (a: string) => (a === '0xv' ? 'Test' : a)
  it('reads like a sentence (shapes from live testnet history)', () => {
    expect(stakingHistoryLabel({ cDeposit: { amount: '0.005' } }, name)).toBe(
      'Moved 0.005 HYPE from spot to staking'
    )
    expect(
      stakingHistoryLabel(
        { delegate: { validator: '0xv', amount: '0.005', isUndelegate: false } },
        name
      )
    ).toBe('Delegated 0.005 HYPE to Test')
    expect(
      stakingHistoryLabel(
        { delegate: { validator: '0xv', amount: '0.005', isUndelegate: true } },
        name
      )
    ).toBe('Undelegated 0.005 HYPE from Test')
    expect(stakingHistoryLabel({ withdrawal: { amount: '0.005', phase: 'initiated' } }, name)).toBe(
      'Unstaking 0.005 HYPE to spot · initiated'
    )
  })
})
