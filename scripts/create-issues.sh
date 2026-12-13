#!/usr/bin/env bash
# Creates GitHub labels and issues for every unchecked item in docs/TODO.md.
# Usage: ./scripts/create-issues.sh
# Requires: GitHub CLI (gh) authenticated with repo write access.

set -euo pipefail

# --- Labels (from docs/TODO.md section headings) ---
gh label create "setup" --repo GTU-Blockchain/tap-swap-pay --color "0E8A16" --description "Project setup, API accounts, and developer environment" || true
gh label create "test" --repo GTU-Blockchain/tap-swap-pay --color "FBCA04" --description "Validation, mainnet smoke tests, and API budget benchmarks" || true
gh label create "proxy" --repo GTU-Blockchain/tap-swap-pay --color "1D76DB" --description "Proxy server, Vercel hosting, CI, and APK release infrastructure" || true
gh label create "payment" --repo GTU-Blockchain/tap-swap-pay --color "5319E7" --description "Pay flow, MWA signing, atomic swap + USDC transfer, and Solana Pay" || true
gh label create "engine" --repo GTU-Blockchain/tap-swap-pay --color "D93F0B" --description "Token evaluation, cost/risk scoring, and recommendation engine" || true
gh label create "ui" --repo GTU-Blockchain/tap-swap-pay --color "C2E0C6" --description "Mobile UI screens, components, Request flow, and visual polish" || true
gh label create "submission" --repo GTU-Blockchain/tap-swap-pay --color "BFD4F2" --description "README, screenshots, demo video, and hackathon submission" || true

# --- setup (docs/TODO.md: Setup and accounts) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Obtain dedicated CoinGecko API key for the project (form closes Dec 12, 23:59 UTC)" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Obtain Jupiter API key" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Obtain mainnet Solana RPC key (Helius or QuickNode)" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Set up Android Studio and emulator with Phantom and Fake Wallet" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Choose stack and scaffold app template with npx solana-mobile@latest create" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Add .env.example files and enable branch protection on main" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Fund test wallet with small SOL balance and test memecoins" \
  --label "setup" \
  --body "Tracked from docs/TODO.md (Setup and accounts)."

# --- test (docs/TODO.md: Validation tests) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Test long-tail token payment: verify low-liquidity swap + payment fits in a single transaction" \
  --label "test" \
  --body "Tracked from docs/TODO.md (Validation tests)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Run first real wallet payment test: \$0.10 mainnet payment via Phantom on emulator, verified with findReference" \
  --label "test" \
  --body "Tracked from docs/TODO.md (Validation tests)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Compare Jupiter quote prices between Swap V2 /build and /order" \
  --label "test" \
  --body "Tracked from docs/TODO.md (Validation tests)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Measure CoinGecko API call budget per payment screen" \
  --label "test" \
  --body "Tracked from docs/TODO.md (Validation tests)."

# --- proxy (docs/TODO.md: Proxy and infrastructure) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build proxy skeleton and hosting setup" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement CoinGecko and Jupiter proxy routes with caching and rate limiting" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Document and freeze the app-to-proxy API data contract" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Deploy proxy to production with error and timeout handling" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Set up CI build and produce first debug APK" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build signed release APK and verify clean emulator install" \
  --label "proxy" \
  --body "Tracked from docs/TODO.md (Proxy and infrastructure)."

# --- payment (docs/TODO.md: Pay flow and MWA) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement wallet connection via Mobile Wallet Adapter (MWA)" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build single-signature atomic payment: swap + recipient ATA + exact USDC transfer + reference" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Refresh Jupiter quote immediately before payment confirmation" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Display swap surplus/change amount to the user" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement QR scanning, address paste, and Solana Pay URL parsing" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Reduce maxAccounts automatically when transaction exceeds 1232 bytes" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Support split payment across separate transactions (should-have)" \
  --label "payment" \
  --body "Tracked from docs/TODO.md (Pay flow and MWA)."

# --- engine (docs/TODO.md: Evaluation engine) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Compute payment cost from Jupiter quote vs. CoinGecko reference price" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement reference confidence, risk badge (green/yellow/red), and locked tokens" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement recommendation engine: cheapest path with visible rationale" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Implement simulate-only safety mode" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Support split-payment recommendation for up to 3 tokens (should-have)" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Add two-transaction fallback if atomic transaction cannot fit" \
  --label "engine" \
  --body "Tracked from docs/TODO.md (Evaluation engine)."

# --- ui (docs/TODO.md: UI and Request money) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Design screen flow wireframe and UI design system" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build token ranking cards" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build Pay and Confirm screens" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build Request flow: fiat amount -> CoinGecko rate -> Solana Pay QR" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Build Paid confirmation screen using findReference" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Add Genesis Token perks and SKR support (should-have)" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Polish UI: app icon, empty/loading/error states, and CoinGecko attribution" \
  --label "ui" \
  --body "Tracked from docs/TODO.md (UI and Request money)."

# --- submission (docs/TODO.md: README, video, and submission) ---
gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Complete required README sections: setup, .env.example, How CoinGecko API is used, How Solana Mobile is used, test environment" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Add 2-4 screenshots or GIFs to README" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Test clean setup from README and add GitHub Release APK link" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Record Phantom comparison screen capture" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Write demo video script" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Execute mainnet demo payments and collect Solscan links" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Record and publish <=3 min demo video with public link" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."

gh issue create --repo GTU-Blockchain/tap-swap-pay \
  --title "Submit project on Superteam Earn" \
  --label "submission" \
  --body "Tracked from docs/TODO.md (README, video, and submission)."
