# Proxy Deployment Guide (Vercel)

The `proxy/` service is a Hono + TypeScript backend deployed to **Vercel (Hobby plan)** using Vercel's native zero-config Hono framework support (`proxy/src/index.ts` exports the `Hono` app instance as the default export, reusing `createApp` from `proxy/src/create-app.ts`). Do not add other files named `app.ts`, `index.ts` or `server.ts` under `proxy/src`: Vercel treats them as entrypoints and may pick the wrong one.

Local development (`cd proxy && npm run dev` / `npm start`) continues to run on Node.js via `proxy/src/local.ts` (`@hono/node-server` + `dotenv`).

## One-Time Vercel Setup

1. Open the [Vercel Dashboard](https://vercel.com/new) and click **Add New... → Project**.
2. Import the GitHub repository **`GTU-Blockchain/tap-swap-pay`**.
3. Under **Configure Project**:
   - **Root Directory:** set to `proxy`
   - **Framework Preset:** leave as **Hono** (auto-detected from `proxy/package.json` and `proxy/src/index.ts`)
   - **Build & Output Settings:** leave at defaults (Vercel handles Hono zero-config builds automatically; `proxy/vercel.json` enables Fluid Compute, which gives a 300s default `maxDuration` on Hobby — safely accommodating the proxy's 8s `UPSTREAM_TIMEOUT_MS`).
4. Under **Environment Variables**, add the variables listed below (never commit real secrets to the repo; Vercel injects these into `process.env` at runtime with no `.env` file or `dotenv` needed).
5. Click **Deploy**.
6. **Auto-deploy:** once connected via the Vercel GitHub integration, every merge to `main` automatically triggers a production deployment, and pull requests receive preview deployments.

> Optional: To pin the Vercel Function to a region closer to users (for example `fra1`), add `"regions": ["fra1"]` to `proxy/vercel.json` (Hobby supports a single region).

## Environment Variables

Configure these in **Vercel Project Settings → Environment Variables** (for Production, and optionally Preview). Do **not** commit real values anywhere in git.

| Variable | Required | Recommended / Default | Notes |
|---|---|---|---|
| `COINGECKO_API_KEY` | Yes (for `/cg/*`) | *(secret)* | CoinGecko Pro or Demo API key. If omitted, `/cg/*` returns `503 UPSTREAM_NOT_CONFIGURED`. |
| `COINGECKO_KEY_TYPE` | Yes (for Pro) | `pro` | Set to `pro` for CoinGecko Pro (`x-cg-pro-api-key`, up to 100 price / 50 pool mints per request). Defaults to `demo` if omitted. |
| `COINGECKO_API_BASE` | Optional | Auto-derived | Defaults to `https://pro-api.coingecko.com/api/v3` when `COINGECKO_KEY_TYPE=pro`, or `https://api.coingecko.com/api/v3` for `demo`. Set explicitly if overriding. |
| `JUPITER_API_KEY` | Yes (for `/jup/build`) | *(secret)* | Jupiter Swap V2 API key (`x-api-key`). If omitted, `/jup/build` returns `503 UPSTREAM_NOT_CONFIGURED`. |
| `JUPITER_API_BASE` | Optional | `https://api.jup.ag` | Base URL for Jupiter Swap V2 `/build`. |
| `SOLANA_RPC_URL` | Yes (for `/rpc`) | *(secret URL)* | Mainnet Solana JSON-RPC endpoint (e.g., Helius or QuickNode URL including its API key). If omitted, `/rpc` returns `503 UPSTREAM_NOT_CONFIGURED`. |
| `ALLOWED_ORIGINS` | Optional | *(empty)* | Comma-separated browser CORS origins. Leave empty for the native Android app (mobile requests are unaffected). |
| `RATE_LIMIT_PER_MIN` | Optional | `60` | Per-IP requests per minute on `/cg/*`, `/jup/*`, and `/rpc` (`/health` is exempt). |
| `CACHE_TTL_PRICES` | Optional | `10` | In-memory cache TTL (seconds) for `GET /cg/prices`. |
| `CACHE_TTL_POOLS` | Optional | `180` | In-memory cache TTL (seconds) for `GET /cg/pools`. |
| `CACHE_TTL_FIAT` | Optional | `300` | In-memory cache TTL (seconds) for `GET /cg/fiat`. |
| `UPSTREAM_TIMEOUT_MS` | Optional | `8000` | Upstream fetch timeout in milliseconds (`504 UPSTREAM_TIMEOUT` on expiry). |

Missing upstream keys do **not** prevent the function from starting: `/health` reports each upstream's boolean readiness flag, and only routes depending on an unconfigured upstream return `503 UPSTREAM_NOT_CONFIGURED`.

## Verify the Deployment

After deployment completes, verify `/health`:

```bash
curl -sS https://<project>.vercel.app/health
```

Expected response (`200 OK`):

```json
{
  "status": "ok",
  "uptimeSeconds": 0,
  "services": {
    "coingecko": true,
    "jupiter": true,
    "rpc": true
  }
}
```

- All three `services` flags should be `true` once `COINGECKO_API_KEY`, `JUPITER_API_KEY`, and `SOLANA_RPC_URL` are configured.
- `/health` never exposes API key values or the RPC URL.
- You can also verify fiat rates end-to-end (no wallet needed):

```bash
curl -sS "https://<project>.vercel.app/cg/fiat?vs=usd,eur,try"
```

## Release APK

Signed release APKs are built manually via the **Release APK** GitHub Actions workflow ([`.github/workflows/release.yml`](../.github/workflows/release.yml), `workflow_dispatch` only) and attached to a **draft** GitHub Release. The `app/android/` native directory stays gitignored (Expo CNG) and is generated fresh in CI via `npx expo prebuild --platform android --no-install`.

For internal device testing without a release keystore, trigger **Actions → CI → Run workflow** and uncheck `use_mocks` to download a real-data debug APK artifact (`tap-swap-pay-debug-apk`).

The release workflow bakes in the following public build flags (no API keys are ever embedded in the APK):

```env
EXPO_PUBLIC_PROXY_URL=https://proxy-murex-pi.vercel.app
EXPO_PUBLIC_SOLANA_CLUSTER=mainnet-beta
EXPO_PUBLIC_USE_MOCKS=false
EXPO_PUBLIC_SIMULATE_ONLY=true
```

> **Security reminder:** `EXPO_PUBLIC_*` values are embedded into the compiled APK and are readable by anyone. Put **only** the public proxy URL and non-secret flags in `app/.env` or release build env — never put `COINGECKO_API_KEY`, `JUPITER_API_KEY`, or `SOLANA_RPC_URL` in `app/`.

### 1. Generate a Release Keystore Locally (One-Time)

> **Permanent decision:** Every future app update must be signed with the exact same keystore. **Never** create or store a keystore inside the git repository, and back up the keystore file and both passwords in a password manager / secrets vault immediately. (If you also publish to Google Play, use a separate keystore for each store.)

Generate the keystore outside the repo using `keytool` (included with JDK 17):

```bash
mkdir -p ~/.keystores
keytool -genkeypair -v \
  -keystore ~/.keystores/tap-swap-pay-release.keystore \
  -alias tap-swap-pay \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

Base64-encode the keystore file into a single line (for the `ANDROID_KEYSTORE_BASE64` GitHub secret):

- **macOS:**
  ```bash
  base64 -i ~/.keystores/tap-swap-pay-release.keystore | tr -d '\n' | pbcopy
  ```
- **Linux:**
  ```bash
  base64 -w 0 ~/.keystores/tap-swap-pay-release.keystore
  ```

### 2. Add GitHub Actions Secrets (Repo Owner)

In GitHub, open **Repository Settings → Secrets and variables → Actions → New repository secret** and add all four secrets by hand:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Single-line base64 string of `tap-swap-pay-release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password chosen during `keytool -genkeypair` |
| `ANDROID_KEY_ALIAS` | Key alias (e.g., `tap-swap-pay`) |
| `ANDROID_KEY_PASSWORD` | Key password chosen during `keytool -genkeypair` |

### 3. Trigger a Release Build & Verify Signature

1. Open **GitHub → Actions → Release APK → Run workflow**.
2. Optionally specify a `tag` (e.g., `v0.1.0`) and `release_notes`.
3. Wait for the workflow to finish; it runs `apksigner verify --print-certs` automatically and fails if the APK was signed with `CN=Android Debug`.
4. Download the APK from the newly created **draft** GitHub Release (under **Releases**) and double-check the certificate locally if desired:
   ```bash
   "$ANDROID_HOME"/build-tools/<version>/apksigner verify --print-certs tap-swap-pay-<tag>.apk
   ```
5. Publish the draft release once verified on a real device / emulator.

## Serverless Runtime Notes

- **Per-instance cache and rate limit:** Both the CoinGecko TTL cache (`TtlCache`) and the per-IP rate limiter (`RateLimiter`) are stored in-memory inside each Node.js function instance. On Vercel serverless, warm instances reuse this memory across concurrent requests (especially with Fluid Compute enabled), but state is **per-instance** and resets on cold starts or across parallel instances. If strict global rate limiting or shared caching is needed later, swap in a distributed store (e.g., Upstash Redis).
- **Client IP detection:** Rate limiting prioritizes Vercel's edge-managed headers (`x-vercel-forwarded-for`, `x-real-ip`, then first `x-forwarded-for`) ahead of `cf-connecting-ip` so clients cannot spoof third-party headers to bypass per-IP limits.
