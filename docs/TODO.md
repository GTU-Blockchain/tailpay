# Hackathon Task Log (Dec 2026)

> Archived hackathon task list (Dec 2026), kept for history. Current plans are in [`docs/ROADMAP.md`](./ROADMAP.md).

Whoever takes a task writes their name next to it and checks the box when done. Deadline: **15 December 2026** (cutoff 23:59 UTC).

**Never cut:** single-transaction payment on mainnet and token ranking.

## Setup and accounts

- [x] Obtain the project's own CoinGecko API key (Analyst plan, on Vercel)
- [x] Obtain Jupiter API key (free tier, 1 req/s)
- [x] Obtain mainnet RPC key (Helius)
- [x] Android Studio + emulator, Phantom and Fake Wallet on the emulator
- [x] Choose the stack, create the template with `npx solana-mobile@latest create` (`expo-kit-minimal`, TypeScript)
- [x] Add `.env.example`, protect the `main` branch (PR + `ci` required)
- [x] Fund the test wallet with a little SOL and a few memecoins — **Uğur**

## Validation tests

- [x] Long-tail token payment test: do swap + payment fit in one transaction for real low-liquidity tokens (9 Dec 2026, `app/scripts/longtail-size-test.ts`, results in `docs/TECHNICAL.md`) — **Uğur**
- [x] First real-wallet payment test: $0.10 mainnet payment with Phantom on the emulator, verified with `findReference` (`findReference` verification is a separate item) — **Uğur**
- [x] Jupiter quote comparison: price difference between `/build` and `/order` — **Uğur**
- [x] CoinGecko call budget measurement: how many calls one payment screen uses (11 Dec 2026, `app/src/tailpay/services/coingeckoBudget.test.ts`, results in `docs/TECHNICAL.md`) — **Nazan**

## Proxy and infrastructure

- [x] Proxy skeleton and hosting (Vercel: https://tailpaysol.vercel.app)
- [x] CoinGecko and Jupiter endpoints, caching, rate limiting
- [x] Document and freeze the data contract between proxy and app (`docs/proxy-api.md`)
- [x] Deploy proxy to production, error and timeout behavior
- [x] CI build and first debug APK
- [ ] Signed release APK, clean-emulator install test — **Uğur**

## Pay flow and MWA

- [x] Connect wallet via MWA (Fake Wallet, mainnet; signing will be tested with the payment flow)
- [x] Swap + recipient account + exact USDC transfer + `reference`, single signature — **Uğur**
- [x] Refresh quote right before confirmation — **Uğur**
- [x] Change display — **Uğur**
- [x] QR scanning, address paste, Solana Pay URL parsing (camera scanning added with `expo-camera`; APK must be rebuilt since it is a native package) — **Nazan**
- [x] Reduce `maxAccounts` when a transaction does not fit — **Uğur**
- [ ] Split payment, 2 or 3 tokens (code and tests ready, passed unsigned mainnet check; small real payment on device remaining. Will be cut if not working by the evening of 13 Dec) — **Uğur**

## Evaluation engine

- [x] **DO THIS FIRST (Uğur's payment work depends on it):** add the selected token's real `decimals` and `priceUsd` to `app/src/state/pay-flow-context.tsx` — **Nazan**
- [x] Payment cost: Jupiter quote × CoinGecko reference price — **Nazan**
- [x] Reference confidence + risk label (green/yellow/red), locked tokens (risk label and reasons are shown on the payment screen, locked tokens are excluded from the quote list; confidence score is not shown separately because its source, CoinGecko listing status, is already visible in the reasons and risk color) — **Nazan**
- [x] Recommendation: "cheapest way" + visible rationale (in tailpay the cheapest live Jupiter quote is recommended, reasons for the selected token are on screen) — **Nazan**
- [x] Simulate-only mode — **Uğur**
- [x] Split recommendation, up to 3 tokens (cheapest pair when no single token suffices, triple when no pair suffices) — **Uğur**
- [x] Two-transaction fallback if needed — **Uğur**

## UI and Request money

- [x] Screen flow wireframe and design system (tailpay UI lives under `app/src/tailpay`; connected wallet (#30), payment flow (#31), and Request money (#32) are wired up, app opens into tailpay; old skeleton screens were removed) — **Nazan**
- [x] Token cards (cards run on live balances, CoinGecko logos, and per-mint colors (#30); card stack on the payment screen comes from real Jupiter quotes) — **Nazan**
- [ ] Pay screen and confirm screen (tailpay's Confirm and Sending screens are wired to `executeConfirmPayment`; on-device test remaining) — **Uğur + Nazan**
- [x] Request money: amount → CoinGecko rate → Solana Pay QR (live rate in tailpay, no fallback rate; fresh `reference` in QR) — **Nazan**
- [ ] "Paid" screen via `findReference` (`src/solanaPay/findReference.ts` and tailpay's code screen are ready with tests; real-payment test remaining) — **Nazan**
- [ ] Pay with SKR (toggled in Settings; code and tests ready, real payment remaining) — **Uğur**. Genesis Token will not be built: tailpay has no fee, so there is no real perk to grant, and Token-2022 is out of scope.
- [x] Polish: icon, empty/loading/error states, CoinGecko attribution (Home loading/error state added (#30); every screen showing CoinGecko data has a tappable attribution; app icon, splash screen, and wordmark added, source files in `assets/brand/`) — **Nazan**

## README, video, and submission

- [x] Required README sections: setup, `.env.example`, "How CoinGecko API is used", "How Solana Mobile is used", test environment (checked against the code on 11 Dec 2026, #36; screenshots and demo links are separate items) — **Nazan**
- [ ] 2–4 screenshots or GIFs for the README — **Nazan**
- [ ] Clean install test from the README, APK link — **Uğur + Nazan**
- [ ] Phantom comparison screen recording — **Uğur**
- [ ] Demo script — **Uğur + Nazan**
- [ ] Mainnet demo payments + Solscan links — **Uğur**
- [ ] ≤3 min demo video, public link — **Uğur + Nazan**
- [ ] Submit on Superteam Earn — **Uğur + Nazan**

## Cut order

If time runs short, cut from the top first:

1. NFC sticker
2. dApp Store publishing config
3. Split payment
4. Extra fiat currencies (EUR/TRY)
5. Genesis Token and SKR (keep if possible)
