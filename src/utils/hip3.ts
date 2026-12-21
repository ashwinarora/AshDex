import type { MetaResponse } from '@nktkas/hyperliquid/api/info'

/**
 * HIP-3 (builder-deployed perps). Each deployer runs a "perp dex" with its own
 * universe; coins are named `dex:COIN` (e.g. `xyz:TSLA`). The app keeps one
 * merged perp universe: the main dex first, at its own indices (so main-dex
 * asset ids are unchanged), then every HIP-3 dex in `perpDexs` order. Entries
 * carry their real exchange asset id.
 */

export type PerpUniverseEntry = MetaResponse['universe'][number] & {
  /** Exchange asset id (main dex: index; HIP-3: 100000 + dexIndex × 10000 + index). */
  assetId?: number
  /** Dex name; '' for the main dex. */
  dex?: string
  /** Spot token index used as collateral (0 = USDC). */
  collateralToken?: number
  growthMode?: string
  deployerFeeScale?: string
  onlyIsolated?: boolean
  marginMode?: string
}

export type PerpDexInfo = {
  name: string
  fullName: string
  index: number
  collateralToken: number
  deployer?: string
}

export type MergedPerpMeta = Omit<MetaResponse, 'universe'> & {
  universe: PerpUniverseEntry[]
  dexes: PerpDexInfo[]
}

/** Exchange asset id of the `index`-th asset of dex number `dexIndex` (0 = main). */
export const hip3AssetId = (dexIndex: number, index: number) =>
  dexIndex === 0 ? index : 100_000 + dexIndex * 10_000 + index

export const isHip3Coin = (coin: string | null | undefined) => !!coin && coin.includes(':')

/** `xyz:TSLA` → { dex: 'xyz', base: 'TSLA' }; main-dex coins have dex ''. */
export function splitPerpCoin(coin: string): { dex: string; base: string } {
  const i = coin.indexOf(':')
  return i < 0 ? { dex: '', base: coin } : { dex: coin.slice(0, i), base: coin.slice(i + 1) }
}

// Margin table ids are per dex and collide across dexes; give HIP-3 ones their own range.
const remapTableId = (dexIndex: number, id: number) =>
  dexIndex === 0 ? id : dexIndex * 1_000_000 + id

type PerpDexEntry = { name: string; fullName: string; deployer?: string } | null
type DexMeta = Pick<MetaResponse, 'universe' | 'marginTables'> & { collateralToken?: number }

/**
 * Merge `allPerpMetas` (aligned with `perpDexs`; index 0 = main dex) into one
 * universe. `includeDex` drops dexes the app shouldn't list (e.g. sunset ones).
 */
export function mergePerpMetas(
  perpDexs: PerpDexEntry[],
  metas: DexMeta[],
  includeDex: (name: string) => boolean = () => true
): MergedPerpMeta {
  const main = metas[0]
  const universe: PerpUniverseEntry[] = main.universe.map((u, i) => ({
    ...u,
    assetId: i,
    dex: '',
    collateralToken: main.collateralToken ?? 0
  }))
  const marginTables: MetaResponse['marginTables'] = [...main.marginTables]
  const dexes: PerpDexInfo[] = [
    { name: '', fullName: 'Hyperliquid', index: 0, collateralToken: main.collateralToken ?? 0 }
  ]

  for (let d = 1; d < metas.length; d++) {
    const dex = perpDexs[d]
    const meta = metas[d]
    if (!dex || !meta || !includeDex(dex.name)) continue
    const collateralToken = meta.collateralToken ?? 0
    dexes.push({
      name: dex.name,
      fullName: dex.fullName,
      index: d,
      collateralToken,
      deployer: dex.deployer
    })
    meta.universe.forEach((u, i) => {
      universe.push({
        ...u,
        marginTableId: remapTableId(d, u.marginTableId),
        assetId: hip3AssetId(d, i),
        dex: dex.name,
        collateralToken
      })
    })
    for (const [id, table] of meta.marginTables) marginTables.push([remapTableId(d, id), table])
  }
  return { universe, marginTables, dexes } as MergedPerpMeta
}

/** Asset id for a perp coin in the merged universe, or -1 when unknown. */
export function perpAssetId(universe: PerpUniverseEntry[] | undefined, coin: string): number {
  if (!universe) return -1
  const i = universe.findIndex((u) => u.name === coin)
  if (i < 0) return -1
  return universe[i].assetId ?? i
}

/** Can this market only be traded with isolated margin? */
export const isIsolatedOnly = (u: PerpUniverseEntry | undefined) =>
  !!u && (!!u.onlyIsolated || u.marginMode === 'strictIsolated' || u.marginMode === 'noCross')

/**
 * Resolve a route segment to the canonical coin: decodes `%3A`, matches dex
 * prefixes case-insensitively, and keeps the universe's own spelling
 * (`/IGNP:eth` → `ignp:ETH`, `/btc` → `BTC`). Returns null when unknown.
 */
export function canonicalPerpCoin(
  segment: string,
  universe: PerpUniverseEntry[] | undefined
): string | null {
  if (!universe) return null
  let raw = segment
  try {
    raw = decodeURIComponent(segment)
  } catch {
    /* keep raw */
  }
  const exact = universe.find((u) => u.name === raw)
  if (exact) return exact.name
  const lower = raw.toLowerCase()
  return universe.find((u) => u.name.toLowerCase() === lower)?.name ?? null
}

/**
 * Merge contexts: the main dex's (realtime) list, then each HIP-3 dex's, in
 * the merged universe's order. Missing dex data leaves `undefined` holes so
 * indices stay aligned.
 */
export function mergeAssetCtxs<T>(
  universe: PerpUniverseEntry[],
  mainCtxs: T[],
  dexCtxs: Record<string, T[]>
): (T | undefined)[] {
  const out: (T | undefined)[] = []
  const position: Record<string, number> = {}
  for (const u of universe) {
    const dex = u.dex ?? ''
    const i = position[dex] ?? 0
    position[dex] = i + 1
    out.push(dex === '' ? mainCtxs[i] : dexCtxs[dex]?.[i])
  }
  return out
}

/**
 * Where a HIP-3 dex's collateral is moved from (and back to) with `sendAsset`:
 * `''` is the main perp dex, which only holds USDC; everything else (and every
 * token on unified accounts) lives in spot.
 */
export const dexCollateralSource = ({
  isUnified,
  collateralToken
}: {
  isUnified: boolean
  collateralToken: number
}): '' | 'spot' => (isUnified || collateralToken !== 0 ? 'spot' : '')
