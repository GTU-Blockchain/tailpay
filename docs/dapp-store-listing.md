# Solana dApp Store Listing Draft

Ready-to-paste metadata for submitting **tailpay** on the [Solana Mobile Publisher Portal](https://publish.solanamobile.com).

## Basic metadata

- **App name:** `tailpay`
- **Android package ID:** `com.gtublockchain.tailpay`
- **Category:** `Finance`
- **Website:** `https://tailpaysol.vercel.app/`
- **Privacy policy URL:** `https://tailpaysol.vercel.app/privacy`
- **Terms of Service URL:** `https://tailpaysol.vercel.app/terms`
- **Support / issues URL:** `https://github.com/GTU-Blockchain/tap-swap-pay/issues`
- **Source code:** `https://github.com/GTU-Blockchain/tap-swap-pay`
- **Store icon:** `proxy/assets/icon.png` (512×512 RGB PNG, no alpha channel; 1024×1024 source at `app/assets/images/icon.png`)
- **Banner:** [`docs/store/banner-1200x600.png`](./store/banner-1200x600.png) (1200×600 RGB PNG, no transparency)

## Subtitle (50 characters max)

```text
Pay anyone with any coin in your wallet.
```

## Short description (75 / 80 characters)

```text
Pay any Solana Pay QR with any coin you hold. Swap + USDC in one signature.
```

## Long description

```text
Pay any Solana Pay QR code with any coin in your wallet: a shop, a friend, anyone. The recipient always receives the exact USDC amount.

With tailpay, you don't need to leave checkout to swap memecoins or long-tail tokens into USDC. Scan a Solana Pay QR code (or paste a payment link), review which coin makes the most sense to spend, and confirm once in your wallet.

What tailpay does:
• Pay with any token you hold: Automatically evaluates the tokens in your connected Solana Mobile wallet against live Jupiter swap quotes.
• CoinGecko-powered ranking & risk labels: Every spendable token shows its real net payment cost plus a clear Low / Medium / High risk label based on CoinGecko onchain liquidity, 24h price movement, and listing status — with the full reasoning on screen so you stay in control.
• Atomic swap + USDC payment in one transaction: Jupiter swap instructions and the exact USDC transferChecked to the recipient are bundled into a single Solana transaction signed once via Mobile Wallet Adapter. If the swap doesn't cover the payment, nothing is sent.
• Practice mode on by default: Starts in practice mode so you can try the full connect, quote, and wallet-signing flow with real mainnet quotes and simulation without sending funds. Turn off Practice mode in Settings whenever you are ready to make real payments.
• Request money in local currency: Enter an amount in USD, EUR, or TRY, convert to USDC using live CoinGecko rates, and display a Solana Pay QR code that automatically detects when payment arrives.
• Non-custodial & private: No accounts, no trackers, and your private keys never leave your wallet app. SOL stays protected for fees, and SKR stays locked unless you explicitly enable it in Settings.
```

## Screenshots (`docs/store/`)

All five screenshots are 1080×2272 portrait PNGs with the Android status bar cropped out and verified to contain no seed phrases, emails, full wallet addresses, or third-party ads:

1. [`docs/store/01-home.png`](./store/01-home.png) — Wallet balance, token list, and Pay / Request actions
2. [`docs/store/02-choose-recommended.png`](./store/02-choose-recommended.png) — CoinGecko-powered token ranking, risk badge, and payment cost reasons
3. [`docs/store/03-confirm.png`](./store/03-confirm.png) — Payment confirmation card with recipient check and Practice mode banner
4. [`docs/store/04-paid.png`](./store/04-paid.png) — Payment receipt showing exact USDC sent, coin spent, USDC change returned, and Solscan link
5. [`docs/store/05-request-qr.png`](./store/05-request-qr.png) — Request Money screen converting local currency (TRY) to USDC with a live Solana Pay QR code
