import type * as hl from '@nktkas/hyperliquid'
import { toast } from 'sonner'
import { useChaseStore, liveChases } from '@/store/ChaseStore'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { chaseTarget, newCloid, priceTick, type Level } from '@/utils/chase/pricing'
import {
  applyFill,
  endChase,
  isLive,
  MAX_ACTIVE_CHASES,
  remainingSize,
  type Chase
} from '@/utils/chase/state'
import { formatPrice } from '@/utils/utils'
import { normalizeDecimalString } from '@/utils/decimalString'
import { outcomeOf } from '@/components/Trading/PlaceOrderBox/components/reportOrderOutcome'
import type { OrderBuilder } from '@/utils/treasury/orderBuilder'
import { exactBookClient } from '@/lib/exactBookSocket'

/**
 * Browser-run chase orders (Hyperliquid's "Chase"): a post-only (ALO) limit
 * that re-prices to one tick inside the best bid/ask until filled.
 *
 * Re-pricing uses one `modify` addressed by the chase's cloid, without
 * always-place. That replaces the order in a single request (Hyperliquid's
 * app sends cancel + new order), and if the old order filled meanwhile the
 * replacement is dropped, so a chase can never overfill.
 *
 * Chases live only in this tab. Closing or reloading it, or switching account,
 * ends them and leaves the order on the book as a plain limit, as on
 * Hyperliquid.
 */

const MIN_REPRICE_MS = 300
const POST_ONLY_REJECT = /post only order would have immediately matched/i
const MIN_NOTIONAL = 10

type StartParams = {
  account: string
  coin: string
  assetId: number
  szDecimals: number
  isBuy: boolean
  size: number
  reduceOnly: boolean
  maxDistance: number | null
  builder: OrderBuilder
}

class ChaseEngine {
  private books = new Map<
    string,
    { levels: [Level[], Level[]]; sub?: hl.ISubscription; pending?: boolean }
  >()
  private accountSubs: hl.ISubscription[] = []
  private account: string | null = null
  private inFlight = new Set<string>()
  private lastAction = new Map<string, number>()
  /** Oids we replaced ourselves; their "canceled" updates are expected. */
  private replacedOids = new Set<number>()
  /** Coins whose chase is still starting: their book must survive `releaseUnusedBooks`. */
  private startingCoins = new Map<string, number>()
  /** The builder each chase was started with, so a re-placed order carries it too. */
  private builders = new Map<string, OrderBuilder>()
  /** Price we last asked for, per chase, to spot edits made elsewhere. */
  private requestedPx = new Map<string, number>()

  private store = () => useChaseStore.getState()
  private hl = () => useHyperliquidStore.getState()

  get activeCount() {
    return liveChases().length
  }

  // ---- lifecycle -----------------------------------------------------------

  /** Called whenever the trading account changes (or on mount). */
  async setAccount(account: string | null) {
    if (account === this.account) return
    // Chases belong to the account that started them.
    for (const c of liveChases()) {
      this.end(c.id, 'terminated', 'Switched account; the order stays on the book as a limit order')
    }
    this.accountSubs.forEach((s) => s.unsubscribe().catch(() => {}))
    this.accountSubs = []
    this.account = account
    if (account) this.store().loadHistory(account)
  }

  /** Tab closing: chases can't outlive the tab. */
  terminateAll(reason: string) {
    for (const c of liveChases()) this.end(c.id, 'terminated', reason)
  }

  private async ensureAccountFeeds() {
    const client = this.hl().sdkSubscriptionClient
    if (!client || !this.account || this.accountSubs.length) return
    const user = this.account as `0x${string}`
    try {
      this.accountSubs.push(
        await client.orderUpdates({ user }, (updates) =>
          updates.forEach((u) => this.onOrderUpdate(u))
        ),
        await client.userFills({ user }, (event) => {
          if (event.isSnapshot) return
          event.fills.forEach((f) => this.onFill(f))
        })
      )
    } catch (error) {
      console.error('[chase] account feeds failed', error)
    }
  }

  private async ensureBook(coin: string) {
    if (this.books.has(coin)) return
    const entry: { levels: [Level[], Level[]]; sub?: hl.ISubscription } = { levels: [[], []] }
    this.books.set(coin, entry)
    const client = exactBookClient()
    const info = this.hl().sdkInfoClient
    // Snapshot first: the WS subscription may be shared and not re-send one.
    try {
      const snap = await info?.l2Book({ coin })
      if (snap) entry.levels = snap.levels as [Level[], Level[]]
    } catch {
      /* the WS feed below fills it in */
    }
    try {
      entry.sub = await client?.l2Book({ coin }, (data) => {
        entry.levels = data.levels as [Level[], Level[]]
        this.onBook(coin)
      })
    } catch (error) {
      console.error('[chase] book feed failed', error)
    }
    // Released while we were subscribing: don't leave the feed open.
    if (this.books.get(coin) !== entry) entry.sub?.unsubscribe().catch(() => {})
  }

  private releaseUnusedBooks() {
    const coins = new Set(liveChases().map((c) => c.coin))
    for (const [coin, entry] of this.books) {
      if (!coins.has(coin) && !this.startingCoins.has(coin)) {
        entry.sub?.unsubscribe().catch(() => {})
        this.books.delete(coin)
      }
    }
  }

  // ---- start / stop ----------------------------------------------------------

  async start(params: StartParams): Promise<boolean> {
    if (this.activeCount >= MAX_ACTIVE_CHASES) {
      toast.error(`Up to ${MAX_ACTIVE_CHASES} chase orders can run at once`)
      return false
    }
    const client = this.hl().sdkL1ActionClient
    if (!client) return false
    const coin = params.coin
    this.startingCoins.set(coin, (this.startingCoins.get(coin) ?? 0) + 1)
    try {
      return await this.startChase(params, client)
    } finally {
      const left = (this.startingCoins.get(coin) ?? 1) - 1
      if (left > 0) this.startingCoins.set(coin, left)
      else this.startingCoins.delete(coin)
    }
  }

  private async startChase(params: StartParams, client: hl.ExchangeClient): Promise<boolean> {
    await this.setAccount(params.account)
    await this.ensureAccountFeeds()
    await this.ensureBook(params.coin)

    const chase: Chase = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      account: params.account,
      coin: params.coin,
      assetId: params.assetId,
      szDecimals: params.szDecimals,
      isBuy: params.isBuy,
      size: params.size,
      reduceOnly: params.reduceOnly,
      maxDistance: params.maxDistance,
      cloid: newCloid(),
      startPx: null,
      restingPx: null,
      oids: [],
      filledSz: 0,
      filledNotional: 0,
      fillIds: [],
      status: 'starting',
      createdAt: Date.now()
    }
    this.store().add(chase)
    this.builders.set(chase.id, params.builder)

    // A post-only order can lose a race with the book; retry with a fresh price.
    for (let attempt = 0; attempt < 3; attempt++) {
      const target = this.target(chase.id)
      if (!target) {
        this.end(chase.id, 'failed', 'No price to chase: the order book is empty')
        return false
      }
      const px = formatPrice(target.px, chase.szDecimals).toString()
      let resultOrError: unknown
      try {
        resultOrError = await client.order({
          grouping: 'na',
          builder: params.builder,
          orders: [
            {
              a: chase.assetId,
              b: chase.isBuy,
              p: px,
              s: normalizeDecimalString(chase.size.toFixed(chase.szDecimals)),
              r: chase.reduceOnly,
              t: { limit: { tif: 'Alo' } },
              c: chase.cloid
            }
          ]
        })
      } catch (error) {
        resultOrError = error
      }
      const status = outcomeOf(resultOrError, ['main'])?.legs[0]?.status
      if (status?.kind === 'resting') {
        this.requestedPx.set(chase.id, target.px)
        this.store().update(chase.id, (c) => ({
          ...c,
          status: target.capped ? 'capped' : 'active',
          startPx: target.px,
          restingPx: target.px,
          oids: [...c.oids, status.oid]
        }))
        this.lastAction.set(chase.id, Date.now())
        return true
      }
      if (status?.kind === 'error' && POST_ONLY_REJECT.test(status.message)) continue
      const message =
        status?.kind === 'error'
          ? status.message
          : resultOrError instanceof Error
            ? resultOrError.message
            : 'Order was not accepted'
      this.end(chase.id, 'failed', message)
      toast.error(`Chase not started: ${message}`)
      return false
    }
    this.end(chase.id, 'failed', 'The book kept moving through the price; try again')
    return false
  }

  /** "Terminate": cancel the resting order and stop. */
  async terminate(id: string) {
    const chase = this.store().chases.find((c) => c.id === id)
    if (!chase || !isLive(chase)) return
    this.end(id, 'cancelled', 'Terminated')
    const client = this.hl().sdkL1ActionClient
    try {
      await client?.cancelByCloid({ cancels: [{ asset: chase.assetId, cloid: chase.cloid }] })
    } catch (error) {
      // Already filled or gone: nothing left to cancel.
      console.warn('[chase] cancel on terminate', error)
    }
  }

  /** Stop chasing without touching the order (e.g. before a manual edit). */
  detachByCloid(cloid: string, reason: string) {
    const chase = liveChases().find((c) => c.cloid === cloid)
    if (chase) this.end(chase.id, 'terminated', reason)
  }

  isChaseCloid(cloid: string | null | undefined) {
    return !!cloid && liveChases().some((c) => c.cloid === cloid)
  }

  private end(id: string, status: 'terminated' | 'cancelled' | 'failed', reason: string) {
    this.store().update(id, (c) => endChase(c, status, reason))
    this.requestedPx.delete(id)
    this.releaseUnusedBooks()
  }

  // ---- pricing -----------------------------------------------------------------

  private target(id: string) {
    const chase = this.store().chases.find((c) => c.id === id)
    const book = chase && this.books.get(chase.coin)
    if (!chase || !book) return null
    const [bids, asks] = book.levels
    const ref = Number(
      (chase.isBuy ? bids[0] : asks[0])?.px ?? (chase.isBuy ? asks[0] : bids[0])?.px
    )
    const tick = priceTick(ref, chase.szDecimals)
    if (!(tick > 0)) return null
    return chaseTarget({
      isBuy: chase.isBuy,
      bids,
      asks,
      own: chase.restingPx !== null ? { px: chase.restingPx, sz: remainingSize(chase) } : null,
      tick,
      startPx: chase.startPx,
      maxDistance: chase.maxDistance
    })
  }

  private onBook(coin: string) {
    for (const c of liveChases()) {
      if (c.coin === coin && c.status !== 'starting') void this.reprice(c.id)
    }
  }

  private async reprice(id: string) {
    if (this.inFlight.has(id)) return
    const chase = this.store().chases.find((c) => c.id === id)
    if (!chase || !isLive(chase) || chase.status === 'starting' || chase.restingPx === null) return
    const since = Date.now() - (this.lastAction.get(id) ?? 0)
    if (since < MIN_REPRICE_MS) {
      // Coalesce bursts of book updates into one re-price.
      setTimeout(() => void this.reprice(id), MIN_REPRICE_MS - since)
      return
    }
    const target = this.target(id)
    if (!target) return
    if (target.px === chase.restingPx) {
      const status = target.capped ? 'capped' : 'active'
      if (status !== chase.status) this.store().update(id, (c) => ({ ...c, status }))
      return
    }
    const remaining = remainingSize(chase)
    if (remaining <= 0) return
    if (!chase.reduceOnly && remaining * target.px < MIN_NOTIONAL) {
      // Re-placing would be rejected for size; leave what's left resting.
      this.end(
        id,
        'terminated',
        `Remaining size is under $${MIN_NOTIONAL}; left resting at ${chase.restingPx}`
      )
      return
    }
    const client = this.hl().sdkL1ActionClient
    if (!client) return

    this.inFlight.add(id)
    this.lastAction.set(id, Date.now())
    chase.oids.forEach((oid) => this.replacedOids.add(oid))
    this.requestedPx.set(id, target.px)
    try {
      await client.modify({
        oid: chase.cloid,
        order: {
          a: chase.assetId,
          b: chase.isBuy,
          p: formatPrice(target.px, chase.szDecimals).toString(),
          s: normalizeDecimalString(remaining.toFixed(chase.szDecimals)),
          r: chase.reduceOnly,
          t: { limit: { tif: 'Alo' } },
          c: chase.cloid
        }
      })
      this.store().update(id, (c) =>
        isLive(c) ? { ...c, restingPx: target.px, status: target.capped ? 'capped' : 'active' } : c
      )
    } catch (error) {
      await this.recover(id, error)
    } finally {
      this.inFlight.delete(id)
    }
  }

  /** After a failed re-price, find out what is actually on the book. */
  private async recover(id: string, error: unknown) {
    const chase = this.store().chases.find((c) => c.id === id)
    if (!chase || !isLive(chase)) return
    const message = error instanceof Error ? error.message : String(error)
    const info = this.hl().sdkInfoClient
    let state: string | undefined
    try {
      const res = await info?.orderStatus({
        user: chase.account as `0x${string}`,
        oid: chase.cloid
      })
      state = res && res.status === 'order' ? res.order.status : undefined
    } catch {
      state = undefined
    }
    if (state === 'open') return // still resting at the old price; the next book update retries
    if (state === 'filled') return // the fill feed finishes it
    if (POST_ONLY_REJECT.test(message) || state === 'canceled') {
      // The replacement lost the race and nothing rests: place a fresh one.
      this.store().update(id, (c) => ({ ...c, restingPx: null }))
      await this.replace(id)
      return
    }
    this.end(id, 'failed', message)
    toast.error(`Chase stopped: ${message}`)
  }

  private async replace(id: string) {
    const chase = this.store().chases.find((c) => c.id === id)
    const client = this.hl().sdkL1ActionClient
    if (!chase || !client) return
    const target = this.target(id)
    const remaining = remainingSize(chase)
    if (!target || remaining <= 0) return
    try {
      const res = await client.order({
        grouping: 'na',
        builder: this.builders.get(id),
        orders: [
          {
            a: chase.assetId,
            b: chase.isBuy,
            p: formatPrice(target.px, chase.szDecimals).toString(),
            s: normalizeDecimalString(remaining.toFixed(chase.szDecimals)),
            r: chase.reduceOnly,
            t: { limit: { tif: 'Alo' } },
            c: chase.cloid
          }
        ]
      })
      const status = outcomeOf(res, ['main'])?.legs[0]?.status
      if (status?.kind === 'resting') {
        this.requestedPx.set(id, target.px)
        this.store().update(id, (c) => ({
          ...c,
          restingPx: target.px,
          oids: [...c.oids, status.oid]
        }))
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!POST_ONLY_REJECT.test(message)) {
        this.end(id, 'failed', message)
        toast.error(`Chase stopped: ${message}`)
      }
      // Post-only race again: the next book update tries once more.
    }
  }

  // ---- account feeds --------------------------------------------------------

  private onOrderUpdate(update: hl.OrderUpdatesWsEvent[number]) {
    const { order, status } = update
    const chase = liveChases().find((c) => c.cloid === order.cloid || c.oids.includes(order.oid))
    if (!chase) return
    if (status === 'open') {
      if (!chase.oids.includes(order.oid)) {
        this.store().update(chase.id, (c) => ({ ...c, oids: [...c.oids, order.oid] }))
      }
      // Re-priced to something we didn't ask for: edited elsewhere.
      const asked = this.requestedPx.get(chase.id)
      if (!this.inFlight.has(chase.id) && asked !== undefined && Number(order.limitPx) !== asked) {
        this.end(chase.id, 'terminated', 'The order was modified, so the chase stopped')
      }
      return
    }
    if (status === 'filled') return // fills feed does the accounting
    if (status === 'canceled' && this.replacedOids.has(order.oid)) return // our own re-price
    if (status === 'canceled') {
      this.end(chase.id, 'cancelled', 'The order was cancelled outside the chase')
      return
    }
    const reason =
      status === 'reduceOnlyCanceled'
        ? 'Position closed (reduce-only order cancelled)'
        : `Order ${status}`
    this.end(chase.id, 'failed', reason)
  }

  private onFill(fill: hl.UserFillsResponse[number]) {
    for (const c of liveChases()) {
      this.store().update(c.id, (prev) => applyFill(prev, fill))
    }
    this.releaseUnusedBooks()
  }
}

export const chaseEngine = new ChaseEngine()
