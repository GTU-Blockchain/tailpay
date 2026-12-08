# Contributing to Tap & Swap Pay

Welcome! For local setup and emulator instructions, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). For module ownership and rate limits, see [docs/TEAM.md](docs/TEAM.md).

## Claiming a Task

1. Pick an unchecked item in [docs/TODO.md](docs/TODO.md).
2. Write your name next to the item to claim it (and check the box when your PR merges).
3. Read the relevant sections of [docs/TECHNICAL.md](docs/TECHNICAL.md) before starting.

## Branches, Commits, and Pull Requests

- **Branch naming:** `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`, `chore/<short-name>`.
- **Language:** Write commit messages, PR titles, and PR descriptions in **English**.
- **Protected `main`:** Never push directly to `main` and never force-push to `main`. Every change goes through a small, focused Pull Request.
- **Required checks:** The `ci` check (lint, typecheck, tests, and Android build) must pass before merging. Run local checks first:
  ```bash
  npm run typecheck && npm run lint && npm test
  ```

## `CLAUDE.md`

[CLAUDE.md](CLAUDE.md) contains the project rules and invariants that every Claude Code session reads automatically when working in this repository. Read it before making changes, follow its constraints, and keep it concise and up to date whenever architectural or workflow decisions change.

## Secrets and Keys Policy

- **Keys are never committed.** Never put API keys, RPC secrets, private keys, seed phrases, or `.env` files in code, commits, logs, test fixtures, issues, or PRs. Real keys belong only in gitignored `proxy/.env` and Vercel environment variables — never in `app/` (every `EXPO_PUBLIC_*` variable is embedded into the APK).
- **If a key is committed by accident:**
  1. **Revoke and rotate the key in the provider dashboard immediately** (CoinGecko, Jupiter, Helius/QuickNode, etc.). Deleting or rewriting it out of git history is **not** enough — once pushed, assume the key is compromised.
  2. **Tell the team immediately** so shared environments (such as Vercel) can be rotated and verified.
  3. Clean up the accidental commit or history as a follow-up, only after rotation is complete.
- **GitGuardian on PRs:** GitGuardian scans every PR for secrets. Public Solana mint addresses (such as USDC or token mints) can occasionally trigger false positives. If that happens, **mark the specific alert as a false positive in the GitGuardian dashboard** — never weaken, bypass, or disable the scanning rules.

## Releases

Signed release APKs are built by the repo admin only, near submission. Teammates never need the release key or its secrets. See [`docs/RELEASE.md`](docs/RELEASE.md).
