# Roadmap

## Shipped: v1.0.0 (13 Dec 2026)

- Pay any Solana Pay QR with any coin: Jupiter swap + exact USDC `transferChecked` in one v0 transaction, one MWA signature.
- CoinGecko-based cost and risk ranking with on-screen reasons.
- USDC direct and USDC + coin top-up (both tested with real mainnet payments on 14 Dec 2026); split across 2–3 coins (blocked by Phantom in v1.0.0, fixed in v1.0.1); two-transaction fallback.
- Request Money in USD/EUR/TRY with `findReference` detection.
- Practice mode by default; 1 USDC live cap; SOL locked, SKR opt-in.
- Security hardening (PRs #58, #59): Jupiter instruction allowlist and compute caps, ALT spoofing protection, stale-price guards, `findReference` hardening, label sanitizing, Android backup off, proxy RPC/Jupiter allowlists, CSP; Phantom Lighthouse guard support.
- Real 0.25 USDC mainnet payment ([README.md](../README.md) has the Solscan link).
- Signed arm64 release APK submitted to the Solana dApp Store (in review).

## v1.0.2 (live on the dApp Store, 14 Dec 2026)

- The app identifies itself to wallets as `tailpay.dev`, a domain the project owns. The `.vercel.app` subdomain made wallet security tools show "Scam site detected" during transaction simulation, which caused the v1.0.0 and v1.0.1 rejections.

## v1.0.1

- One transaction per wallet prompt: split payments and the two-transaction fallback sign each transaction alone, and only after its unsigned simulation has fully succeeded. The final split payment (and fallback Transaction B) is built again after the earlier swaps confirm. Practice mode never signs a payment that needs USDC from swaps it did not send. Fixes the store rejection "a transaction could not be simulated successfully before signing" and Phantom's "Request blocked" on splits.
- Readable message when the wallet request times out (instead of the raw `TimeoutException` text).
- Settings reads the version from the app build (was hardcoded "0.4.0").
- Blocked unneeded permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `VIBRATE`) and removed the unused `expo-haptics`.
- Version 1.0.1, `versionCode` 2.

## Next

- Show a readable message when Phantom blocks a request.
- Test with the Seeker wallet (Seed Vault) on a real device, and adapt the signed-message check if that wallet modifies transactions.
- Show a readable message when Jupiter's route needs a Token-2022 account (the app rejects it before signing), and ask Jupiter for another route automatically.
- Request Money: also notice a payment of the exact amount that arrives without the Solana Pay `reference` (Phantom's Send screen drops it when it scans the QR).
- Watch Phantom's "domain is new" notice.

## Later (ideas, not committed)

- A transparent optional swap fee via Jupiter's platform-fee/referral feature (coin payments only; USDC stays free; shown on screen).
- Recipient/merchant tools: request history, export.
- More fiat currencies.
- Configurable live-payment cap.
- A custom domain.
- Vercel Firewall rate-limit rules.
- Localized UI (e.g. Turkish).

## Out of scope for now

Token-2022 (including xStocks), ExactOut, NFC.
