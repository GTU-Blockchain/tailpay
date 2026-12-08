# Team Onboarding Guide

Quick setup reference so teammates can work on `app/` and `proxy/` in parallel without sharing secrets.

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

### App Module Map (Parallel Ownership)

| Module | Path | Status |
|---|---|---|
| Proxy HTTP client & contract types | `app/src/api/` | Real fetch client + mock fixture mode |
| Wallet / MWA wrapper | `app/src/wallet/` | Thin wrapper over template `SeekerWalletProvider` |
| Solana Pay parser & URL builder | `app/src/solanaPay/` | Real spec implementation + unit tests |
| Payment flow pipeline | `app/src/payment/` | Typed stubs + active `SIMULATE_ONLY` safety guard |
| Token evaluation engine | `app/src/engine/` | Types, locked tokens, `preselectCandidates`, mock `rankTokens` |
| Shared UI components | `app/src/components/` | `CoinGeckoAttribution`, `QrCodeView` |
| Screens (Expo Router) | `app/app/` | Home, Pay (`index`/`tokens`/`confirm`/`paid`), Request (`index`/`paid`), Settings |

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
