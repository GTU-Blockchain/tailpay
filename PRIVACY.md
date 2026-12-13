# Privacy Policy — tailpay

Last updated: 13 December 2026

tailpay is a non-custodial Solana Mobile payment app. We do not require accounts and we do not collect personal data.

## What we do not collect

- No user accounts, names, email addresses, phone numbers, or contact lists.
- No analytics SDKs, advertising trackers, or crash-reporting services.
- No private keys or seed phrases — keys never leave your wallet app. All transactions are signed inside your wallet through Mobile Wallet Adapter (MWA).

## Network requests and third-party services

- The app talks only to our proxy server and your wallet app via Mobile Wallet Adapter (plus external pages only when you explicitly tap a link, such as Solscan or CoinGecko, and token logo images returned by CoinGecko).
- Our proxy forwards allowlisted requests to CoinGecko (token prices, pool metrics, and fiat rates), Jupiter (swap quotes and swap instructions), and a Solana RPC provider (balances, transaction simulation, transaction broadcast, and payment confirmation).
- To fetch balances, quotes, and send transactions, your wallet public address, token mint addresses, balances, and payment details are sent through the proxy to those services. Any transaction you choose to send is public on the Solana blockchain.

## Proxy storage, caching, and logging

- The proxy has no database and stores no persistent user records.
- The proxy keeps a short-lived in-memory cache for CoinGecko market and fiat responses (never wallet balances, swaps, or RPC calls) and in-memory per-IP rate limiting counters to prevent abuse.
- Our proxy application code does not log requests, wallet addresses, or transaction payloads. The proxy is hosted on Vercel, which may process standard HTTP request metadata and platform logs under Vercel policies.

## Camera

- Camera access is used only on your device to scan Solana Pay QR codes. No photos or video are stored or uploaded.

## Data stored on your device

- App settings (appearance/theme preference and the "Pay with SKR" toggle) and your local payment activity list (up to 50 recent live payments per wallet address, containing transaction signatures and payment summaries) are stored locally on your device using Android AsyncStorage. Practice-mode payments are not saved.
- Uninstalling the app or clearing app storage removes all locally stored settings and activity.

## Contact

- Questions or privacy requests: open an issue at https://github.com/GTU-Blockchain/tap-swap-pay/issues.
