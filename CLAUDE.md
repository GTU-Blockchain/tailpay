# CLAUDE.md: tailpay

Every Claude Code session working in this repo reads this file. Keep it short and update it when decisions change.

## Project

Native Android app for Solana Mobile (Seeker). The user scans a Solana Pay QR; the app ranks wallet tokens using CoinGecko data (cost + risk), and performs a **swap + exact-amount USDC transfer to the recipient in one atomic transaction with one MWA signature** using the chosen token.

CoinGecko × Superteam Long Tail hackathon, Seeker Mobile track. Deadline: **15 December 2026 23:59 UTC**.

Details: `docs/TECHNICAL.md` (architecture, payment flow, instruction order), `docs/ROADMAP.md`. Read the relevant section before starting a task.

## Repo structure

```
app/      Android app (npx solana-mobile@latest create template)
proxy/    Node + TypeScript proxy (CoinGecko, Jupiter, RPC; keys live only here)
docs/     TECHNICAL.md, ROADMAP.md, TODO.md, proxy API contract
.github/  CI
```

**App template and language:** app: expo-kit-minimal, TypeScript, Expo + React Native, Solana Kit, MWA

## Never do

- **Never write any key, secret, private key, or seed phrase** into code, commits, logs, test fixtures, or issues. Real values live only in `proxy/.env` (gitignored) and the hosting platform's secret variables.
- Do not put API keys inside `app/`. `EXPO_PUBLIC_*` (or BuildConfig) values are embedded into the APK; only the proxy URL and flags belong there.
- Do not read `.env` files and print their contents to output.
- Do not send real transactions to mainnet unless the user explicitly asks. Default is `SIMULATE_ONLY=true`, default amount ~$0.10.
- Do not push directly to `main`. Every piece of work goes on its own branch, via PR.
- Do not write code to skip or disable tests.

## Invariant rules (product)

- Payment is a single transaction (exceptions: two-transaction fallback and 2-token split payment, both with explicit warning and confirmation): instruction order is `docs/TECHNICAL.md` → "Instruction order" table. Do not change the order.
- Jupiter: Swap V2 `/build`, ExactIn. `/order` is not used (custom instructions cannot be appended).
- If the transaction exceeds 1232 bytes, reduce `maxAccounts` 64 → 40 → 30 → 20.
- Locked tokens (SOL, wSOL) are not recommended. SKR is also locked; it can be spent only if the user turns on "Pay with SKR" in Settings (`setSkrSpendable`).
- Recommendation rationale is always on screen; the user decides.
- CoinGecko attribution on every screen that displays CoinGecko data.
- Before signing, the recipient and amount are compared against the QR values and shown on screen.
- Out of scope: Token-2022 / xStocks, ExactOut, NFC.

## Proxy

- The app talks only to the proxy (except the wallet, via MWA).
- The proxy forwards only allowlisted endpoints, never signs transactions, and has no access to funds.
- The app ↔ proxy data contract is written in `docs/proxy-api.md` and matches the types in `proxy/src/contract.ts`. If you change one, update both together.
- Cache: prices for seconds, pools/fiat for a few minutes, Jupiter quotes and balances uncached.

## Commands

- Root: `npm run install:all` · `npm run doctor` · `npm run dev:proxy` · `npm run dev:app` · `npm run typecheck` · `npm run lint` · `npm test`
- Proxy: `cd proxy && npm install && npm run dev` · typecheck: `npm run typecheck` · lint: `npm run lint` · test: `npm test` · build: `npm run build` · start: `npm start`
- App: `cd app && npm install && npm run dev` · typecheck: `npx tsc --noEmit` · lint: `npm run lint:check` · test: `npm test` · android build: `npm run android:build` (device/emulator: `npm run android`)
- CI: `.github/workflows/ci.yml` · Release APK: `.github/workflows/release.yml`

## How we work

- Branch names: `feat/...`, `fix/...`, `docs/...`. Small PRs.
- Commit messages and PRs: short, in English.
- If you decide on an `[Open]` topic, update `docs/TECHNICAL.md`.
- Plans live in `docs/ROADMAP.md`; when an item ships, move it to "Shipped". `docs/TODO.md` is the archived hackathon task log; don't add new tasks there.
- When uncertain, do not guess — ask.
