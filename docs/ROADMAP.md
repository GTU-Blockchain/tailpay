# Roadmap

## Shipped: v1.0.0 (13 Dec 2026)

- Pay any Solana Pay QR with any coin: Jupiter swap + exact USDC `transferChecked` in one v0 transaction, one MWA signature.
- CoinGecko-based cost and risk ranking with on-screen reasons.
- USDC direct and USDC + coin top-up (both tested with real mainnet payments on 14 Dec 2026); split across 2–3 coins (blocked by Phantom, see below); two-transaction fallback.
- Request Money in USD/EUR/TRY with `findReference` detection.
- Practice mode by default; 1 USDC live cap; SOL locked, SKR opt-in.
- Security hardening (PRs #58, #59): Jupiter instruction allowlist and compute caps, ALT spoofing protection, stale-price guards, `findReference` hardening, label sanitizing, Android backup off, proxy RPC/Jupiter allowlists, CSP; Phantom Lighthouse guard support.
- Real 0.25 USDC mainnet payment ([README.md](../README.md) has the Solscan link).
- Signed arm64 release APK submitted to the Solana dApp Store (in review).

## Next: v1.0.1

- Split payment: Phantom blocks the one-approval batch because the last transaction fails when simulated on its own. Sign and send the swaps one by one, then build and sign the final payment from the confirmed USDC balance.
- Show a readable message when the wallet request times out or is blocked (today the raw `TimeoutException` text is shown).
- Settings shows "Version 0.4.0"; read the version from the app build instead.
- Remove unneeded `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` permissions.
- Test with the Seeker wallet (Seed Vault) on a real device, and adapt the signed-message check if that wallet modifies transactions.
- Real-payment tests of split, Request/`findReference`, and SKR.
- Watch Phantom's "domain is new" notice.
- Bump `versionCode` to 2.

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
