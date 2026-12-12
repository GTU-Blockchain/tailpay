# Team Onboarding Guide

Quick setup reference so teammates can work on `app/` and `proxy/` in parallel without sharing secrets. For the task split, see [Who Does What](#who-does-what).

## Who Does What

Two people, split by module so we rarely touch the same files. Task details live in [`docs/TODO.md`](./TODO.md). Deadline: **15 December 2026, 23:59 UTC**.

- **Nazan** decides _which token to pay with_: wallet data, token ranking, Request money, and the look of the app.
- **Uğur (`@ugurkrca`)** makes _the payment happen_: quote, atomic transaction, MWA signature, and sending.

The repo skeleton, the deployed proxy, and CI are already in place, so neither of us starts from zero.

|         | Nazan                                                                               | Uğur                                                                        |
| ------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Modules | `app/src/engine/`, `app/src/solanaPay/`, `app/src/components/`                      | `app/src/payment/`, `app/src/wallet/`, `app/src/api/`, `proxy/`, `.github/` |
| Screens | `app/app/index.tsx`, `pay/index.tsx`, `pay/tokens.tsx`, `request/*`, `settings.tsx` | `pay/confirm.tsx`, `pay/paid.tsx`                                           |

### Nazan's tasks (in order)

Start here: follow [`docs/DEVELOPMENT.md`](./DEVELOPMENT.md) to set up the emulator, then read "Değerlendirme motoru" in [`docs/TECHNICAL.md`](./TECHNICAL.md). The ranking code is in `app/src/engine/rankTokens.ts`, where the unfinished parts are marked `STUB`.

1. [ ] Read real wallet balances through the proxy `/rpc` and replace `MOCK_WALLET_HOLDINGS` / `MOCK_MARKET_SNAPSHOTS` with live data on the token screen
2. [ ] Ranking: real payment cost (Jupiter quote × CoinGecko price), risk labels, locked tokens, "cheapest way" recommendation with visible reasons
3. [ ] Request money: amount → CoinGecko rate → Solana Pay QR, then `findReference` → "Paid" screen
4. [ ] Camera QR scanning on the Pay screen (parser and paste already work)
5. [ ] Design system, token cards, empty/loading/error states, icon, CoinGecko attribution
6. [ ] Measure how many CoinGecko calls one payment screen uses
7. [ ] README required sections and screenshots
8. [ ] If time allows: Genesis Token and SKR, split recommendation (max 3 tokens)

### Uğur's tasks (in order)

1. [ ] `buildAtomicPayTx`: compile the real v0 transaction in the fixed instruction order (swap + recipient account + exact USDC transfer + `reference`)
2. [ ] `quoteForToken`: raise the buffer and re-quote when the threshold is below the payment amount
3. [ ] MWA signing on the confirm screen, with a fresh quote right before signing
4. [ ] `sendAndConfirm`: live send and confirmation, Solscan link, and change ("üstü") on the paid screen; keep simulate-only as the default
5. [ ] Check the `maxAccounts` 64 → 40 → 30 → 20 fallback with real transactions
6. [ ] Fund the test wallet, then run the first real $0.10 payment, the long-tail token test, and the `/build` vs `/order` comparison
7. [ ] Clean-emulator install test of the signed release APK (the repo admin builds it, see [`docs/RELEASE.md`](./RELEASE.md))
8. [ ] Phantom comparison recording, mainnet demo payments and Solscan links
9. [ ] If time allows: split payment execution, two-transaction fallback

### Together

- [ ] Install test from the README: each person follows it from scratch
- [ ] Demo script, demo video (max 3 minutes), and the Superteam Earn submission

### Where our work meets

- **Token screen → confirm screen:** tailpay's app state (`app/src/tailpay/state`) carries the chosen coin with its real `decimals` and `priceUsd` to the payment flow.
- **Ranking → quotes:** the engine calls `quoteForToken()` from the payment module for at most 5 preselected tokens. Its signature already exists, so Nazan can build against mocks now.
- **Shared files** (`app/src/api/contract.ts`, `proxy/src/contract.ts`, `docs/proxy-api.md`): tell the other person before changing them.
- Need a change in the other person's module? Ask them, or open a small PR and request their review.

## 1. Working on the Mobile App (`app/`)

You do **not** need any CoinGecko, Jupiter, or Solana RPC API keys to work on the mobile app.

1. Copy the example environment file:
   ```bash
   cp app/.env.example app/.env
   ```
2. Point `EXPO_PUBLIC_PROXY_URL` to the deployed Vercel proxy (replace `<project>` with the team's Vercel deployment URL):
   ```env
   EXPO_PUBLIC_PROXY_URL=https://proxy-murex-pi.vercel.app
   EXPO_PUBLIC_SOLANA_CLUSTER=mainnet-beta
   EXPO_PUBLIC_SIMULATE_ONLY=true
   EXPO_PUBLIC_USE_MOCKS=true
   ```
   - Keep `EXPO_PUBLIC_USE_MOCKS=true` while iterating on screens and flows offline (uses deterministic fixture data in `app/src/api/mockFixtures.ts`).
   - Set `EXPO_PUBLIC_USE_MOCKS=false` when testing live proxy calls against `EXPO_PUBLIC_PROXY_URL`.
   - Keep `EXPO_PUBLIC_SIMULATE_ONLY=true` unless explicitly running an approved live payment test — when `true`, `sendAndConfirm` only calls `simulateTransaction` via `/rpc` and never broadcasts a mainnet transaction.
3. Install and verify:
   ```bash
   cd app
   npm install
   npx tsc --noEmit
   npm run lint:check
   npm test
   ```
   > **Security reminder:** Every `EXPO_PUBLIC_*` variable is embedded into the compiled APK. Never put API keys or RPC secrets in `app/.env` or anywhere under `app/`.

### App Module Map

| Module                             | Path                  | Status                                                                            |
| ---------------------------------- | --------------------- | --------------------------------------------------------------------------------- |
| Proxy HTTP client & contract types | `app/src/api/`        | Real fetch client + mock fixture mode                                             |
| Wallet / MWA wrapper               | `app/src/wallet/`     | Thin wrapper over template `SeekerWalletProvider`                                 |
| Solana Pay parser & URL builder    | `app/src/solanaPay/`  | Real spec implementation + unit tests                                             |
| Payment flow pipeline              | `app/src/payment/`    | Typed stubs + active `SIMULATE_ONLY` safety guard                                 |
| Token evaluation engine            | `app/src/engine/`     | Types, locked tokens, `preselectCandidates`, mock `rankTokens`                    |
| Shared UI components               | `app/src/components/` | `CoinGeckoAttribution`, `QrCodeView`                                              |
| Screens (Expo Router)              | `app/app/`            | Home, Pay (`index`/`tokens`/`confirm`/`paid`), Request (`index`/`paid`), Settings |

## 2. Working on the Proxy (`proxy/`)

If you are developing or testing proxy routes locally, supply your own API keys in `proxy/.env` (untracked / gitignored):

```bash
cp proxy/.env.example proxy/.env
# Fill in COINGECKO_API_KEY, JUPITER_API_KEY, SOLANA_RPC_URL locally
cd proxy
npm install
npm run dev
```

Never commit `proxy/.env` or print its contents. For production deployment instructions, see [`docs/DEPLOY.md`](./DEPLOY.md). For the exact HTTP contract, see [`docs/proxy-api.md`](./proxy-api.md).

## 3. Shared Rate Limits (Important!)

- **Jupiter free tier is limited to 1 request/second** and is **shared** across everyone hitting the deployed Vercel proxy.
- To avoid tripping the shared limit:
  - Use `EXPO_PUBLIC_USE_MOCKS=true` for UI/layout work.
  - Never fan out `/jup/build` across every token in a wallet. Always pre-filter wallet tokens with batch CoinGecko data (`preselectCandidates(tokens, max = 5)`) to drop locked tokens, dust balances, and illiquid pools before requesting Jupiter quotes.
- CoinGecko responses (`/cg/prices`, `/cg/pools`, `/cg/fiat`) are cached in the proxy; `/jup/build` and `/rpc` are never cached.

## 4. Key Docs & Workflow

- Contributing guide (branches, PR flow, `CLAUDE.md`, secrets, GitGuardian): [`CONTRIBUTING.md`](../CONTRIBUTING.md)
- Local setup, emulator, MWA wallet & troubleshooting: [`docs/DEVELOPMENT.md`](./DEVELOPMENT.md)
- Architecture, payment flow, and instruction order: [`docs/TECHNICAL.md`](./TECHNICAL.md)
- Proxy HTTP contract: [`docs/proxy-api.md`](./proxy-api.md)
- Vercel deployment: [`docs/DEPLOY.md`](./DEPLOY.md) · Release APK (admin only, teammates can skip): [`docs/RELEASE.md`](./RELEASE.md)
- Tasks & cut order: [`docs/TODO.md`](./TODO.md)
- Root checks: `npm run doctor`, `npm run typecheck`, `npm run lint`, `npm test`
- Branch naming: `feat/...`, `fix/...`, `docs/...`, `chore/...` — always PR into `main`, never push directly to `main`.
