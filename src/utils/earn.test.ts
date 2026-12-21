import { describe, expect, it } from 'vitest'
import { dustRemainderWarning, earnAmountProblem, earnRows, healthLabel, totalUsd } from './earn'

const reserve = (ltv: string, supply: string, px: string) => ({
  borrowYearlyRate: '0.05',
  supplyYearlyRate: supply,
  oraclePx: px,
  ltv,
  totalSupplied: '1000',
  totalBorrowed: '100',
  utilization: '0.1'
})

describe('earnRows', () => {
  const tokens = [
    { index: 0, name: 'USDC', szDecimals: 8, weiDecimals: 8 },
    { index: 150, name: 'HYPE', szDecimals: 2, weiDecimals: 8 }
  ]
  const { supply, borrow } = earnRows(
    [
      [150, reserve('0.65', '0.0', '75.5')],
      [0, reserve('0.0', '0.0021', '1.0')],
      [999, reserve('0.5', '0', '1')] // unknown token: skipped
    ],
    [[150, { supply: { basis: '2', value: '2.0' }, borrow: { basis: '0', value: '0' } }]],
    tokens
  )
  it('lists every reserve for supply, and only quote assets for borrow', () => {
    expect(supply.map((r) => r.name)).toEqual(['HYPE', 'USDC'])
    expect(borrow.map((r) => r.name)).toEqual(['USDC'])
  })
  it('uses token precision, not the trading lot size (PURR: lot 0, token 5 decimals)', () => {
    const { supply: rows } = earnRows(
      [[1, reserve('0.5', '0', '4.5')]],
      [],
      [{ index: 1, name: 'PURR', szDecimals: 0, weiDecimals: 5 }]
    )
    expect(rows[0].decimals).toBe(5)
  })
  it('marks collateral by LTV and carries the user position', () => {
    expect(supply[0]).toMatchObject({ name: 'HYPE', ltv: 0.65, supplied: 2, oraclePx: 75.5 })
    expect(supply[1]).toMatchObject({ name: 'USDC', ltv: null, supplyApy: 0.0021, supplied: 0 })
  })
  it('totals in USD at oracle prices', () => {
    expect(totalUsd(supply, 'supplied')).toBe(151)
  })
})

describe('earnAmountProblem', () => {
  it('requires a positive amount', () => {
    expect(earnAmountProblem('supply', '', 10)).toBe('Enter an amount')
    expect(earnAmountProblem('supply', '0', 10)).toBe('Enter an amount above zero')
  })
  it('caps at what can move', () => {
    expect(earnAmountProblem('supply', '11', 10)).toBe('More than your available balance')
    expect(earnAmountProblem('withdraw', '3', 2)).toBe('More than you have supplied')
    expect(earnAmountProblem('repay', '5', 4)).toBe('More than you owe or hold')
    expect(earnAmountProblem('borrow', '1000', null)).toBeNull()
    expect(earnAmountProblem('supply', '10', 10)).toBeNull()
  })
  it('needs more than $1 to supply or borrow (live testnet refused exactly 1 USDC)', () => {
    expect(earnAmountProblem('supply', '1', 10)).toBe('The minimum is just over $1')
    expect(earnAmountProblem('supply', '1.5', 10)).toBeNull()
    expect(earnAmountProblem('supply', '0.02', 10, 75)).toBeNull()
    expect(earnAmountProblem('borrow', '0.5', null)).toBe('The minimum is just over $1')
    expect(earnAmountProblem('withdraw', '0.5', 2)).toBeNull()
  })
})

describe('healthLabel', () => {
  it('formats the health factor', () => {
    expect(healthLabel(null)).toBe('--')
    expect(healthLabel('1.5')).toBe('1.50')
    expect(healthLabel('123456')).toBe('>1000')
  })
})

describe('dustRemainderWarning', () => {
  it('warns when a supply leaves a sub-$10 remainder and dusting is on', () => {
    expect(dustRemainderWarning('supply', 2, 2.99799, 4.5342, true)).toMatch(
      /leaves 0\.9980 .*\$4\.53/
    )
  })
  it('is quiet for full supplies, big remainders, dusting off, or other actions', () => {
    expect(dustRemainderWarning('supply', 2.99799, 2.99799, 4.5, true)).toBeNull()
    expect(dustRemainderWarning('supply', 1, 10, 4.5, true)).toBeNull()
    expect(dustRemainderWarning('supply', 2, 2.99799, 4.5, false)).toBeNull()
    expect(dustRemainderWarning('withdraw', 2, 2.99799, 4.5, true)).toBeNull()
  })
})
