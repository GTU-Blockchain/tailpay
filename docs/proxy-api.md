# Proxy API Contract

HTTP contract between the tailpay mobile app and the proxy server.
All request/response types in this document match [`proxy/src/contract.ts`](../proxy/src/contract.ts) 1:1; if you change one, update the other together.

## General rules

- **Base URL (local):** `http://localhost:8787` (Android emulator: `http://10.0.2.2:8787`).
- **Key security:** The mobile app never sends any API key. The proxy reads CoinGecko, Jupiter, and Solana RPC keys solely from server environment variables; it **never** forwards client headers (`Authorization`, `Cookie`, etc.) to upstream services.
- **Missing key behavior:** If an upstream service's key is not set, the server still starts; only endpoints requiring that upstream return `503 UPSTREAM_NOT_CONFIGURED`.
- **Timeouts:** All upstream requests default to an **8-second** timeout (`UPSTREAM_TIMEOUT_MS=8000`); exceeding it returns `504 UPSTREAM_TIMEOUT`.
- **Rate limiting:** `/cg/*`, `/jup/*`, and `/rpc` enforce a general per-IP per-minute limit (`RATE_LIMIT_PER_MIN`, default `60`); `/jup/*` endpoints also enforce a separate configurable per-IP limit (`JUP_RATE_LIMIT_PER_MIN`, default `60`; can be lowered via a Vercel environment variable). Responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers; exceeding the limit returns `429 RATE_LIMITED` and `Retry-After`. `/health` and public site/identity endpoints (`/`, `/privacy`, `/terms`, `/icon.png`, `/.well-known/assetlinks.json`) are exempt from rate limiting. **Note:** The in-memory rate limiter is **per-instance** (state is not shared across Vercel serverless instances and resets on cold start); for global edge protection, **Vercel Firewall** rate-limit rules can be added in the Vercel dashboard.
- **Security headers:** All responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `X-Frame-Options: DENY`. HTML pages (`/`, `/privacy`, `/terms`) also return a strict `Content-Security-Policy` header (`default-src 'none'`, SHA-256 hash or `'none'` for inline `<script>` blocks, inline styles and Google Fonts, `'self'` + `raw.githubusercontent.com` images, `frame-ancestors 'none'`).
- **CORS:** Controlled via `ALLOWED_ORIGINS` (comma-separated). When left empty, browser origins are not reflected (native mobile/emulator requests are unaffected).
- **Caching:** Only CoinGecko endpoints use an in-memory TTL cache and return an `X-Cache: HIT | MISS` header. `/jup/build` and `/rpc` are **never** cached (`Cache-Control: no-store`).

---

## Error format

All `4xx` and `5xx` proxy errors are returned in the following JSON shape (`ApiErrorResponse`):

```json
{
  "error": {
    "code": "BAD_REQUEST",
    "message": "addresses query parameter is required"
  }
}
```

| HTTP  | `error.code`              | Description                                                                                                            |
| ----- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `400` | `BAD_REQUEST`             | Missing or invalid query/body parameter (e.g. invalid base58 address, `ExactOut`, limit exceeded).                     |
| `400` | `INVALID_JSON`            | `/rpc` request body is not valid JSON.                                                                                 |
| `400` | `UPSTREAM_BAD_REQUEST`    | Upstream service rejected the request with `400` (e.g. Jupiter `"No routes found"`).                                   |
| `403` | `RPC_METHOD_FORBIDDEN`    | `/rpc` call requested a JSON-RPC method not on the allowlist.                                                          |
| `404` | `NOT_FOUND`               | Undefined endpoint (e.g. `/jup/order` is intentionally disabled).                                                      |
| `413` | `PAYLOAD_TOO_LARGE`       | `/rpc` request body exceeded the `64 KB` (`65536` bytes) maximum size limit.                                           |
| `429` | `RATE_LIMITED`            | Client IP exceeded the proxy rate limit.                                                                               |
| `429` | `UPSTREAM_RATE_LIMITED`   | Upstream service hit its rate limit.                                                                                   |
| `500` | `INTERNAL_ERROR`          | Unexpected proxy error.                                                                                                |
| `502` | `UPSTREAM_ERROR`          | Upstream service is unreachable, authentication failed, or it returned `5xx`.                                          |
| `503` | `UPSTREAM_NOT_CONFIGURED` | Environment variable for the required upstream (`COINGECKO_API_KEY`, `JUPITER_API_KEY`, or `SOLANA_RPC_URL`) is unset. |
| `504` | `UPSTREAM_TIMEOUT`        | Upstream service did not respond within 8 seconds.                                                                     |

---

## Endpoints

### 1. `GET /health`

Returns server liveness and which upstream services are configured. Never exposes key values or the RPC URL.

**Example response (`200 OK`):**

```json
{
  "status": "ok",
  "uptimeSeconds": 42,
  "services": {
    "coingecko": true,
    "jupiter": true,
    "rpc": true
  }
}
```

---

### 2. `GET /cg/prices`

Fetches batch spot USD prices and basic onchain market data for Solana SPL token mint addresses.

- **Upstream:** `GET /onchain/simple/networks/solana/token_price/{addresses}?include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true` (`include_inactive_source` is omitted so stale prices from inactive pools are not returned)
- **Verified docs:** `https://docs.coingecko.com/reference/onchain-simple-price` (`https://docs.coingecko.com/demo/reference/onchain-simple-price`)
- **Why the onchain endpoint instead of `/simple/token_price/solana`?** `/simple/token_price/solana` covers only tokens officially listed in CoinGecko's main catalog. Most long-tail Solana memecoins and new DEX tokens are not listed there. The GeckoTerminal-backed `/onchain/simple/networks/solana/token_price/{addresses}` prices any Solana token with an active DEX pool in a single call and works on both Demo (`api.coingecko.com/api/v3`, `x-cg-demo-api-key`) and Pro (`pro-api.coingecko.com/api/v3`, `x-cg-pro-api-key`) plans.
- **Cache:** `CACHE_TTL_PRICES` (default `10` s). The address list is sorted and deduplicated to form the cache key.

**Query parameters (`CgPricesQuery`):**

| Parameter   | Required | Description                                                                           |
| ----------- | -------- | ------------------------------------------------------------------------------------- |
| `addresses` | Yes      | Comma-separated base58 Solana token mint addresses. Up to `30` (Demo) or `100` (Pro). |

**Example request:**

```http
GET /cg/prices?addresses=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm,DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
```

**Example response (`200 OK`, `CgPricesResponse`):**

```json
{
  "network": "solana",
  "prices": {
    "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm": {
      "priceUsd": "2.45",
      "h24VolumeUsd": "15000000",
      "h24PriceChangePercentage": "-3.2",
      "totalReserveInUsd": "8500000"
    }
  },
  "cached": false
}
```

---

### 3. `GET /cg/pools`

Returns top-pool data (liquidity `reserve_in_usd`, 24h volume, pool creation timestamp, price change, and CoinGecko listing ID) for Solana token mint addresses in a single batch call.

- **Upstream:** `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools&include_inactive_source=true`
- **Verified docs:** `https://docs.coingecko.com/reference/tokens-data-contract-addresses` (`https://docs.coingecko.com/demo/reference/tokens-data-contract-addresses`)
- **Why `tokens/multi?include=top_pools`?** `/tokens/{address}/pools` requires a separate API call per token. `tokens/multi/{addresses}?include=top_pools` returns both `coingecko_coin_id` and top-pool data (`reserve_in_usd`, `volume_usd.h24`, `pool_created_at`, `price_change_percentage`) for 30 (Demo) / 50 (Pro) tokens in one call, preserving the CoinGecko call budget.
- **7d trend note:** CoinGecko Onchain API pool attributes include only `m5`, `m15`, `m30`, `h1`, `h6`, and `h24` intervals; `priceChangePercentage.d7` always returns `null` on this endpoint. If 7-day change is needed, the pool OHLCV endpoint (`/onchain/networks/solana/pools/{pool_address}/ohlcv/day`) or `/coins/markets` for listed tokens must be added separately.
- **Image URL safety (`imageUrl`):** Only `https:` image URLs hosted on `coin-images.coingecko.com` or `assets.coingecko.com` are passed through; all others are returned as `null`.
- **Cache:** `CACHE_TTL_POOLS` (default `180` s).

**Query parameters (`CgPoolsQuery`):**

| Parameter   | Required | Description                                                                          |
| ----------- | -------- | ------------------------------------------------------------------------------------ |
| `addresses` | Yes      | Comma-separated base58 Solana token mint addresses. Up to `30` (Demo) or `50` (Pro). |

**Example request:**

```http
GET /cg/pools?addresses=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm
```

**Example response (`200 OK`, `CgPoolsResponse`):**

```json
{
  "network": "solana",
  "tokens": {
    "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm": {
      "address": "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
      "name": "dogwifhat",
      "symbol": "WIF",
      "decimals": 6,
      "imageUrl": "https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg",
      "coingeckoCoinId": "dogwifcoin",
      "priceUsd": "2.45",
      "totalReserveInUsd": "8500000",
      "volume24hUsd": "15000000",
      "topPools": [
        {
          "poolAddress": "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cN2bC",
          "name": "WIF / SOL",
          "dex": "raydium",
          "reserveInUsd": "4200000.5",
          "volume24hUsd": "9100000.25",
          "poolCreatedAt": "2023-11-20T12:00:00Z",
          "priceChangePercentage": {
            "m5": "0.1",
            "m15": "0.3",
            "m30": "-0.2",
            "h1": "1.1",
            "h6": "-2.5",
            "h24": "4.75",
            "d7": null
          }
        }
      ]
    }
  },
  "cached": false
}
```

---

### 4. `GET /cg/fiat`

Returns exchange rates for USDC (`usd-coin`) in the requested fiat currencies.

- **Upstream:** `GET /simple/price?ids=usd-coin&vs_currencies={vs}&include_last_updated_at=true`
- **Verified docs:** `https://docs.coingecko.com/reference/simple-price`
- **Cache:** `CACHE_TTL_FIAT` (default `300` s).

**Query parameters (`CgFiatQuery`):**

| Parameter | Required | Description                                                                                                                          |
| --------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `vs`      | No       | Comma-separated allowlisted fiat currency codes (`usd`, `eur`, `try`). Default: `usd,eur,try`. Other codes return `400 BAD_REQUEST`. |

**Example request:**

```http
GET /cg/fiat?vs=usd,eur,try
```

**Example response (`200 OK`, `CgFiatResponse`):**

```json
{
  "base": "usd-coin",
  "rates": {
    "eur": 0.92,
    "try": 35.5,
    "usd": 1
  },
  "lastUpdatedAt": 1733600000,
  "cached": false
}
```

---

### 5. `GET /jup/build`

Forwards raw swap instructions and quote details from the Jupiter Swap V2 `/build` endpoint. Only `ExactIn` is supported. `/order` and `/execute` are not implemented.

- **Upstream:** `GET https://api.jup.ag/swap/v2/build` (with `x-api-key` header)
- **Verified docs:** `https://developers.jup.ag/docs/api-reference/swap/build` and `https://developers.jup.ag/docs/swap/build`
- **Cache:** None (`Cache-Control: no-store`).
- **Rate limit:** In addition to the general per-IP limit, enforces `JUP_RATE_LIMIT_PER_MIN` (default `60` req/min/IP).

**Query parameters (`JupBuildQuery`):**

| Parameter     | Required | Description                                                                                                      |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `taker`       | Yes      | Base58 public address of the wallet initiating the swap.                                                         |
| `inputMint`   | Yes      | Mint address of the token to spend (base58; cannot equal `outputMint`).                                          |
| `outputMint`  | Yes      | Mainnet USDC only (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`). Other mints return `400 BAD_REQUEST`.        |
| `amount`      | Yes      | Input amount to spend (base units, positive integer string, max `u64` = `18446744073709551615`).                 |
| `slippageBps` | No       | Slippage tolerance integer in basis points (`0..500`). `"rtse"` and values above `500` return `400 BAD_REQUEST`. |
| `maxAccounts` | No       | Maximum accounts for the route; only the app's size-ladder values (`20`, `30`, `40`, `64`).                      |

**Example request:**

```http
GET /jup/build?taker=GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ&inputMint=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000&slippageBps=100&maxAccounts=64
```

**Example response (`200 OK`, `JupBuildResponse`):**

```json
{
  "inputMint": "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  "outputMint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "inAmount": "1000000",
  "outAmount": "2450000",
  "otherAmountThreshold": "2425500",
  "swapMode": "ExactIn",
  "slippageBps": 100,
  "priceImpactPct": "0.0004",
  "routePlan": [],
  "computeBudgetInstructions": [],
  "setupInstructions": [],
  "swapInstruction": {
    "programId": "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    "accounts": [],
    "data": "AAAA"
  },
  "cleanupInstruction": null,
  "otherInstructions": [],
  "tipInstruction": null,
  "addressesByLookupTableAddress": {},
  "transactionVersion": 0,
  "blockhashWithMetadata": {
    "blockhash": [1, 2, 3],
    "lastValidBlockHeight": 123456
  }
}
```

---

### 6. `POST /rpc`

Forwards only allowlisted Solana JSON-RPC 2.0 methods to `SOLANA_RPC_URL`.

- **Upstream:** `POST {SOLANA_RPC_URL}`
- **Cache:** None (`Cache-Control: no-store`).
- **Body size limit:** Max `64 KB` (`65536` bytes). Exceeding it returns `413 PAYLOAD_TOO_LARGE`.
- **Batch support:** Disabled. JSON-RPC batch arrays are rejected with `400 BAD_REQUEST`; only single JSON-RPC 2.0 objects are accepted.
- **Parameter validation:** Parameter shapes and upper bounds are validated per allowlisted method; invalid parameters return `400 BAD_REQUEST`:
  - `getBalance`: `[address, { commitment?, minContextSlot? }?]`
  - `getBlockHeight` / `getLatestBlockhash`: `[{ commitment?, minContextSlot? }?]` (or empty)
  - `getTokenAccountsByOwner`: `[owner, filter, { commitment?, encoding?, minContextSlot? }?]` — `filter` may only be `{ programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }` or `{ mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }`.
  - `simulateTransaction`: `[txBase64 (<= 4096 chars), { commitment?, encoding: "base64"?, sigVerify?, replaceRecentBlockhash?, innerInstructions?, minContextSlot? }?]` (`accounts` etc. are not supported)
  - `sendTransaction`: `[signedTxBase64 (<= 4096 chars), { encoding: "base64"?, skipPreflight?, preflightCommitment?, maxRetries (0..5)?, minContextSlot? }?]`
  - `getSignaturesForAddress`: `[address, { limit (required, 1..20), commitment?, before?, until?, minContextSlot? }]`
  - `getTransaction`: `[signature, { commitment?, encoding?, maxSupportedTransactionVersion: 0? }?]`
  - `getSignatureStatuses`: `[[signature, ...] (1..10 signatures), { searchTransactionHistory? }?]`
  - `getMultipleAccounts`: `[[address, ...] (1..10 addresses), { commitment?, encoding?, dataSlice?, minContextSlot? }?]` (for ALT accounts)

**Allowed methods (`ALLOWED_RPC_METHODS`):**

- `getBalance`
- `getBlockHeight`
- `getTokenAccountsByOwner`
- `getLatestBlockhash`
- `simulateTransaction`
- `sendTransaction`
- `getSignaturesForAddress`
- `getTransaction`
- `getMultipleAccounts` (including ALT accounts, up to 10 keys)
- `getSignatureStatuses`

**Example request (`RpcRequestBody`):**

```http
POST /rpc
Content-Type: application/json

{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "getBalance",
  "params": ["GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ"]
}
```

**Example response (`200 OK`, `RpcResponseBody`):**

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "context": { "slot": 300000000 },
    "value": 150000000
  }
}
```

**Disallowed method response (`403 Forbidden`):**

```json
{
  "error": {
    "code": "RPC_METHOD_FORBIDDEN",
    "message": "RPC method not allowed: getProgramAccounts"
  }
}
```

---

### 7. Public store and wallet identity endpoints (exempt from rate limiting)

Static/public endpoints served for the Solana dApp Store listing, Mobile Wallet Adapter (MWA) identity verification, and Android App Links. They require no upstream keys and are exempt from rate limiting.

| Endpoint                           | `Content-Type`             | Description                                                                                                                                                  |
| ---------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /`                            | `text/html; charset=UTF-8` | Short tailpay landing page (with links to `/privacy`, `/terms`, and GitHub).                                                                                 |
| `GET /privacy`                     | `text/html; charset=UTF-8` | Mobile-friendly privacy policy page (generated from the same source as root `PRIVACY.md`).                                                                   |
| `GET /terms`                       | `text/html; charset=UTF-8` | Mobile-friendly terms of use page (generated from the same source as root `TERMS.md`).                                                                       |
| `GET /icon.png`                    | `image/png`                | 512×512 tailpay app icon used in the MWA wallet approval screen and browser favicon.                                                                         |
| `GET /.well-known/assetlinks.json` | `application/json`         | Android Digital Asset Links statement for `com.gtublockchain.tailpay` (with `delegate_permission/common.handle_all_urls` and `ANDROID_RELEASE_CERT_SHA256`). |
