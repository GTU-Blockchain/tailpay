# tailpay

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/wordmark-dark.svg">
  <img src="assets/brand/wordmark.svg" alt="tailpay" width="420">
</picture>

Pay any Solana Pay request with **any token in your wallet**. The recipient always receives the **exact USDC amount**.

tailpay is a native Android app for Solana Mobile (Seeker). You scan a payment QR code. The app looks at the tokens in your wallet, uses **CoinGecko data** to show what paying with each one would cost and how risky it is, and then does the swap and the payment in **one transaction with one signature**.

> Built for the CoinGecko × Superteam **Long Tail** hackathon, _Seeker Mobile Apps with CoinGecko Data_ track.

## Problem

To pay with Solana Pay, you need enough of the exact token the recipient asks for, usually USDC. If your wallet holds memecoins and other long-tail tokens instead, you have to open another app, swap, and come back. Nobody tells you which token is the cheapest or safest to spend.

## Solution

- **Pay:** Scan a QR code (or paste a link). The app ranks your tokens and recommends one. You confirm once, and the recipient gets the exact USDC amount.
- **Recommendation with reasons:** For each token you see the real cost of this payment (from a live Jupiter quote, priced with CoinGecko) and a green / yellow / red risk label. The reasons are always on screen; you make the decision.
- **All or nothing:** The swap and the USDC transfer are in the same transaction. If the swap does not produce enough USDC, the whole transaction fails and nothing is paid. If a swap cannot fit into one transaction even with the simplest route, the app offers a two-transaction fallback. It is not atomic, so the app explains the risk and asks for an extra confirmation first.
- **USDC you already hold:** If the wallet has enough USDC, paying with it directly is always on offer, with no swap. If it has some but not enough, and no single coin can pay, the USDC pays what it can and one coin is swapped for the rest, in the same single transaction: all or nothing.
- **Two or three coins together:** If no single coin can make the payment, the app finds the cheapest two that can, for example 27% POPCAT + 73% BONK, or three when no two are enough, and shows why. This takes one transaction per coin, and the wallet asks once per transaction: the swaps go first, each after the one before it is confirmed, and the payment goes last. The payment is built again once the swapped USDC is in the wallet, so the wallet is never asked to sign a transaction that would fail. The app says what happens if a later step fails or is not approved: the recipient is not paid, and you keep the USDC and the coins not swapped yet.
- **Safety:** SOL (needed for fees) is locked and never recommended. SKR, the Seeker's own token, is locked too until you turn on **Settings → Pay with SKR**, so it is never spent by accident. Before you sign, the recipient and amount from the QR code are shown for you to check.
- **Activity:** Each payment is listed with a Solscan link. The list is stored only on the phone, per wallet address.
- **Request money:** Enter an amount in USD, EUR or TRY. The app converts it to USDC with the CoinGecko rate and shows a Solana Pay QR code. The app watches for the payment by its `reference` and shows it when it arrives.

## Screenshots

|                                              Home                                              |                                                     Choose a coin                                                      |                                              Paid                                               |                                               Request                                                |
| :--------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------: |
| <img src="docs/store/01-home.png" width="180" alt="Home: wallet tokens with CoinGecko prices"> | <img src="docs/store/02-choose-recommended.png" width="180" alt="Choose: recommended coin with cost and risk reasons"> | <img src="docs/store/04-paid.png" width="180" alt="Paid: exact USDC received, change returned"> | <img src="docs/store/05-request-qr.png" width="180" alt="Request: Solana Pay QR from a fiat amount"> |

## Demo

- **Website:** [tailpay.dev](https://tailpay.dev) · [Privacy](https://tailpay.dev/privacy) · [Terms](https://tailpay.dev/terms)
- **APK:** [tailpay-v1.0.2.apk](https://github.com/GTU-Blockchain/tailpay/releases/download/v1.0.2/tailpay-v1.0.2.apk) ([release notes](https://github.com/GTU-Blockchain/tailpay/releases/tag/v1.0.2)); signed release build for arm64 phones and emulators, package `com.gtublockchain.tailpay`
- **Solana dApp Store:** live since 14 Dec 2026 (v1.0.2). On a Seeker, search for "tailpay" in the dApp Store.
- **Demo video (1:25):** [youtu.be/1-jZ71aBTdQ](https://youtu.be/1-jZ71aBTdQ). It includes the real 0.25 USDC mainnet payment below.
- **Real mainnet payment:** [0.25 USDC paid with BONK on Solscan](https://solscan.io/tx/61zPRtgqSgVLvny6zFaU8xpDyqgcHjG1kjLuC2pVbs1FCM1azXi4dXbLxEmvFou1VVSEzxQxBjAmYy8iySUTzXhS): one v0 transaction with the Jupiter swap (BONK → USDC) and the exact `transferChecked` of 0.25 USDC to the recipient, approved with one Phantom signature. The 0.005 USDC change came back to the payer.
- **More real mainnet payments (14 Dec 2026, release APK + Phantom):** [0.30 USDC paid directly from USDC](https://solscan.io/tx/4DEKcYNy3PyCSbw4g1V4VFf8caGzxLNAAA33pjZGFa7tNs8YdtnwgByuRDYV3knuB1bba8RNAosDdDkHV9p6ahRY) and [1.00 USDC paid with 0.70 USDC + 1.49 JUP](https://solscan.io/tx/3vyaqRtyShcJ9ZRG6ZA3gPaqYfMRDyCeb3VHSYixUanQXFU9uUG1jwDQnkLQpGEqFvUkskohuoCQk1qWX6beFeyb) (USDC top-up: the swap and the full payment in one transaction, one signature).
- **Real split payment (14 Dec 2026, v1.0.1 build + Phantom):** 0.44 USDC paid with JUP + BONK in two transactions, one approval each: [JUP → USDC swap](https://solscan.io/tx/24syUyxDeBB4RpEjFzSfosV9CphAJVNn7sS6Qqj7vjdvEGuJEFhBJZpSBB4hixWudCLF4KfXKeezc6ai8nPcK9LZ), then [BONK swap + exact 0.44 USDC payment](https://solscan.io/tx/2GFGAJ9GNFt8B6nAWBRMC4GboZghS1RyFb8QHwTojttBRiDFCfHo4JiSGB6wpPMBv8EmkpMHZTRi9P7XQoSxh3o4).
- **Real SKR payment (14 Dec 2026, v1.0.2 release APK + Phantom):** [0.30 USDC paid with 36.91 SKR](https://solscan.io/tx/D9LKVy4wtQcgGSiNSPcJ1rS78S6FQ38gi9XSjJFhXRKajjD69jSZfyBAU5DiGzfWgSnwSVUBAEfYjTJVbozuAfx), with **Pay with SKR** turned on: the SKR → USDC swap and the exact 0.30 USDC payment in one transaction, one signature.
- **Real Request Money round trip (14 Dec 2026, v1.0.2 on two emulators):** one phone asked for 5.00 TRY, shown as a 0.10 USDC QR; the other paid it with tailpay ([Solscan](https://solscan.io/tx/3QgvWZLW4isivfhzXxKYFoFntW7bhZZwK55iWb4jR2HcquNQVofmgCGkSLxcV8EhnJJwAgx7ALkaW7ezCDgPiEej)). The requesting phone found the payment by its Solana Pay `reference` and showed "You got 0.10 USDC" by itself.

> **Practice mode is on when the app starts.** Your wallet still opens and signs, and the payment is simulated on mainnet with real quotes, but nothing is sent. To make a real payment, turn off **Settings → Practice mode**. A real payment is capped at 1 USDC. Practice mode turns back on each time the app is opened, so nothing is ever spent by accident.

## How CoinGecko API is used

CoinGecko data drives the recommendation. The app calls CoinGecko only through our proxy, so the API key never ships in the APK.

| What we need                      | CoinGecko endpoint                                                        | Used for                                                          | Proxy cache |
| --------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------- |
| Fresh token prices                | `GET /onchain/simple/networks/solana/token_price/{addresses}`             | Cost of the payment in each token, wallet value on Home           | 10 s        |
| Pools, liquidity, volume, listing | `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Token name/symbol/logo, risk label, filtering out illiquid tokens | 3 min       |
| Fiat rates                        | `GET /simple/price?ids=usd-coin&vs_currencies=usd,eur,try`                | Request Money: USD / EUR / TRY → USDC                             | 5 min       |

- **Onchain endpoints on purpose:** Long-tail tokens are often missing from the classic `/simple/token_price` index, but they have onchain pools. The onchain endpoints cover them.
- **Batching:** Wallet tokens are sent in groups of up to 30 addresses per call, so one wallet scan costs a few calls, not one per token. SOL's value on Home comes from one extra price call for wrapped SOL.
- **Call budget (measured, see `docs/TECHNICAL.md`):** For a wallet with up to 30 tokens, Home costs 3 CoinGecko calls (pools, prices, SOL price) and the quotes for a payment cost 2 more. Signing and sending cost none. A full payment round, including the return to Home, is at most 8 calls; the proxy cache cuts this to about 5–6. Request Money costs 1 fiat call per 5 minutes.
- **Payment cost:** `net cost = tokens sold (from the Jupiter quote) × CoinGecko price − USDC change returned`. The app sells 2% more than needed so the payment is always covered, and raises this in 1% steps (up to 5 times) if the quote still falls short; the extra comes back as USDC, so it is subtracted.
- **Risk label:** Set by CoinGecko pool data (liquidity, 24h price change, and whether the token is listed on CoinGecko) and by the payment cost: more than 3% over the payment amount is yellow, more than 10% is red. 24h volume is shown as a reason but does not change the label.
- **Attribution:** Every screen that shows CoinGecko data credits CoinGecko with a link ("Data provided by CoinGecko", or "Price data by CoinGecko" on Request Money), using the wording from CoinGecko's attribution guide and linking to the CoinGecko API page.

## How Solana Mobile is used

- Native Android app, started from the `npx solana-mobile@latest create` template (Expo + React Native, Solana Kit).
- **Mobile Wallet Adapter (MWA):** The wallet connects and signs through MWA. It was tested with Phantom and Fake Wallet; Seed Vault on Seeker uses the same protocol but has not been tested on a device yet. Signing runs in one MWA session (`authorize`, then `signTransactions`).
- **One signature for swap + payment:** The app builds a single v0 transaction: Jupiter's compute budget, setup and swap instructions, then creating the recipient's USDC account if needed, then an exact `transferChecked` of USDC with the Solana Pay `reference`, then Jupiter's cleanup. You approve it once in your wallet.
- **Solana Pay:** Payment requests are parsed from `solana:` links (recipient, amount, SPL token, reference, label, message). Request Money creates the same kind of link as a QR code.
- **Fits in one transaction:** If the transaction is larger than 1232 bytes, the app asks Jupiter for a simpler route (`maxAccounts` 64 → 40 → 30 → 20).

### Seeker-specific

- **SKR:** The Seeker's own token is detected in the wallet and priced with CoinGecko like any other coin, but it is locked by default so it is never spent by accident. Turning on **Settings → Pay with SKR** makes it a normal payment option: it is ranked by real cost and risk, and swapped to exact USDC in the same single transaction ([real SKR payment on mainnet](#demo)).
- **dApp Store ready:** The signed release APK is live on the Solana dApp Store. The app identifies itself to wallets as `tailpay.dev`, verified with Android `assetlinks.json` against the release signing key, and asks only for the camera, internet and network-state permissions.
- **Seed Vault:** Seeker's wallet speaks MWA, which the app uses for every signature. It has not been tested on a Seeker device yet.

## Architecture

```
Android app ──MWA──> Wallet (Phantom / Seed Vault / other MWA wallets)
     │
     └──> Proxy (API keys live here) ──> CoinGecko API
                                     ├─> Jupiter Swap V2 /build
                                     └─> Solana RPC (allowlisted methods)
```

- **App (`app/`):** Expo + React Native, TypeScript, Solana Kit, MWA. It knows only the proxy URL.
- **Proxy (`proxy/`):** Node + TypeScript (Hono), deployed on Vercel. It holds the API keys, forwards only allowlisted requests, caches CoinGecko responses and rate-limits. It never signs transactions and has no access to funds.

More detail: [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Setup

Requirements: Node.js 24 (see `.nvmrc`), Android Studio with an emulator or an Android phone, and an MWA wallet (Phantom, or Fake Wallet for the emulator).

```bash
npm run install:all     # install proxy and app dependencies
npm run doctor          # check the local toolchain
cp app/.env.example app/.env
```

In `app/.env`:

- `EXPO_PUBLIC_PROXY_URL` points to the deployed proxy (`https://tailpay.dev`) by default, so **no API keys are needed** to run the app.
- Set `EXPO_PUBLIC_USE_MOCKS=false` to use your real wallet and live data (`true` uses built-in sample data).
- `EXPO_PUBLIC_SIMULATE_ONLY=true` (default) signs and simulates but never sends. Set it to `false` for real payments. In the app, **Settings → Practice mode** is the same switch.
- `EXPO_PUBLIC_MAX_LIVE_USDC=1.00` is the per-payment limit in live mode.

Run on a connected device or emulator:

```bash
cd app && npm run android
```

Optional, to run your own proxy with your own keys:

```bash
cp proxy/.env.example proxy/.env   # fill in your own keys
npm run dev:proxy
```

Both `.env.example` files contain example values only; the repository holds no keys or secrets. Emulator setup, wallets and troubleshooting: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Test environment

- **Real device:** Samsung Galaxy A55 with Phantom. A real 0.10 USDC mainnet payment (BONK → USDC) was made from a scanned QR code, in one transaction with one Phantom signature.
- **Emulator:** Android emulator with Fake Wallet and Phantom. Before release, single-coin (JUP), direct USDC and USDC + coin payments were run end to end in Practice mode with Phantom, against live Jupiter quotes. After release, the signed release APK made real mainnet payments with direct USDC and with USDC + JUP (links under [Demo](#demo)).
- **Long-tail tokens:** 11 tokens were measured on mainnet, from $4M down to $22k liquidity. All 10 tokens with a Jupiter route fit into one transaction (see [docs/TECHNICAL.md](docs/TECHNICAL.md)).
- **Automated tests:** `npm test` runs the proxy and app test suites (Vitest).

The default payment amount is about $0.10, and the app starts in simulate-only mode.

## Status

| Feature                                                  | Status                            |
| -------------------------------------------------------- | --------------------------------- |
| Scan or paste a Solana Pay QR                            | Done                              |
| Live wallet balances + CoinGecko prices and pools        | Done                              |
| Ranking by real Jupiter cost + risk label + reasons      | Done                              |
| One-transaction swap + exact USDC payment, one signature | Done (tested on mainnet)          |
| Request Money QR with CoinGecko fiat rates               | Done                              |
| "Paid" detection with `findReference`                    | Done (tested on mainnet)          |
| UI design                                                | Done                              |
| Split payment across 2 or 3 tokens                       | Done (tested on mainnet, 2 coins) |
| Pay from USDC, or USDC + one coin                        | Done (tested on mainnet)          |
| Pay with SKR (opt-in in Settings)                        | Done (tested on mainnet)          |
| Genesis Token perks                                      | Not planned                       |

## Security

tailpay never holds keys or funds. Your wallet signs every transaction. Before release we ran a security review and hardened both sides:

- **The app checks every transaction before you sign it.**
  - Jupiter's instructions must come from an allowlist of programs (Jupiter v6, Compute Budget, Associated Token Account, SPL Token, System). Token transfers, approvals or authority changes on accounts that are not yours are rejected, and so is Token-2022.
  - Priority fees and compute units are capped.
  - The recipient, the USDC accounts and the `reference` must be plain accounts in the transaction, not loaded from an address lookup table, so a lookup table cannot swap in a different recipient.
- **The app checks what the wallet signed.** The signed message must match what the app built. The only change allowed is the one Phantom makes: it appends read-only Lighthouse guard instructions on accounts that are already in the payment.
- **The app guards against bad prices.**
  - If a quote returns far more USDC than needed, which means the price data was stale, the app re-sizes the swap using Jupiter's rate.
  - Quotes with a price impact above 5% are rejected.
  - If the price moves more than 5% between your review and the send, the payment stops and asks you to review again.
- **The app protects your data and screen.**
  - Android backup of app data is disabled.
  - Solana Pay labels are cleaned of control characters and right-to-left override characters, and the recipient's short address is always shown next to the label.
- **The proxy only lets the app's own calls through.**
  - It forwards only the RPC methods the app uses, checks their parameters, accepts only USDC-output Jupiter builds with capped slippage, limits body size and request rate, and sends strict security headers (CSP) on the website.
  - It never signs anything.

## Known limitations

- **Request Money needs a Solana Pay wallet flow:** the request is found by its `reference`. Paying the QR from Phantom's Send screen drops the reference, so the money arrives but the requesting screen keeps waiting. Paying with tailpay (or any wallet that keeps the reference) works.
- **Seed Vault** on Seeker uses the same MWA protocol but has not been tested on a device yet. Tested wallets: Phantom and Fake Wallet.
- **Phantom notices:** Phantom shows "This domain is new" on the confirm screen because the app's domain was registered recently. This notice is Phantom's domain reputation check and fades as the domain ages.
- **Split payment and two-step payment ask several times:** each transaction gets its own wallet approval (since v1.0.1), because a wallet simulates each transaction on its own and the payment can only succeed after the swaps before it have landed. In Practice mode nothing is sent, so the final payment of a split (or the second step of a two-step payment) is checked but not signed when it needs the swapped USDC. A 2-coin split was paid on mainnet on 14 Dec 2026 (links under [Demo](#demo)).
- **Out of scope:** Token-2022 tokens (including xStocks), ExactOut swaps, NFC.

> Note: In many countries, spending a token can count as a taxable disposal.

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute, branch/PR flow, secret rules
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): local setup, emulator, MWA wallets, troubleshooting
- [docs/TEAM.md](docs/TEAM.md): team workflow, module map, rate limits
- [docs/DEPLOY.md](docs/DEPLOY.md): proxy (Vercel) and release APK
- [docs/proxy-api.md](docs/proxy-api.md): app ↔ proxy API contract
- [docs/TECHNICAL.md](docs/TECHNICAL.md): architecture and payment flow
- [docs/ROADMAP.md](docs/ROADMAP.md): roadmap
- [docs/TODO.md](docs/TODO.md): hackathon task log

---

License: MIT ([LICENSE](LICENSE)) · Market data by [CoinGecko](https://www.coingecko.com)
