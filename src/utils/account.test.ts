import { describe, expect, it } from 'vitest'
import { agentNameProblem, agentNameWithExpiry, builderFeePct, feeTier, ratePct } from './account'

describe('agentNameWithExpiry', () => {
  it('appends valid_until in ms, capped at 180 days', () => {
    expect(agentNameWithExpiry('bot', 30, 1000)).toBe(`bot valid_until ${1000 + 30 * 86_400_000}`)
    expect(agentNameWithExpiry('bot', 400, 0)).toBe(`bot valid_until ${180 * 86_400_000}`)
    expect(agentNameWithExpiry('bot', null)).toBe('bot')
  })
})

describe('agentNameProblem', () => {
  it('validates names against the existing wallets', () => {
    expect(agentNameProblem('', [])).toBe('Give the API wallet a name')
    expect(agentNameProblem('bad name', [])).toBe('Use letters, numbers, - and _ only')
    expect(agentNameProblem('ashdex_agent', ['ashdex_agent valid_until 1'])).toBe(
      'An API wallet with that name already exists'
    )
    expect(agentNameProblem('my-bot', ['ashdex_agent'])).toBeNull()
  })
})

describe('fees', () => {
  it('formats builder fee and rates', () => {
    expect(builderFeePct(100)).toBe('0.100%')
    expect(ratePct('0.00045')).toBe('0.0450%')
  })
  it('finds the VIP tier from 14-day volume', () => {
    const vip = [{ ntlCutoff: '5000000' }, { ntlCutoff: '25000000' }]
    const day = (n: number) => ({ userCross: String(n), userAdd: '0' })
    expect(feeTier(Array(14).fill(day(100)), vip)).toEqual({
      volume14d: 1400,
      tier: 0,
      nextCutoff: 5_000_000
    })
    expect(feeTier([day(6_000_000)], vip)).toEqual({
      volume14d: 6_000_000,
      tier: 1,
      nextCutoff: 25_000_000
    })
    // Only the last 14 days count.
    expect(feeTier([day(30_000_000), ...Array(14).fill(day(0))], vip).tier).toBe(0)
  })
})
