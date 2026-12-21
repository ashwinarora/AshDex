import { describe, expect, it } from 'vitest'
import {
  canonicalPerpCoin,
  dexCollateralSource,
  hip3AssetId,
  isHip3Coin,
  isIsolatedOnly,
  mergeAssetCtxs,
  mergePerpMetas,
  perpAssetId,
  splitPerpCoin
} from './hip3'

const u = (name: string, marginTableId = 1) => ({
  name,
  szDecimals: 2,
  maxLeverage: 10,
  marginTableId
})
const table = (n: number) => ({
  description: `t${n}`,
  marginTiers: [{ lowerBound: '0', maxLeverage: n }]
})

const perpDexs = [
  null,
  { name: 'xyz', fullName: 'XYZ', deployer: '0x1' },
  { name: 'hyna', fullName: 'HyENA', deployer: '0x2' }
]
const metas = [
  {
    universe: [u('BTC'), u('ETH')],
    marginTables: [[1, table(40)]] as [number, ReturnType<typeof table>][],
    collateralToken: 0
  },
  {
    universe: [u('xyz:XYZ100'), u('xyz:TSLA')],
    marginTables: [[1, table(20)]] as [number, ReturnType<typeof table>][],
    collateralToken: 0
  },
  {
    universe: [u('hyna:BTC')],
    marginTables: [[1, table(5)]] as [number, ReturnType<typeof table>][],
    collateralToken: 360
  }
]

describe('hip3AssetId', () => {
  it('keeps main-dex indices and offsets HIP-3 ones', () => {
    expect(hip3AssetId(0, 7)).toBe(7)
    expect(hip3AssetId(1, 0)).toBe(110000)
    expect(hip3AssetId(252, 1)).toBe(2620001) // ignp:ETH on testnet
  })
})

describe('mergePerpMetas', () => {
  const merged = mergePerpMetas(perpDexs, metas, (name) => name !== 'hyna')

  it('appends HIP-3 assets after the main dex with real asset ids', () => {
    expect(merged.universe.map((x) => [x.name, x.assetId, x.dex])).toEqual([
      ['BTC', 0, ''],
      ['ETH', 1, ''],
      ['xyz:XYZ100', 110000, 'xyz'],
      ['xyz:TSLA', 110001, 'xyz']
    ])
    expect(perpAssetId(merged.universe, 'xyz:TSLA')).toBe(110001)
    expect(perpAssetId(merged.universe, 'ETH')).toBe(1)
    expect(perpAssetId(merged.universe, 'nope')).toBe(-1)
  })

  it('keeps colliding margin table ids apart', () => {
    const xyzTable = merged.universe.find((x) => x.name === 'xyz:TSLA')!.marginTableId
    expect(xyzTable).not.toBe(1)
    expect(new Map(merged.marginTables).get(xyzTable)?.marginTiers[0].maxLeverage).toBe(20)
    expect(new Map(merged.marginTables).get(1)?.marginTiers[0].maxLeverage).toBe(40)
  })

  it('lists the dexes it included', () => {
    expect(merged.dexes.map((d) => d.name)).toEqual(['', 'xyz'])
  })
})

describe('mergeAssetCtxs', () => {
  it('lines contexts up with the merged universe, leaving holes for missing dex data', () => {
    const merged = mergePerpMetas(perpDexs, metas)
    const ctxs = mergeAssetCtxs(merged.universe, ['btc', 'eth'], { xyz: ['xyz100', 'tsla'] })
    expect(ctxs).toEqual(['btc', 'eth', 'xyz100', 'tsla', undefined])
  })
})

describe('coin helpers', () => {
  it('splits dex coins', () => {
    expect(splitPerpCoin('xyz:TSLA')).toEqual({ dex: 'xyz', base: 'TSLA' })
    expect(splitPerpCoin('BTC')).toEqual({ dex: '', base: 'BTC' })
    expect(isHip3Coin('xyz:TSLA')).toBe(true)
    expect(isHip3Coin('@107')).toBe(false)
  })

  it('canonicalises route segments', () => {
    const universe = mergePerpMetas(perpDexs, metas).universe
    expect(canonicalPerpCoin('xyz%3ATSLA', universe)).toBe('xyz:TSLA')
    expect(canonicalPerpCoin('XYZ:tsla', universe)).toBe('xyz:TSLA')
    expect(canonicalPerpCoin('btc', universe)).toBe('BTC')
    expect(canonicalPerpCoin('NOTACOIN', universe)).toBeNull()
  })

  it('detects isolated-only markets', () => {
    expect(isIsolatedOnly({ ...u('a'), marginMode: 'noCross' })).toBe(true)
    expect(isIsolatedOnly({ ...u('a'), marginMode: 'strictIsolated' })).toBe(true)
    expect(isIsolatedOnly({ ...u('a'), onlyIsolated: true })).toBe(true)
    expect(isIsolatedOnly(u('a'))).toBe(false)
  })
})

describe('dexCollateralSource', () => {
  it('moves USDC from the main perp dex on manual accounts', () => {
    expect(dexCollateralSource({ isUnified: false, collateralToken: 0 })).toBe('')
  })
  it('moves any other collateral (e.g. USDH) from spot: the main dex only holds USDC', () => {
    expect(dexCollateralSource({ isUnified: false, collateralToken: 360 })).toBe('spot')
  })
  it('always uses spot on unified accounts', () => {
    expect(dexCollateralSource({ isUnified: true, collateralToken: 0 })).toBe('spot')
  })
})
