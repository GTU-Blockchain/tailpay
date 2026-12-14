# Technical Documentation

A short summary of how tailpay works. Items marked `[Open]` have not been decided or tested yet.

The app is named **tailpay** (decided 11 December 2026; originally Tap & Swap Pay). The name is tailpay everywhere the user sees it: app name, MWA identity shown in the wallet, Request Money QR label, and docs. The Android package ID is set to `com.gtublockchain.tailpay`, the URL scheme to `tailpay`, and the release keystore/alias names to `tailpay-release.keystore` / `tailpay` (the GitHub repo name remains `tap-swap-pay`). After the first Solana dApp Store publication, the package ID and release keystore must never be changed; changing them breaks updates for installed versions.

## Architecture

```
Android app ──MWA──> Wallet (Phantom / Fake Wallet / Seed Vault)
     │
     └──> Proxy (API keys live here) ──> CoinGecko API
                                     ├─> Jupiter Swap V2 /build
                                     └─> Solana RPC
```

| Component                | Responsibility                                          | Technology                                                                                   |
| ------------------------ | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Android app              | Screens, evaluation engine, transaction building        | `npx solana-mobile@latest create` template; React Native or Kotlin `[Open]`                  |
| Wallet                   | Signing transactions                                    | MWA                                                                                          |
| Proxy                    | Key storage, request forwarding, caching, rate limiting | Node + TypeScript (Hono), local Node, Vercel in production (Fluid Compute, `docs/DEPLOY.md`) |
| CoinGecko                | Price, pool data, liquidity, volume, trend, fiat rate   | REST API, network ID `solana`                                                                |
| Jupiter Swap V2 `/build` | Raw swap instructions                                   | ExactIn                                                                                      |
| Solana RPC               | Balances, transaction submission, `findReference`       | Helius or QuickNode                                                                          |

The app holds no API keys and never sees private keys. Signing happens only in the wallet.

## Screens

- **Pay:** Scan QR / paste address → rank tokens → recommendation → single approval → "Paid" + change.
- **Request money:** Amount (USD/EUR/TRY) → USDC via CoinGecko rate → Solana Pay QR with `reference` → "Paid" via `findReference`.

The UI is the tailpay design under `app/src/tailpay`. The app opens into tailpay and this is the only screen flow; the initial skeleton screens were removed. The screens call the app's own wallet, engine, and payment code; tailpay's sample data is shown only when `EXPO_PUBLIC_USE_MOCKS=true`. "Practice mode" in tailpay is the app's `SIMULATE_ONLY` setting itself.

In tailpay, a payment proceeds as follows: a QR code is scanned or a link is pasted (using the app's Solana Pay parser; USDC requests only) → the wallet is read fresh, up to 5 tokens are priced via Jupiter, and the engine ranks them → the choose screen recommends the cheapest live quote and shows the reasons for the selected token → the confirm screen shows the recipient (tap for full address) and amount matching the QR values; an amount-less QR shows a default-amount note, and in live mode if `EXPO_PUBLIC_MAX_LIVE_USDC` is exceeded the payment cannot proceed → the sending screen runs `executeConfirmPayment` (quote refresh, wallet, confirmation phases). In Practice mode the wallet still signs, and the transaction is only simulated. The two-transaction fallback opens only on `TwoTxFallbackRequiredError`, with a non-atomic warning and a second confirmation. Direct USDC payment is not yet available in live mode; the USDC card is not shown.

In Request money, the rate comes from CoinGecko through the proxy; if no rate is available, no fallback value is used and the "Rate unavailable" screen opens. The QR requests the USDC amount shown on the amount screen (2 decimals) to the connected wallet and carries a fresh `reference` for each code. While the code screen is open, `src/solanaPay/findReference.ts` polls `getSignaturesForAddress(reference)` every ~3 s; any found transaction is verified via `getTransaction` (transaction succeeded, USDC mint matches, recipient's USDC balance increased by at least the requested amount). Underpayment is shown on screen and polling continues. An incoming payment is added to the activity list with its signature.

The activity list is stored on the phone, keyed by wallet address (AsyncStorage, `tailpay.activity.<address>`, last 50 entries). Practice payments are not saved. Each entry keeps the transaction signature and the receipt links to Solscan.

## Payment flow

A payment is a single atomic transaction: the swap and the exact-amount USDC transfer to the recipient go in the same transaction with one signature. If the swap does not produce enough USDC, the entire transaction reverts.

1. **Parse request:** Read recipient, amount, token, and `reference` from the QR's `solana:` URL.
2. **Input amount:** Compute the required token amount using the CoinGecko price and add a 2% buffer.
3. **Quote:** `GET /swap/v2/build` through the proxy (`taker`, `slippageBps`, `maxAccounts=64`).
4. **Threshold check:** If `otherAmountThreshold` is below the payment amount, raise the buffer by 1% and re-quote.
5. **Build transaction:** Combine instructions in the order below and compile a v0 transaction.
6. **Size check:** If it exceeds 1232 bytes, reduce `maxAccounts` 64 → 40 → 30 → 20.
7. **Sign:** Before signing, decode the compiled transaction and verify the recipient ATA, USDC mint, exact amount, `reference`, fee payer, and single signer; after an unsigned pre-simulation (`sigVerify: false`) passes, sign with a single MWA `signTransactions` call. If the user waits on the confirm screen or the size ladder takes long, refresh the quote. Verify the returned message bytes and Ed25519 signature.
8. **Send and verify:** First simulate the signed transaction with `sigVerify: true` (when `SIMULATE_ONLY=true`, stop here). In live mode, submit with `sendTransaction` and verify the returned signature; poll `getSignatureStatuses` every ~2 s while resending the identical signed bytes. Track blockhash expiry via `getBlockHeight` (with one final status check) and an overall 90 s timeout; if the status remains inconclusive, show `"status unknown"` with a Solscan link without opening a new transaction. On confirmation, compute actual leftover USDC (change) and token spent from `getTransaction` pre/post balances (shown as "estimated" if unavailable).

### Instruction order

| Order | Instruction                                        | Source  |
| ----- | -------------------------------------------------- | ------- |
| 1     | Compute unit limit                                 | Jupiter |
| 2     | Compute unit price                                 | Jupiter |
| 3     | Setup                                              | Jupiter |
| 4     | Swap                                               | Jupiter |
| 5     | Create recipient's USDC account (idempotent)       | App     |
| 6     | Exact-amount USDC `transferChecked` + `reference`  | App     |
| 7     | Cleanup                                            | Jupiter |
| 8     | `otherInstructions`, `tipInstruction` (if present) | Jupiter |

This flow was verified in early simulations with WIF, BONK, and POPCAT (681–1013 bytes, exact 3.00 USDC to the recipient), and then on mainnet with BONK → USDC. Actual mainnet usage is ~240k CU when the recipient ATA already exists and ~300k CU when creating a new ATA. Because the Jupiter Swap V2 `/build` response returns only the compute unit price (`SetComputeUnitPrice`), the app prepends a 400,000 CU limit at position 1 (if Jupiter returns a limit, it is kept without duplication); while 400,000 CU still has headroom, it is a limit to monitor on more complex routes.

### Fallbacks and limits

- **Two-transaction fallback:** Triggered only when the atomic transaction still fails to fit the 1232-byte / account limit at `maxAccounts=20` (`TransactionTooLargeError`) and the user accepts the non-atomic warning with a second explicit confirmation. Transaction A (swap → payer's USDC account) and Transaction B (recipient ATA + `transferChecked` + `reference`) are never signed together: every `signTransactions` call carries exactly one transaction, whose unsigned simulation (`sigVerify: false`) has already succeeded in full. A is quoted, fitted, verified and simulated, B is built and verified as a preflight check, then A is signed alone, verified, sent and confirmed. Only if A confirms does the app check the USDC balance via `getTokenAccountsByOwner`, build B again with a fresh blockhash (`getLatestBlockhash` via the proxy), verify it and simulate it unsigned; only if that simulation succeeds is B signed in its own prompt. It then checks B's blockhash expiry and sends B. If B cannot be prepared, is not approved, expires or does not land, the USDC stays with the payer and the recipient is not paid; a second B is never built or signed automatically. In Practice mode, signed A is simulated; B is built fresh and simulated unsigned, and signed (then simulated signed) only if that succeeds. If it fails only with the expected insufficient funds (A's USDC was not sent), B is not signed and the result says so.
- **Paying with USDC** (`app/src/payment/usdcFlow.ts`), both as a single atomic transaction:
  - **Direct:** If the wallet's USDC covers the payment, it is always offered as an option with no swap (compute limit, priority fee, recipient ATA, `transferChecked` + `reference`). The blockhash comes from the proxy's `getLatestBlockhash` call. The recommended option is still the cheapest coin if one can pay; if none can pay, USDC is recommended.
  - **USDC + one token:** If USDC is not enough and no single token can cover the payment alone, USDC pays what it can and one token covers the remainder (`planUsdcTopUp`). The swap and transfer are in the same transaction; if the swap's guaranteed output + USDC does not cover the amount, the transaction is not built (`usdcFromEarlierSwapBaseUnits`). Pre-sign simulation must succeed completely. Tried before split payment.
  - **Measurement (11 Dec 2026, unsigned):** On the test wallet, direct payment was 472 B and USDC + BONK was 779 B; both passed all checks up to the wallet prompt and mainnet simulation. No real payment has been made yet.
- **Split payment (2 or 3 tokens):** Recommended only when no single token can pay with a live quote (a single token covering the full amount is already cheapest for small amounts). 2-token pairs are tried first; if no pair suffices, 3-token triples are tried.
  - **Plan** (`app/src/engine/splitPlan.ts`): Among pairs (or triples if pairs are insufficient) of the top 5 eligible tokens by value, picks the lowest liquidity-estimated cost. Cheaper tokens pay up to their balance limit and the most expensive one covers the rest. No token is assigned a share above its balance value / 1.08 (the payment flow sells at most 7% extra). A real Jupiter quote is fetched for each share; if no route exists, the next pair is tried (up to 2 pairs).
  - **Payment** (`app/src/payment/splitFlow.ts`): One transaction per token except the last swaps that token into the payer's USDC account. The last transaction swaps the final token **and** pays the exact total to the recipient (atomic, using the instruction order above). Each transaction gets its own `signTransactions` prompt carrying exactly one transaction: a wallet simulates each transaction on its own, so the final one could not succeed in a batch before the earlier swaps land. The flow is: (1) preflight, nothing signed: every leg is built, verified and simulated unsigned; (2) the first swap is signed, sent and confirmed; (3) each later swap is built again from a fresh quote (drift-checked against the first quote), simulated, signed, sent and confirmed; (4) once all swaps are confirmed, the final transaction is built again, its unsigned simulation must succeed in full, the USDC balance + its guaranteed output must cover the total, and only then is it signed and sent. The hardest-to-swap token goes first: if it fails or its prompt is rejected, nothing has been spent.
  - **If interrupted:** If a later transaction cannot be prepared, is not approved, or fails, the recipient is not paid, tokens not yet swapped remain unspent, and the USDC from completed swaps stays with the payer. The confirm screen explains this before payment. The result screen does not offer "retry".
  - **Before signing:** Swap transactions must simulate cleanly. In the preflight only, the final paying transaction's simulation may fail with "insufficient funds" only on the transfer instruction (the USDC from earlier swaps does not exist yet); the same error on any other instruction stops the payment. That preflight transaction is never signed: the one that is signed is rebuilt after the swaps confirm and must simulate cleanly.
  - **Practice mode:** Each swap is signed alone and its signed copy simulated. The final transaction is rebuilt and signed only if its unsigned simulation succeeds (the wallet already holds enough USDC); otherwise it is checked but not signed, and the result says it needs the earlier swaps' USDC.
  - **Measurement (11 Dec 2026, `app/scripts/split-payment-check.ts`, unsigned):** On a 35%/65% split of 1 USDC, both transactions fit across all 4 pairs tested (Tx 1: 735–933 B, Tx 2: 1045–1175 B). A 1 USDC payment with the test wallet's BONK and POPCAT passed all checks up to the wallet prompt and mainnet simulations. **No real payment has been made yet.**
- **Why `/build`:** `/order` does not allow appending custom instructions (transaction structure verified in the December 2026 comparison below). `/build` uses Metis onchain routing only; for very thin-liquidity long-tail tokens (e.g., FIDA with ~$22k liquidity), no route may be found or price impact may stay high.
- **Out of scope:** xStocks (Token-2022), ExactOut, NFC.

## Evaluation engine

Two things are computed for each token:

- **Payment cost:** Quoted token amount × CoinGecko reference price, compared against the payment amount.
- **Holding risk:** Factual labels from liquidity, 24h volume, pool age, 24h/7d trend, and listing status.

Results are shown as green / yellow / red. Any token with no route or that does not fit in one transaction is red. The recommendation is "the cheapest way to make this payment".

### Data source

The token list runs on real data from the connected wallet (`app/src/engine/liveHoldings.ts`):

- **Balances:** `getBalance` (SOL) and `getTokenAccountsByOwner` (classic Token Program only; Token-2022 is out of scope) via proxy RPC. Accounts of the same mint are summed; zero balances and USDC are excluded from the list. The USDC balance is returned separately as `usdcBalance` for the Home screen total.
- **CoinGecko:** `/cg/pools` (symbol, name, logo, liquidity, pool age, listing) and `/cg/prices` (fresh price), in batches of 30. The payment amount is calculated only from the `/cg/prices` price; the price in pool data is not used because it can be minutes old.
- **SOL price:** The engine does not call CoinGecko for SOL (SOL is locked). To show SOL's dollar value on Home, the tailpay Home screen fetches wrapped SOL's price in a separate `/cg/prices` call when the wallet holds SOL; that is one extra call each time Home opens.
- **Token logos:** Images for USDC, BONK, JUP, POPCAT, SAMO, and SOL are bundled with the app (`app/assets/coins/`). Other tokens' logos come from the logo URL in `/cg/pools`; the phone loads that image directly from CoinGecko's public image host without going through the proxy. This is the only exception to "the app talks only to the proxy": the request carries no keys or secrets, only a public image URL. Tokens without a logo on CoinGecko are shown as a solid-color circle.
- Mock data is used only when `EXPO_PUBLIC_USE_MOCKS=true` and is marked `dataSource: 'mock'`; mock prices never enter a live payment.

### Payment cost calculation

`app/src/engine/jupiterCosts.ts`:

- **Candidates:** `preselectCandidates` filters out locked, dust, and low-liquidity tokens; **up to 5 tokens** that have a CoinGecko price and a balance covering at least 103% of the payment amount are selected (Jupiter free tier is 1 request/second).
- **Quotes:** Candidates are quoted sequentially, spaced 1.1 s apart, using the payment flow's own `quoteForToken` against Jupiter `/build` (at most 1 retry for ranking). These quotes are for comparison only; the confirm screen refreshes the quote before signing.
- **Net cost:** `tokens sold × CoinGecko price − change returned`. Because the payment flow sells 2% extra tokens, the surplus returns to the wallet as USDC; net cost therefore subtracts the change.
- **Ranking:** Tokens with live quotes first (sorted by net cost), then unquoted tokens (liquidity-based estimate, marked `costSource: 'estimate'` and "estimated" in reasons), then non-selectable tokens, and locked tokens last.
- **Recommendation:** Chosen only from tokens with a real Jupiter quote. If no quote can be obtained (mock mode, invalid request, or quote error), it falls back to an estimate and marks it as "estimated" on screen.
- **Color:** The worse of market risk and cost risk. Cost risk: yellow if net cost exceeds the payment amount by more than 3%, red if by more than 10%. Tokens with no route are red and not selectable.
- **Not yet done:** Single-transaction fit (1232 bytes) is not checked in the list; the confirm screen already handles it with the `maxAccounts` ladder.

Rules:

- Locked tokens (SOL, wSOL) are not recommended. SKR is locked by default; if the user turns on Settings → "Pay with SKR", it is ranked and spent like other tokens. The choice is stored on the phone (`app/src/tailpay/state/skrStore.ts`) and read before the first quote. SKR is a classic SPL token (Token Program, 6 decimals, no freeze authority); on 11 Dec 2026, a 0.50 USDC SKR payment with a real Jupiter quote measured 665 B in a single transaction (unsigned).
- Reasons are always visible; the user decides.
- CoinGecko is credited everywhere CoinGecko data is shown.
- Liquidity thresholds (CoinGecko total pool reserve): $1M and above is deep (green), $500k–$1M is moderate (yellow), below $500k is low (red). On Dec 2026 mainnet data, BONK was ~$1.3M and POPCAT was ~$4.1M, so the deep threshold was lowered from $5M to $1M.
- Color thresholds (3% / 10%), candidate count (5), and liquidity-based estimate rates are current defaults; to be tuned with mainnet test data `[Open]`.

## Data and caching

| Data                     | Source           | Cache                         |
| ------------------------ | ---------------- | ----------------------------- |
| Jupiter quote            | Jupiter `/build` | None (fresh before each sign) |
| Token prices (batch)     | CoinGecko        | Short (seconds)               |
| Pool data                | CoinGecko        | A few minutes                 |
| Fiat rate                | CoinGecko        | A few minutes                 |
| Balances, payment status | Solana RPC       | None                          |

Cache durations are recommendations `[Open]`. The project uses its own CoinGecko key; caching is needed to stay within per-minute call limits.

### CoinGecko call budget

Measured on 11 Dec 2026: `app/src/tailpay/services/coingeckoBudget.test.ts` runs the screens' real data functions (`loadLiveWallet`, `fetchLiveQuotes`, `fetchLiveRate`) against a fake proxy that counts calls; if code changes increase the count, the test fails in CI. `n` = number of non-USDC SPL tokens in the wallet (USDC is never sent to CoinGecko).

| Screen                   | App → proxy calls                                                                                     | When                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Home                     | `⌈n/30⌉` × `/cg/pools` + `⌈n/30⌉` × `/cg/prices` + 1 × `/cg/prices` (wrapped SOL) if wallet holds SOL | Every time Home gains focus                              |
| Quotes (Quoting)         | `⌈n/30⌉` × `/cg/pools` + `⌈n/30⌉` × `/cg/prices`                                                      | Once per payment; Jupiter quotes make no CoinGecko calls |
| Confirm, Sending, Result | 0                                                                                                     |                                                          |
| Request money (amount)   | 1 × `/cg/fiat`                                                                                        | On screen open and when switching currency               |

If the wallet holds no SPL tokens and no SOL, Home makes no CoinGecko calls. For a wallet with up to 30 tokens (like the test wallet), one payment round is: Home 3 + Quotes 2 + return to Home after payment 3 = **8 app-to-proxy calls**.

The proxy serves part of these from cache (key = sorted address list): pool data 3 min, price 10 s, fiat 5 min. Moving from Home to Quotes within 3 min serves `/cg/pools` from cache; prices usually exceed 10 s and are re-fetched. Thus one payment round uses at most 8, typically ~5–6 CoinGecko calls (Home 3, quote price 1, return price 1–2). On Vercel, cache is held per server instance with no cross-instance sharing, so the upper bound is 8. Request money uses at most 1 CoinGecko call per 5 min (all three currencies under one key).

The Analyst plan's per-minute and monthly limits have not been checked against this table; plan limits should be verified in the CoinGecko dashboard `[Open]`.

## Security

- API keys live only in the proxy's environment variables; no keys exist in the APK or repository.
- Only `.env.example` files are in the repo; `.env` is in `.gitignore`.
- The proxy allows only required endpoints, never signs transactions, and has no access to funds.
- Before signing, recipient and amount are checked against the QR values and shown on screen.
- Default amount is ~$0.10; there is a simulate-only mode (`EXPO_PUBLIC_SIMULATE_ONLY=true`). In live mode, the per-transaction cap `EXPO_PUBLIC_MAX_LIVE_USDC` (default `1.00` USDC, enforced in live mode only) is checked before the wallet opens.

## First mainnet payment (9 Dec 2026)

- **Transaction:** [`4XYCVCroTzciE6LyoncJx5iH9VyuSRLF8MhEqCYGFBpUuXWdbc4ChQPEiXnXGwvEmFVWR4BXrcWKidBQtvSy3DYi`](https://solscan.io/tx/4XYCVCroTzciE6LyoncJx5iH9VyuSRLF8MhEqCYGFBpUuXWdbc4ChQPEiXnXGwvEmFVWR4BXrcWKidBQtvSy3DYi)
- **Flow and status:** BONK → USDC, single atomic transaction, single Phantom MWA signature, `err: null`, `finalized`.
- **Recipient and ATA:** Recipient received exactly `0.10 USDC`; the recipient's USDC ATA did not exist and was created in the same transaction (`CreateIdempotent`).
- **Amounts and cost:** ~52,546 BONK sold, `0.001701 USDC` change returned to the payer; transaction fee `9,000 lamports`, compute units consumed `300,804 CU`.
- **Earlier unsigned simulation (self-payment, existing ATA path):** `1230 bytes`, `241,361 CU` at `maxAccounts=64`.

## Long-tail token test (Dec 2026)

**Date:** 9 Dec 2026 (`app/scripts/longtail-size-test.ts`, live proxy `https://proxy-murex-pi.vercel.app`, read-only measurement; no transaction was signed or sent).
**Setup:** Amount `0.10 USDC`, payer `4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs`, recipient with existing USDC ATA `9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi` and fresh random recipient without USDC ATA `AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn`, random `reference` key. All 11 tokens were verified as classic SPL (`Tokenkeg...`) over RPC.

| Token  | Mint                                           | Tier      | Liquidity (CG)             | Route                         | Size at 64            | Fitted `maxAccounts` | Final size (existing / new ATA) | 2-tx fallback | LUT | Instructions |
| ------ | ---------------------------------------------- | --------- | -------------------------- | ----------------------------- | --------------------- | -------------------- | ------------------------------- | ------------- | --- | ------------ |
| BONK   | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` | Large     | $1.32M                     | Yes                           | 1043 B                | 64                   | 1043 B / 1043 B                 | No            | 3   | 6            |
| WIF    | `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` | Large     | $2.37M                     | Yes                           | >1232 B (compile cap) | 40                   | 1047 B / 1047 B                 | No            | 3   | 6            |
| POPCAT | `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | Large     | $4.13M                     | Yes                           | 1415 B                | 40                   | 1072 B / 1072 B                 | No            | 3   | 6            |
| JUP    | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`  | Mid       | $3.34M                     | Yes                           | 1296 B                | 40                   | 1010 B / 1010 B                 | No            | 2   | 6            |
| ORCA   | `orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE`  | Mid       | $1.31M                     | Yes                           | 1204 B                | 64                   | 1204 B / 1204 B                 | No            | 4   | 6            |
| WEN    | `WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk`  | Long-tail | $344k                      | Yes                           | 1046 B                | 64                   | 1046 B / 1046 B                 | No            | 4   | 6            |
| ETCHY  | `GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH` | Long-tail | $117k                      | Yes                           | 1330 B                | 40                   | 1014 B / 916 B\*                | No            | 2   | 6            |
| Pois   | `CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump` | Long-tail | $90k                       | Yes                           | 983 B                 | 64                   | 983 B / 983 B                   | No            | 3   | 9            |
| SAMO   | `7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU` | Long-tail | $87k                       | Yes                           | 652 B                 | 64                   | 652 B / 652 B                   | No            | 1   | 6            |
| SILLY  | `7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs` | Long-tail | $25k                       | Yes                           | 1134 B                | 64                   | 1134 B / 1134 B                 | No            | 4   | 6            |
| FIDA   | `EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp` | Long-tail | $22k (largest pool ~$3.4k) | No (`Insufficient liquidity`) | —                     | —                    | —                               | No            | —   | —            |

\* `ETCHY` overflowed at `1330 B` for both recipients at `maxAccounts=64`; when `shrinkIfTooLarge` requested separate `maxAccounts=40` quotes for each recipient, Jupiter returned a different 2-hop route (`Meteora DLMM → 1DEX`) on the second call, resulting in `916 B`. With the same quote, transaction size for existing and new ATA is identical (`CreateAssociatedTokenIdempotent` is always included).

- **BONK simulation (`sigVerify: false`, `replaceRecentBlockhash: true`):** `err: null`, `246,671 CU` for the existing-ATA recipient; `err: null`, `240,670 CU` for the fresh recipient without an ATA (including inter-slot AMM/DLMM route variation).

**Result:** All 10 tokens with a route (`10/10`, including long-tail tokens with $25k–$344k liquidity) fit into a single atomic v0 transaction (≤1232 bytes) for both recipient scenarios, and none required the two-transaction fallback (`0/10`); only `FIDA` (largest pool ~$3.4k) had no Metis `/build` route. The `maxAccounts` reduction ladder was critical: 4 of 10 tokens (`WIF`, `POPCAT`, `JUP`, `ETCHY`) exceeded 1232 bytes at `maxAccounts=64`, and all 4 fit comfortably on the first step down at `maxAccounts=40` (916–1072 B). BONK simulations passed well below the `400,000 CU` default limit for both recipients at `~241k–247k CU`; 400k CU headroom should continue to be monitored on 4-hop CLMM/DLMM routes (e.g. `ORCA` 1204 B, `WEN`, `SILLY`).

## Jupiter /build vs /order comparison (Dec 2026)

Measured on 9 Dec 2026 with `app/scripts/jupiter-build-vs-order.ts` against live mainnet quotes (without signing or sending transactions). `/build` calls went through `https://proxy-murex-pi.vercel.app/jup/build` (`ExactIn`, `slippageBps=100`, `maxAccounts=64`) just like the app, and `/order` calls went directly to the keyless public endpoint `https://api.jup.ag/swap/v2/order` (`ExactIn`). Across 4 major tokens (BONK, WIF, POPCAT, JUP) and 4 lower-liquidity classic SPL tokens (WEN, SAMO, SILLY, FIDA), each pair was repeated 3 times at ~$0.10, ~$1, and ~$10 priced via CoinGecko (72 pairs total, 66 pairs returned quotes from both endpoints).

Difference formula: `diffBps = ((buildOut - orderOut) / orderOut) * 10000` (positive values mean `/build` outputs more USDC).

| Token  | Category  | Liquidity (CG) | Amount |   n | Median diff (bps) | Min..Max (bps) | Ex-fee (bps) | `/order` router                | `/order` fee |
| ------ | --------- | -------------: | -----: | --: | ----------------: | -------------: | -----------: | ------------------------------ | -----------: |
| BONK   | Major     |         $1.32M |  $0.10 |   3 |             +0.70 |     -2.2..+2.3 |        -9.30 | `dflow`                        |       10 bps |
| BONK   | Major     |         $1.32M |     $1 |   3 |            +10.91 |   +10.7..+15.3 |        +0.90 | `metis`                        |       10 bps |
| BONK   | Major     |         $1.32M |    $10 |   3 |             +9.77 |    +8.9..+10.1 |        -0.24 | `metis`                        |       10 bps |
| WIF    | Major     |         $2.37M |  $0.10 |   3 |             +3.30 |     +2.8..+3.3 |        -6.70 | `dflow`                        |       10 bps |
| WIF    | Major     |         $2.37M |     $1 |   3 |            +10.87 |   +10.2..+12.6 |        +0.86 | `metis`                        |       10 bps |
| WIF    | Major     |         $2.37M |    $10 |   3 |            +10.77 |    +9.1..+11.9 |        +0.76 | `metis`                        |       10 bps |
| POPCAT | Major     |         $4.13M |  $0.10 |   3 |            +11.31 |   +10.7..+16.7 |        +1.30 | `metis`                        |       10 bps |
| POPCAT | Major     |         $4.13M |     $1 |   3 |            +10.23 |    +9.0..+11.3 |        +0.22 | `metis`                        |       10 bps |
| POPCAT | Major     |         $4.13M |    $10 |   3 |             +9.98 |    +9.8..+18.9 |        -0.03 | `metis`                        |       10 bps |
| JUP    | Major     |         $3.34M |  $0.10 |   3 |            +11.65 |    +6.2..+13.5 |        +1.64 | `metis`                        |       10 bps |
| JUP    | Major     |         $3.34M |     $1 |   3 |             +8.47 |     +6.3..+9.9 |        -1.54 | `metis`                        |       10 bps |
| JUP    | Major     |         $3.34M |    $10 |   3 |             +5.25 |     -5.4..+9.6 |        -4.76 | `metis` (incl. `JupiterRfqV2`) |       10 bps |
| WEN    | Long-tail |        $344.2k |  $0.10 |   3 |            +10.29 |    +9.9..+11.3 |        +0.28 | `metis`                        |       10 bps |
| WEN    | Long-tail |        $344.2k |     $1 |   3 |             +9.44 |    +9.4..+10.5 |        -0.57 | `metis`                        |       10 bps |
| WEN    | Long-tail |        $344.2k |    $10 |   3 |            +11.48 |    +9.7..+12.2 |        +1.47 | `metis`                        |       10 bps |
| SAMO   | Long-tail |         $87.3k |  $0.10 |   3 |             +3.21 |     +3.2..+4.0 |        -6.80 | `dflow`                        |       10 bps |
| SAMO   | Long-tail |         $87.3k |     $1 |   3 |            +10.81 |   +10.6..+10.9 |        +0.80 | `metis`                        |       10 bps |
| SAMO   | Long-tail |         $87.3k |    $10 |   3 |             +9.74 |     +9.6..+9.9 |        -0.27 | `metis`                        |       10 bps |
| SILLY  | Long-tail |         $25.1k |  $0.10 |   3 |            +15.74 |   +10.9..+18.5 |        +5.73 | `metis`                        |       10 bps |
| SILLY  | Long-tail |         $25.1k |     $1 |   3 |            +12.54 |   +10.2..+12.9 |        +2.53 | `metis`                        |       10 bps |
| SILLY  | Long-tail |         $25.1k |    $10 |   3 |            +11.19 |    +8.9..+11.6 |        +1.18 | `metis`                        |       10 bps |
| FIDA   | Long-tail |         $22.1k |  $0.10 |   3 |           -658.02 | -698.5..-653.9 |      -667.36 | `dflow`                        |       10 bps |
| FIDA   | Long-tail |         $22.1k |     $1 |   0 | `/build` no route |              — |            — | `okx`                          |       10 bps |
| FIDA   | Long-tail |         $22.1k |    $10 |   0 | `/build` no route |              — |            — | `okx`                          |       10 bps |

- **Overall median difference:** Across the 66 comparable pairs, **`+10.06 bps`** (IQR `+8.57..+11.24 bps`; major tokens `+9.93 bps`, long-tail comparable pairs `+10.22 bps`). All `/order` responses (72/72) deduct `feeBps: 10` (`platformFee: { feeBps: 10, feeMint: USDC }`); excluding this 10 bps platform fee, the raw routing difference median is **`+0.05 bps`** (`-1.44..+1.23 bps`).
- **`/order` transaction structure verification:** 3 live `/order` transactions returned for the test wallet's BONK ($0.10) were decoded (`569`-byte v0 transaction, 2 `ComputeBudget` + 1 `DF1ow4...` instruction, 2 ALT lookups; also `721` bytes, 5 ALTs in a `metis` sample). `/order` returns only a pre-compiled base64 `transaction` + `requestId`; it does not expose `setupInstructions`/`swapInstruction`/`cleanupInstruction` or a resolved `addressesByLookupTableAddress` map (when balance is insufficient, it returns `transaction: null`, `errorCode: 1`). Therefore appending recipient ATA creation + `transferChecked` + `reference` instructions and running the `maxAccounts` size ladder is not possible with `/order`.
- **Conclusion:** For normal- and medium-liquidity tokens, using `/build` does not cause a price loss; in fact, without `/order`'s 10 bps platform fee it yields a median **`+10.06 bps`** more USDC output (ex-fee diff `+0.05 bps`). The only real trade-off of `/build` appears on ultra-thin pools like FIDA (~$22k liquidity): while `/order` found routes via `dflow`/`okx`, Metis-based `/build` trailed by `-658 bps` at $0.10 and found no route at $1–$10 (`No routes found`). Because raw instructions are required for an atomic single-signature payment, `/build` is the right architectural choice; our evaluation engine already marks unroutable or high-cost tokens red to protect users from these edge cases.

## Pending tests

- **Long-tail token payment test:** How many real low-liquidity tokens can be paid in a single transaction.
- **First real-wallet payment test:** $0.10 mainnet payment with Phantom + MWA on the emulator, verified with `findReference`.
- **Jupiter quote comparison:** Price difference between `/build` and `/order`.
- **CoinGecko call budget measurement:** Done; see the "CoinGecko call budget" section.
