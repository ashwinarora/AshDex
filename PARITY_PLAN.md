# Hyperliquid Parity Plan

Goal: everything a user can do on app.hyperliquid.xyz, they can do on AshDex, and at least as well. Source research: the Hyperliquid Parity Audit (https://claude.ai/artifact/U4RaNjvd5CTK4ySrtxNN9A) and screenshots in `qa-screenshots/hl-parity-tour/`.

Decisions already made (6 Dec 2026):

- No builder fee is needed on new order types (trailing stops cannot carry one).
- Chase copies Hyperliquid: browser-run, no server.
- No TradingView licence. Charts stay on `lightweight-charts` v5 and get extended.
- Order of work is ours to choose (below).

## Ground rules

- **Network safety.** Signed actions only on testnet (`0x7b67…496e` in Rabby). Mainnet is read-only: browse and compare, never sign.
- **Git.** Work in the current tree. No commits, branches, or pushes. The user commits.
- **Dev server.** My own `next dev` on port **3031** (`NEXT_PUBLIC_HYPERLIQUID_NETWORK=testnet`). Port 3000 belongs to hl-tools. e2e runs through a throwaway in-repo Playwright config on port **3032** and is deleted after.
- **Chrome MCP.** `mcp__chrome-devtools__*`. Never `select_page` a Rabby popup; target it by pageId. Screenshots go to `qa-screenshots/parity/NN-name.png`.
- **Tests.** CLAUDE.md rules apply: failing test first for bugs, no fixed sleeps, never weaken assertions, never skip silently. `bun run verify` (tsc + vitest + e2e) before calling a phase done.
- **Style.** Match surrounding code: Tailwind 4 + Radix, Zustand selectors, `@/` imports, Prettier conventions.

## The build → test → fix loop

Every work item goes through this loop:

1. **Read** the surrounding code and, for anything signed, capture Hyperliquid's own payload on testnet first.
2. **Build** the feature. Put pure logic in `src/utils/**` with Vitest tests (pricing, payload shaping, math, formatting).
3. **Type-check and unit-test** (`bun run tsc`, `bun run test`).
4. **e2e under stubs.** Add or extend Playwright specs, extending fixtures in `e2e/fixtures/` as needed.
5. **Live Chrome MCP pass** on `localhost:3031` against testnet. Run the item's edge-case list from the matrix below. Check the console and network on every step (exact `/exchange` payloads via `list_network_requests` + `get_network_request`). Take screenshots.
6. **Compare with Hyperliquid** where it helps: the same action on app.hyperliquid-testnet.xyz, payload against payload.
7. **Fix** what broke, then go back to step 3. An item is done only when a full pass finds nothing.

At the end of each phase: run `bun run verify`, do a regression pass of earlier phases in the browser, and update the progress table below. At the end of everything: a full sweep across all markets and screen sizes (see "Final sweep").

## Phases

### Phase 1: core trading correctness and parity

| #    | Item                       | Scope                                                                                                                                                                                                                                                                                                       | Key files                                                                    |
| ---- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1.1  | Market orders              | `tif: 'FrontendMarket'` for perp and spot market orders, Market Close, Close All (market) and Reverse. Unfilled remainder is cancelled, never rests. Show "filled X of Y" when partial.                                                                                                                     | `MarketOrder.tsx`, `placePerpOrder.ts`, `placeSpotOrder.ts`, close modals    |
| 1.2  | Slippage estimate          | "Est: x% / Max: y%" from walking the live L2 book for the entered size. Warn when the book can't fill the size within max slippage.                                                                                                                                                                       | `MarketOrder.tsx`, new `utils/slippage.ts`                                   |
| 1.3  | TIF selector               | Limit: GTC / IOC / ALO dropdown (replaces the Post Only checkbox). Scale: GTC / ALO.                                                                                                                                                                                                                      | `LimitOrder.tsx`, `Scale.tsx`, `ScaleSpot.tsx`                               |
| 1.4  | Take Limit / Take Market   | New order tabs that send `tpsl: 'tp'`. Trigger-direction hints for both sides.                                                                                                                                                                                                                            | `TradeUIStore.ts`, `StopMarket.tsx`, `StopLimit.tsx`, `PlaceOrderBox/index`  |
| 1.5  | Order modify               | Inline edit of price and size on Open Orders rows (perps, spot, outcomes, trigger orders, TP/SL children) via `modify` with `a: true`. Tick/lot rounding, min-notional and reduce-only checks.                                                                                                             | `OpenOrders.tsx`, new `utils/orders/modify.ts`                               |
| 1.6  | Trailing Stop              | Perps-only order tab: retracement % or USDC (5% / 10% presets), size, Reduce Only, optional Activation Price. `trailingStop` action signed with `signL1Action` (key order verified on testnet). Rendered in Open Orders and Order History with its trigger condition. Cancel works.                       | new `TrailingStop.tsx`, new `utils/orders/trailingStop.ts`                   |
| 1.7  | Position row               | PNL with ROE %; TP/SL column showing live TP and SL prices with an edit pencil; inline Close buttons Limit · Market · Trailing · Reverse (Reverse = market order for 2× size the other way); margin-mode switch from the leverage modal.                                                                  | `Positions.tsx`, `TPSL_Cell.tsx`, `LeverageModal.tsx`, new modals            |
| 1.8  | Funding History            | New tab: Time, Market, Size, Side, Payment, Rate. Paginated `userFunding` plus the `userFundings` WS feed.                                                                                                                                                                                                | `UserData.tsx`, new `FundingHistory.tsx`                                     |
| 1.9  | Trades tape                | "Trades" tab beside the order book: `trades` WS per coin, price, size, time, side colour, explorer link.                                                                                                                                                                                                 | `OrderBook.tsx`, new `TradesTape.tsx`                                        |
| 1.10 | Order confirmation + guard | Confirm modal (open / close / reverse, each togglable, default off, with "Don't show again"). The fat-finger guard is always on: it warns when the limit is more than 3% through the best price, or when a typed price is more than 10× off the mid.                                                     | new `ConfirmOrderModal.tsx`, `OrderButton.tsx`                               |
| 1.11 | Multi-leg statuses         | Report every leg's status for TP/SL batches and scale orders (today only `statuses[0]` is read).                                                                                                                                                                                                           | `placePerpOrder.ts`, `Scale.tsx`, `ScaleSpot.tsx`                            |

### Phase 2: Chase

| #   | Item            | Scope                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 | Chase engine    | Pure pricing (`utils/chase/pricing.ts`): one tick inside the best bid or ask, ignoring our own resting size; equal to the touch when the spread is one tick; Max Chase Distance cap. Driver (`ChaseStore`): ALO order with a tagged cloid. It re-prices on `bbo` / `l2Book` changes, throttled, using the same call Hyperliquid uses (captured first). It retries ALO rejections, tracks fills via `orderUpdates` / `userFills`, and allows at most 5 active. |
| 2.2 | Lifecycle       | Unload, wallet disconnect, address or treasury switch and network change stop the engine; the order stays as a plain limit, as on Hyperliquid. The Terminate button cancels. Editing a chase order from Open Orders terminates the chase.                                                                                                                                                                                |
| 2.3 | UI              | Chase order tab on perps, desktop only (Chase Price live, Size, Reduce Only, Max Chase Distance). A Chase tab with Active / History (history kept in localStorage per address): Market, Size, Executed Size, Avg Price, Max Distance, % Completed, Reduce Only, Created, Terminate. The confirmation copy explains that chase runs in the browser.                                                                       |

### Phase 3: HIP-3 markets and the market selector

| #   | Item              | Scope                                                                                                                                                                                                                                                                                                         |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 | Perp universe     | `perpDexs` + `allPerpMetas` + `allDexsAssetCtxs` → one perp universe. Asset id is `100000 + dexIndex × 10000 + i` for HIP-3, `i` for the main dex. One helper replaces every `getPerpsUniverseIndex` call. Coins look like `xyz:TSLA`.                                                                         |
| 3.2 | User state        | `allDexsClearinghouseState` (positions on all dexes) and open orders across dexes. Positions, Open Orders, history and TP/SL work for HIP-3 coins. Collateral token per dex. In Manual account mode, explain or perform the per-dex transfer. Unified mode needs nothing extra.                                |
| 3.3 | Trading rules     | Max leverage, `onlyIsolated` / margin-mode restrictions, growth-mode and OI caps (`perpsAtOpenInterestCap`), deployer fee scale shown in Fees, delisted or sunset dexes hidden.                                                                                                                                |
| 3.4 | Routes and pages  | `/xyz:TSLA` works (URL-encoded colon). Header stats, chart, book, trades and funding work for HIP-3 coins.                                                                                                                                                                                                      |
| 3.5 | Market selector   | One list: All, Perps, Spot, Crypto, Tradfi, HIP-3, Trending (from `perpCategories` and volume). "Strict" toggle (verified dexes only; the definition is decided after inspecting what Hyperliquid shows). Columns: Last, 24h, 8h Funding, Volume, OI, max leverage and dex badges. Keys: ⌘K, arrows, Enter, ⌘S, Esc. Favourites shared. Fix the zero-width characters in the favourites compare. |

### Phase 4: charts and trader experience

| #    | Item                | Scope                                                                                                                                                                                                                                                      |
| ---- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1  | Indicators          | Pure math in `utils/indicators/*` (SMA, EMA, Bollinger, VWAP, RSI, MACD), unit-tested against known values. Overlays on the price pane; RSI and MACD in their own v5 panes. Indicator menu, per-indicator settings, saved per user in localStorage.          |
| 4.2  | Chart types, scales | Candles, hollow candles, bars, line, area, Heikin-Ashi. Log and % scale. Range presets. Timezone (local / UTC).                                                                                                                                              |
| 4.3  | Trading on chart    | Fill markers (buys and sells) from `userFills`. Drag an order line to modify the order (uses 1.5). × on a line cancels the order. Position line shows PnL.                                                                                                    |
| 4.4  | Drawings            | Horizontal line, trend line, ray, rectangle, measure, via v5 series primitives. Saved per coin in localStorage. Remove all.                                                                                                                                   |
| 4.5  | Funding chart       | "Funding" tab beside Chart: rate and cumulative rate, 1h / 8h / annualised.                                                                                                                                                                                  |
| 4.6  | Settings panel      | Gear in the header. Confirmations (1.10), Hold to Close All, Transaction Delay Protection (`defaultExpiresAfter`), Spot Dusting (`spotUser` toggle), order-book click-to-fill size, animate order book, chart buys/sells and PnL, fill sounds, background fill notifications (Notification API), show all warnings, verbose errors. Persisted. |
| 4.7  | Fill notifications  | `userFills` WS → toast + optional sound + browser notification when the tab is hidden.                                                                                                                                                                       |
| 4.8  | Share PnL card      | Canvas image: ROE, side, leverage, entry, mark, AshDex referral code and link, custom text. Save Image, Copy Image, Copy Link, Share on X.                                                                                                                    |
| 4.9  | Table tools         | Filters (Type, Side, Role, Market, current market only), Aggregate toggle on Trade History, CSV export on Trade, Funding and Order history and Deposits, explorer link per fill and per order.                                                              |
| 4.10 | Theme               | Light / dark toggle, only if the colours are already tokenised enough to do it properly (checked first; otherwise logged as out of scope with the reason).                                                                                                    |

### Phase 5: account products

| #    | Item                     | Scope                                                                                                                                                                                                                                                         |
| ---- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5.1  | Earn                     | `/earn`: reserves table (LTV, APY, oracle price, total supplied and borrowed), my supplied, borrowed, interest and health factor. Supply / Withdraw / Borrow / Repay modals (`borrowLend`). Interest tab (`userBorrowLendInterest`). Earn action history. "Repay" on Balances rows. |
| 5.2  | Vaults                   | `/vaults`: protocol + user vaults with APR, TVL, my deposit, age, sparkline, filters and search. `/vaults/[address]`: performance, positions, depositors, my equity, Deposit / Withdraw (`vaultTransfer`) with lock-up rules. Create Vault (`createVault`).          |
| 5.3  | Staking                  | `/staking`: validators (stake, uptime, APR, commission, status), my stake. Transfer spot ↔ staking (`cDeposit` / `cWithdraw`), Delegate / Undelegate (`tokenDelegate`) with lock-ups, pending withdrawals, reward and action history, Claim rewards. |
| 5.4  | Sub-accounts             | `/sub-accounts`: list, create, rename, USDC and spot transfers. "Trade as sub-account" through the existing trading-account pill, using `defaultVaultAddress` on the agent client.                                                                         |
| 5.5  | Deposits and withdrawals | Multi-asset deposit and withdraw via Unit (generated deposit addresses, minimums, fee estimate, operation status) for the assets Hyperliquid lists, plus the USDC routes.                                                                                     |
| 5.6  | Referrals                | `/referrals`: enter code, create code, referred traders, rewards, claim.                                                                                                                                                                                      |
| 5.7  | Portfolio upgrades       | Fee schedule modal (tiers, staking discount, maker rebates, the AshDex builder fee shown honestly). Swap Stablecoins (USDC ↔ USDT, IOC). Scope selector Perps / +Spot / +Vaults; vault, earn and staking equity tiles. Interest tab. Portfolio-margin collateral details. |
| 5.8  | Account admin            | API wallets page (`extraAgents`, named agents with expiry, remove). Builder approvals page (`approvedBuilders`, revoke), plus graceful handling when the user has revoked the AshDex builder. Link staking account (implemented; tested only up to the signature prompt because linking is permanent). |

### Phase 6: long tail

| #   | Item               | Scope                                                                                                                                           |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 6.1 | Funding comparison | `/funding`: HL vs Binance vs Bybit from `predictedFundings`, sortable, with arb columns.                                                         |
| 6.2 | Leaderboard        | `/leaderboard`, if Hyperliquid's public stats feed allows browser reads; otherwise documented as blocked.                                        |
| 6.3 | Announcements      | Listings / delistings / updates popover and page, if a browser-readable feed exists; otherwise AshDex's own release notes.                       |
| 6.4 | Header and More    | Nav for the new pages; More menu (Sub-accounts, API, Builder approvals, Funding comparison, Leaderboard, Explorer, Docs). Remove the "Earn, Borrow & Stake" claim from onboarding only if Earn did not ship. |

### Out of scope, with reasons (the user can override)

- **Language switcher.** A translation layer needs real translations for every string; there are no users asking for it yet.
- **Mobile QR hand-off and Points.** These are tied to Hyperliquid's own app and points programme.
- **Native multisig page.** AshDex's treasury mode already covers trading for multisigs through hl-tools.

## Live test matrix (Chrome MCP, testnet)

Every item is exercised on these markets where it applies: **BTC** (deep perp), **a thin testnet perp** (partial fills), **HYPE/USDC spot**, **a thin spot pair**, **an outcome market**, **a HIP-3 market**. Also exercised: treasury mode (no wallet), unified vs manual account mode, and phone (390 px), tablet (820 px) and desktop widths.

Edge cases to run (not exhaustive; add as found):

- **Market:** size larger than the book within slippage (remainder must cancel, never rest); reduce-only larger than the position; min notional ($10); size decimals; spot buy and sell; Close All with mixed long and short; Reverse with TP/SL attached (the TP/SL must be cancelled or replaced).
- **Limit TIF:** ALO that would cross (rejection shown clearly); IOC with no fill; GTC far from the market; price beyond oracle bands (rejection text).
- **Take / Stop:** both sides, trigger on the wrong side of mark (warning), reduce-only, limit variants with and without a gap.
- **Modify:** price and size; size below filled; size below min notional; tick rounding; an order that filled meanwhile; a partially filled order; trigger orders; TP/SL children; spot; outcome; rapid repeated edits.
- **Trailing:** % and USDC; with and without activation; closing long and short; opening; reduce-only beyond the position; 0 and absurd values; cancel; the position closing auto-cancels it; display updates as the trigger moves.
- **Chase:** buy and sell; partial fills; the price running away (re-prices); the price coming back (no self-chasing); ALO reject → retry; max distance reached; a 6th chase blocked; terminate; refresh leaves a limit; disconnect; switch address; reduce-only chase; market where we are the only bid.
- **HIP-3:** browse mainnet dexes read-only; trade on a testnet dex with liquidity; isolated-only; positions and orders across dexes in every table; close; TP/SL; modify; trailing; chase.
- **Earn, Vaults, Staking, Sub-accounts, Referrals, Deposits:** every action at least once on testnet, plus the documented failure states (lock-ups, insufficient balance, health factor limits, volume requirements).
- **Settings:** each toggle has a visible effect and survives a reload.
- **Charts:** every indicator and type on BTC, spot and HIP-3; drag-modify; drawings survive a reload and a coin switch; interval switch keeps indicators.

## Final sweep

1. `bun run verify` is green (any pre-existing flake is noted with its baseline, see memory notes on `advanced-orders` and BUG-051).
2. Full Chrome MCP pass over the matrix at desktop, tablet and phone widths. Console clean (no new errors) on every page.
3. Mainnet read-only pass: every page renders with real data (HIP-3 list, vaults, validators, reserves, funding comparison).
4. Testnet wallet left flat: no positions, no open orders, no active chases.
5. `QA_ISSUES.md` updated for anything this fixes (e.g. BUG-018).
6. A final report: what shipped, what was verified and how, anything blocked and why, and the full diff summary for the user to commit.

## Progress

| Phase | Item | Status | Notes |
| ----- | ---- | ------ | ----- |
| 1 | 1.1 Market orders (FrontendMarket) | done, live-verified | Perp/spot market, Market Close, Close All. Partial fill on thin testnet book: 0.00493 of 0.05 filled, remainder cancelled, nothing resting. Fixed Market Close USD sizing (used bound price, not mid). |
| 1 | 1.2 Slippage estimate | done, live-verified | `useL2Book` + `estimateMarketFill`; "Est / Max" row + insufficient-liquidity warning. |
| 1 | 1.3 TIF selector | done | Limit GTC/IOC/ALO; Scale + ScaleSpot GTC/ALO (scale ALO live-verified). |
| 1 | 1.4 Take Limit / Take Market | done, live-verified | `TriggerPriceInput` with direction hint. Fixed: stop price input could not accept decimals (parseFloat on each keystroke). Toast now names the trigger. |
| 1 | 1.5 Order modify | done, live-verified | Inline price/size/trigger edit; `a: true` only when required. Fixed: cells remounted on every openOrders push (closed editors); Portfolio cancels resolved spot coins against perps. |
| 1 | 1.6 Trailing Stop (form) | done, live-verified | Key order: type, asset, isBuy, sz, reduceOnly, retracement, activationPx (alphabetical signs for the wrong address). Open Orders shows "Market" + "Trigger / Retracement". |
| 1 | 1.11 Multi-leg statuses | done | Perp, spot, Close All, scale. Statuses read from thrown ApiRequestError too. |
| 1 | Scale fixes | done, live-verified | Prices were `toFixed(0)` (broke sub-$10 assets); reduce-only ignored; ScaleSpot asset id came from a volume-filtered list (wrong market possible); leverage now applied. |
| 1 | 1.7 Position row | done, live-verified | PNL+ROE, funding as P&L (−sinceOpen, matches HL), TP/SL column, inline Limit/Market/Trailing/Reverse. Reverse live: 0.00099 long → short → long; exchange auto-cancelled reduce-only trailing stops. Margin-mode switch on open position is refused by HL, so the modal shows it read-only. Fixed size display (0.00099 showed as 0.0010). |
| 1 | 1.8 Funding history | done, live-verified | 90-day `userFunding` (paged), net total, CSV export. |
| 1 | 1.9 Trades tape | done, live-verified | `trades` WS, explorer links. Book stays mounted while Trades shows (remount lost the shared l2Book snapshot). |
| 1 | 1.10 Confirm modal + fat-finger guard | done | Confirm modal opt-in via SettingsStore (default off per BUG-010; toggle UI lands in 4.6). Limit warning names the % through mid, red above 3%, now on spot too. |
| 1 | e2e | done | `e2e/parity-trading.spec.ts` (13 tests). Fixture gained `wsStub`; `exchangeStub`/`wsStub` now take `{ reply }` / `{ push }` objects (a bare function in `test.use` is treated as a fixture, so the documented form never worked). Full suite: only BUG-051 a11y fails, and clean HEAD fails it 15/16 vs 11/16 here. |
| 2 | 2.1–2.3 Chase | done, live-verified | ALO + random cloid; re-price = one `modify` by cloid without always-place (HL sends cancel + new order). Live: start, post-only retry, forced re-price 0.9928→0.9936 on ATOM, fills tracked by cloid, reduce-only chase, Terminate (cancelByCloid), History. Max Chase Distance (undocumented by HL): stops re-pricing at start ± distance and keeps resting. Ends on tab close/reload, account switch, external cancel/edit, rejection; < $10 remainder is left resting. Desktop + perps only, max 5. |
| 2 | Exact-book socket | done | SDK routes l2Book frames by coin only, so grouped order-book frames leaked into exact listeners (and vice versa). Exact books now use a second socket (`exactBookSocket`). `useL2Book` seeds from REST. |
| 2 | e2e | done | `e2e/chase.spec.ts` (4). Stub now acks (un)subscribes like the server: without it the SDK dropped every listener after a 10 s timeout. Suite time 1.5 min → 37 s. `pushWs` helper for later frames. |
| 3 | 3.1 Perp universe | done, live-verified | `perpDexs` + `allPerpMetas` merged after the main meta (main ids unchanged; HIP-3 entries carry `assetId` = 100000 + dex×10000 + i; margin tables re-keyed per dex). Contexts: main `assetCtxs` (realtime) + `allDexsAssetCtxs` (~5–10 s); selected HIP-3 market also gets `allMids({dex})`. Every exchange call now sends the real asset id. |
| 3 | 3.2 User state | done, live-verified | Positions from `allDexsClearinghouseState`; open orders via `openOrders` dex `ALL_DEXS` (server-verified). Live on testnet otrk:SIM01: limit, modify, cancel, market buy, merged position, market close. |
| 3 | 3.3 Trading rules | done | Isolated-only (`noCross`/`strictIsolated`) forced in form + leverage call; deployer fee scale shown; size max from `activeAssetData.availableToTrade` (per-dex collateral differs). OI-cap notice (any perp). Unified accounts share collateral; testnet `ignp` refuses ("User requires approval" → plain-language message). Manual accounts get a per-dex Transfer (sendAsset; live-verified). HIP-3 deployer disclaimer (shared with HIP-4 venues). |
| 3 | 3.4 Routes | done | `/xyz:TSLA`, `%3A` and case-insensitive routes canonicalised; waits for HIP-3 metas before redirecting. |
| 3 | 3.5 Market selector | done, live-verified | One `MarketTable` (perps + HIP-3 + spot): All/Perps/Spot/Crypto/Tradfi (`perpCategories`)/HIP-3/Trending/Favorites, Strict (hides dead markets, as HL), 8h funding, OI, leverage/dex/SPOT badges, sortable, ⌘K / arrows / Enter / ⌘S. Old PerpsTable, SpotTable and marketList(.test) removed (delisted rule now tested in marketCatalog). |
| 3 | e2e | done | `e2e/hip3.spec.ts` (4) with xyz fixtures. Fixed: HIP-3 mids lost when contexts beat the metas. Full suite 84 passed. |
| 4 | 4.1 Chart | done, live-verified | Toolbar: Chart/Funding, 6 chart types (candles, hollow, Heikin-Ashi, bars, line, area), indicators (MA, EMA, Bollinger, VWAP in the price pane; RSI, MACD in their own panes; periods editable; persisted), log / % scale, fill markers (grouped per bar), horizontal + trend drawings per coin (persisted), live position PnL on the entry line, every open order drawn (TP/SL/trailing labelled). **Drag an order line to modify it** (limit price or trigger; refuses drops that would fill/trigger at once; ends a chase first) — live on testnet: modify 42000→39867 without `a`, refusal past market, cancel. Funding view: 30-day hourly history, average, APR. Fixed during testing: lightweight-charts drops a quick second click elsewhere (trend lines), so drawings read DOM mouse events. |
| 4 | 4.2 Fills feed | done | One `userFills` subscription (`FillsWatcher`): refreshes Trade History (was never refetched) and chart markers; fill toasts (skips the taker fill of an order you just placed), optional sound and background notification. |
| 4 | 4.1b Chart extras | done, live-verified | Range presets 1D/5D/1M/3M/1Y/All (pick interval + frame range), local/UTC time axis, × on each order line cancels it, ray and measure tools (measure: Δ price, %, bars, span), oscillator panes scale with chart height (phones). Funding view: 1h / 8h / APR units and a cumulative line. **Not done: rectangle drawing** (needs a custom series primitive; deferred). |
| 4 | 4.6 Settings | done, live-verified | Header ⚙ dialog: confirm orders, confirm reversal (off → Reverse sends at once), hold-to-confirm Close All, transaction delay protection (`defaultExpiresAfter` = now + 10 s on agent actions), verbose errors (raw reply under the toast), order-book click sets size, animated depth bars, chart fills / PnL, fill toasts / sound / background notifications (asks permission), restore defaults. Account section: spot dusting (`spotUser` toggleSpotDusting, read from `webData2`) — live toggled off/on on testnet, left on. |
| 4 | 4.8 Share PnL | done, live-verified | Canvas card (market, dex, side, leverage, ROE, optional PnL $, entry, mark, note) → Save image, Copy image, Share on X. Share icon next to each position's PnL. |
| 4 | 4.9 Table tools | done, live-verified | Shared toolbar on Trade / Funding / Order / Deposits history: "This market", side, Aggregate (trade history: aggregated vs raw fills), CSV export everywhere. Fill time links to the explorer. HIP-3 coins shown with dex badge. **Bug fixed:** testnet explorer links in Deposits pointed at testnet.hyperliquid.xyz (doesn't resolve). |
| 4 | 4.10 Theme | out of scope (reason) | Not tokenised: 578 hard-coded `text-white`, 123 `bg/border-white/x`, 68 hex literals. A light theme would be a rewrite of most components, not a toggle. |
| 4 | e2e | done | `e2e/chart-tools.spec.ts` (7) + Settings (4) in `parity-trading.spec.ts`. Full suite: 93 passed; 2 known flakes (BUG-051 slider race, advanced-orders reopen race; both fail on clean HEAD). Note: the Funding History export test now targets the shared toolbar's `history-export`. |
| 5 | 5.1 Earn | done, live-verified | `/earn`: health factor, totals, Supply table (LTV, APY, oracle, yours, total), Borrow table (quote assets only), Interest tab, Earn action history (ledger). `borrowLend` via agent; Max on Withdraw/Repay sends `amount: null` (all, incl. accrued interest). Live testnet: supply 1.5 USDC → withdraw all; supply 2 PURR → borrow 1.5 USDC (health 3.04) → repay all → withdraw all. **Bugs found and fixed live:** exactly $1 is refused by the exchange (client now requires > $1); Max used the trading lot size (PURR szDecimals 0) so it withdrew 1 of 1.99999 — amounts now use token weiDecimals and Max means "all". **New guard:** a supply that leaves a sub-$10 spot remainder warns about spot dusting (seen live: Hyperliquid dust-converted the 0.998 PURR left over within minutes). |
| 5 | 5.2 Vaults | done, live-verified | `/vaults` from Hyperliquid's public stats feed (info `vaultSummaries` is empty): protocol vs user vaults, strategy children hidden, APR, TVL, your deposit, age, 30d sparkline, search, sort, closed toggle, paging. `/vaults/[address]`: description, stats, account value / PnL chart by period, positions, depositors, Deposit / Withdraw (`vaultTransfer`, exact micro-USD). Live: deposited $10 into testnet HLP (locked 4 days), withdrawal refused with the lock-up time. **Fixed:** deposit showed $0 available on unified accounts (now uses the unified-aware balance). |
| 5 | 5.3 Staking | done, live-verified | `/staking`: spot / delegated / undelegated / unstaking, validators (stake, 7d APR, uptime, commission, status), delegate / undelegate per validator, Spot ↔ Staking, rewards, readable history. Wallet-signed (Rabby): live cDeposit 0.005 HYPE → tokenDelegate → lock refusal → undelegate → cWithdraw; testnet queue finished and HYPE returned. Copy no longer hard-codes mainnet's 1-day / 7-day timings. |
| 5 | 5.4 Sub-accounts | partly | `/account?tab=sub-accounts`: list, create (gated on Hyperliquid's $100k volume, shown up front), rename, USDC in/out. Live: create refused by the exchange as expected ($7,030 traded). **Deferred: trading as a sub-account** (needs the trading-account pill to carry `vaultAddress` through every order path and subscription). |
| 5 | 5.5 Unit deposits | deferred (reason) | HyperUnit's API is browser-readable, but deposit addresses must be verified against Unit's guardian signatures before display; shipping unverified addresses risks real funds. Needs Unit's verification spec. |
| 5 | 5.6 Referrals | done | Referred-by, volume, rewards, claim, create code (stage-aware: "trade $X more"), apply a code, referred traders table. |
| 5 | 5.7 Portfolio | partly | Fee schedule (tiers, your tier, 14-day volume, referral/staking discounts, AshDex builder fee stated) in Account › Fees; Vaults / Earn / Staking tiles on Portfolio. Not done: stablecoin swap modal (USDT/USDC is tradeable on Spot), portfolio-margin collateral details. |
| 5 | 5.8 Account admin | done, live-verified | API wallets: generate key (shown once), name + expiry (`valid_until`, ≤180 d), authorize, remove (zero address + listed name) — live round trip with Rabby, list restored. Builder approvals with revoke (`maxFeeRate: 0%`), AshDex's own flagged with a warning. Header **More** menu (Staking, account tabs, Explorer, Docs). |
| 5 | e2e | done | `e2e/account-products.spec.ts` (6). |
| 6 | 6.1 Funding comparison | done, live-verified | `/funding`: Hyperliquid vs Binance vs Bybit from `predictedFundings`, normalised per hour (venues pay every 1/4/8 h), 1h / 8h / APR, widest gap with the side to take, search, sort. |
| 6 | 6.2 Leaderboard | done, live-verified | `/leaderboard` from Hyperliquid's public stats feed (26 MB testnet / 39 MB mainnet, compacted on arrival; ~6.5 s, ~125 MB heap): day/week/month/all time × PnL/ROI/volume (ROI excludes accounts under $100k), search, your rank. |
| 6 | 6.3 Announcements | out of scope (reason) | No browser-readable announcements feed found, and AshDex has no release-notes source to show instead. |
| 6 | 6.4 Navigation | done | More menu (Staking, Funding comparison, Leaderboard, account tabs, Explorer, Docs). Hamburger below 1280 px; Earn / Vaults in the top bar from 1536 px, under More below that. Settings in the phone menu. |
| Sweep | Responsive | done | Production build checked at 375 / 820 / 1280 / 1440 / 1920 px on every page: no horizontal overflow. **Fixed:** header overflow on phones with a connected wallet (pre-existing: mode badge; worsened by the gear) and on tablets (nav too long); trade-page columns missing `min-w-0` (book + order form pushed off screen at 1280). |
| Sweep | Console | done | **Fixed:** `activeAssetData` subscribed on spot (Hyperliquid rejects it; pre-existing uncaught error); outcome-settlement frames without `updates` on mainnet (pre-existing `flatMap` crash). |
| Sweep | Mainnet read-only | done | xyz HIP-3 market (chart, book, disclaimer, deployer bar), HIP-3 / Tradfi tabs, vaults (HLP $145M), funding — no signing. |
| Sweep | Verify | done | tsc clean · 455 unit tests · 101 e2e passed (3 pre-existing skips) on a production build · `next build` OK. Known flakes (BUG-051 slider race, advanced-orders reopen) passed in the final runs. |
| Sweep | Testnet wallet | left as found, two exceptions | BTC 0.00099 long untouched; no open orders; Earn / Staking empty; API wallets restored. **$10 sits in testnet HLP** (locked until 10 Dec 2026 ~18:53 IST, then withdrawable at /vaults). **0.998 PURR was dust-converted to ~$4.52 USDC** by Hyperliquid after the Earn test left it as a sub-$10 remainder (now warned about in the Earn dialog). |

Testnet note: wallet 0x7b67…496e holds a 0.00099 BTC long the user opened on HL testnet (10:52 UTC, their FrontendMarket test). Leave it alone.
