/** One-line description of a fill for toasts and notifications. */
export function describeFill(
  fill: { coin: string; side: 'B' | 'A'; sz: string; px: string; dir?: string },
  label: string
): string {
  const verb = fill.side === 'B' ? 'Bought' : 'Sold'
  const dir = fill.dir && !/^(Buy|Sell)$/.test(fill.dir) ? ` · ${fill.dir}` : ''
  return `${verb} ${fill.sz} ${label} @ ${fill.px}${dir}`
}

/** Merge fills of one order that arrive in one batch (a sweep through several levels). */
export function groupFillsByOrder<T extends { oid: number; sz: string; px: string }>(
  fills: T[]
): T[] {
  const byOid = new Map<number, { fill: T; sz: number; notional: number }>()
  for (const f of fills) {
    const sz = Number(f.sz)
    const cur = byOid.get(f.oid)
    if (!cur) byOid.set(f.oid, { fill: f, sz, notional: sz * Number(f.px) })
    else {
      cur.sz += sz
      cur.notional += sz * Number(f.px)
    }
  }
  return [...byOid.values()].map(({ fill, sz, notional }) => ({
    ...fill,
    sz: String(Number(sz.toFixed(8))),
    px: String(Number((notional / sz).toPrecision(6)))
  }))
}
