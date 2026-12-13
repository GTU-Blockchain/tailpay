# Proxy API Sözleşmesi

tailpay mobil uygulaması ile proxy sunucusu arasındaki HTTP sözleşmesi.
Bu belgedeki tüm istek/yanıt tipleri [`proxy/src/contract.ts`](../proxy/src/contract.ts) ile bire bir aynıdır; birini değiştirirsen diğerini birlikte güncelle.

## Genel kurallar

- **Taban adres (yerel):** `http://localhost:8787` (Android emülatör: `http://10.0.2.2:8787`).
- **Anahtar güvenliği:** Mobil uygulama hiçbir API key göndermez. Proxy, CoinGecko, Jupiter ve Solana RPC anahtarlarını yalnızca sunucu ortam değişkenlerinden okur; istemciden gelen başlıkları (`Authorization`, `Cookie`, vb.) üst servislere **asla** iletmez.
- **Eksik anahtar davranışı:** Bir üst servisin anahtarı tanımlı değilse sunucu yine de başlar; yalnızca o üst servise ihtiyaç duyan uçlar `503 UPSTREAM_NOT_CONFIGURED` döner.
- **Zaman aşımı:** Tüm üst servis istekleri varsayılan **8 saniye** (`UPSTREAM_TIMEOUT_MS=8000`) zaman aşımına sahiptir; aşılırsa `504 UPSTREAM_TIMEOUT` döner.
- **Hız sınırı:** `/cg/*`, `/jup/*` ve `/rpc` uçlarında IP başına dakikalık genel sınır uygulanır (`RATE_LIMIT_PER_MIN`, varsayılan `60`); `/jup/*` uçlarında ayrıca ayarlanabilir ayrı bir IP başına sınır (`JUP_RATE_LIMIT_PER_MIN`, varsayılan `60`; Vercel ortam değişkeniyle düşürülebilir) uygulanır. Yanıtlarda `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` başlıkları bulunur; aşımda `429 RATE_LIMITED` ve `Retry-After` döner. `/health` ve herkese açık sayfa/kimlik uçları (`/`, `/privacy`, `/terms`, `/icon.png`, `/.well-known/assetlinks.json`) hız sınırından muaftır. **Not:** Bellek içi hız sınırlayıcı sunucu örneği (**per-instance**) başınadır (Vercel sunucusuz örnekleri arasında durum paylaşılmaz ve soğuk başlangıçta sıfırlanır); küresel uç (edge) koruması için Vercel kontrol panelinden **Vercel Firewall** hız sınırı kuralları eklenebilir.
- **Güvenlik başlıkları:** Tüm yanıtlar `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` ve `X-Frame-Options: DENY` başlıklarını içerir. HTML sayfaları (`/`, `/privacy`, `/terms`) ayrıca katı bir `Content-Security-Policy` başlığı döner (`default-src 'none'`, sayfadaki satır içi `<script>` blokları için SHA-256 hash veya `'none'`, satır içi stiller ve Google Fonts, `'self'` + `raw.githubusercontent.com` görselleri, `frame-ancestors 'none'`).
- **CORS:** `ALLOWED_ORIGINS` (virgülle ayrılmış) ile yönetilir. Boş bırakıldığında tarayıcı kaynakları yansıtılmaz (yerel mobil/emülatör istekleri etkilenmez).
- **Önbellek:** Yalnızca CoinGecko uçları bellek içi TTL önbellekle çalışır ve `X-Cache: HIT | MISS` başlığı döndürür. `/jup/build` ve `/rpc` **asla** önbelleklenmez (`Cache-Control: no-store`).

---

## Hata biçimi

Tüm `4xx` ve `5xx` proxy hataları aşağıdaki JSON biçiminde döner (`ApiErrorResponse`):

```json
{
  "error": {
    "code": "BAD_REQUEST",
    "message": "addresses query parameter is required"
  }
}
```

| HTTP | `error.code` | Açıklama |
|---|---|---|
| `400` | `BAD_REQUEST` | Eksik veya geçersiz sorgu/gövde parametresi (ör. geçersiz base58 adres, `ExactOut`, limit aşımı). |
| `400` | `INVALID_JSON` | `/rpc` istek gövdesi geçerli JSON değil. |
| `400` | `UPSTREAM_BAD_REQUEST` | Üst servis isteği `400` ile reddetti (ör. Jupiter `"No routes found"`). |
| `403` | `RPC_METHOD_FORBIDDEN` | `/rpc` çağrısında izin listesinde olmayan bir JSON-RPC metodu istendi. |
| `404` | `NOT_FOUND` | Tanımlı olmayan uç (ör. `/jup/order` bilerek kapalıdır). |
| `413` | `PAYLOAD_TOO_LARGE` | `/rpc` istek gövdesi azami `64 KB` (`65536` bayt) boyut sınırını aştı. |
| `429` | `RATE_LIMITED` | İstemci IP'si proxy hız sınırını aştı. |
| `429` | `UPSTREAM_RATE_LIMITED` | Üst servis hız sınırına takıldı. |
| `500` | `INTERNAL_ERROR` | Beklenmeyen proxy hatası. |
| `502` | `UPSTREAM_ERROR` | Üst servis erişilemiyor, kimlik doğrulaması başarısız ya da `5xx` döndü. |
| `503` | `UPSTREAM_NOT_CONFIGURED` | İlgili üst servisin ortam değişkeni (`COINGECKO_API_KEY`, `JUPITER_API_KEY` veya `SOLANA_RPC_URL`) ayarlı değil. |
| `504` | `UPSTREAM_TIMEOUT` | Üst servis 8 saniye içinde yanıt vermedi. |

---

## Uçlar

### 1. `GET /health`

Sunucunun ayakta olduğunu ve hangi üst servislerin yapılandırıldığını döndürür. Anahtar değerlerini ya da RPC URL'sini asla göstermez.

**Örnek yanıt (`200 OK`):**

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

Solana SPL token mint adresleri için toplu anlık USD fiyatı ve temel onchain piyasa verilerini getirir.

- **Üst servis:** `GET /onchain/simple/networks/solana/token_price/{addresses}?include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true` (etkin olmayan havuzlardan bayat fiyat dönmemesi için `include_inactive_source` gönderilmez)
- **Doğrulanan doküman:** `https://docs.coingecko.com/reference/onchain-simple-price` (`https://docs.coingecko.com/demo/reference/onchain-simple-price`)
- **Neden `/simple/token_price/solana` yerine onchain ucu?** `/simple/token_price/solana` yalnızca CoinGecko ana dizininde resmi olarak listelenmiş token'ları kapsar. Long-tail Solana memecoin ve yeni DEX token'larının çoğu ana dizinde listeli değildir. GeckoTerminal destekli `/onchain/simple/networks/solana/token_price/{addresses}` ise aktif DEX havuzu olan tüm Solana token'larını tek çağrıda fiyatlar ve hem Demo (`api.coingecko.com/api/v3`, `x-cg-demo-api-key`) hem Pro (`pro-api.coingecko.com/api/v3`, `x-cg-pro-api-key`) planında çalışır.
- **Önbellek:** `CACHE_TTL_PRICES` (varsayılan `10` sn). Adres listesi sıralanıp tekilleştirilerek önbellek anahtarı oluşturulur.

**Sorgu parametreleri (`CgPricesQuery`):**

| Parametre | Zorunlu | Açıklama |
|---|---|---|
| `addresses` | Evet | Virgülle ayrılmış base58 Solana token mint adresleri. En fazla `30` (Demo) veya `100` (Pro). |

**Örnek istek:**

```http
GET /cg/prices?addresses=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm,DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
```

**Örnek yanıt (`200 OK`, `CgPricesResponse`):**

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

Solana token mint adresleri için en likit havuz verilerini (likidite `reserve_in_usd`, 24s hacim, havuz oluşturulma tarihi, fiyat değişimi ve CoinGecko listelenme ID'si) tek toplu çağrıda döndürür.

- **Üst servis:** `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools&include_inactive_source=true`
- **Doğrulanan doküman:** `https://docs.coingecko.com/reference/tokens-data-contract-addresses` (`https://docs.coingecko.com/demo/reference/tokens-data-contract-addresses`)
- **Neden `tokens/multi?include=top_pools`?** `/tokens/{address}/pools` her token için ayrı bir API çağrısı gerektirir. `tokens/multi/{addresses}?include=top_pools` ise tek çağrıda 30 (Demo) / 50 (Pro) token'ın hem `coingecko_coin_id` bilgisini hem de en likit havuzunun (`reserve_in_usd`, `volume_usd.h24`, `pool_created_at`, `price_change_percentage`) verilerini döndürerek CoinGecko çağrı bütçesini korur.
- **7g trend notu:** CoinGecko Onchain API havuz öznitelikleri yalnızca `m5`, `m15`, `m30`, `h1`, `h6`, `h24` aralıklarını içerir; bu uçta `priceChangePercentage.d7` her zaman `null` döner. 7 günlük değişim gerekirse havuz OHLCV ucu (`/onchain/networks/solana/pools/{pool_address}/ohlcv/day`) veya listeli token'lar için `/coins/markets` ayrıca eklenmelidir.
- **Görsel URL güvenliği (`imageUrl`):** Yalnızca `https:` protokolüne sahip ve `coin-images.coingecko.com` veya `assets.coingecko.com` ana bilgisayarından gelen görsel URL'leri geçirilir; diğerleri `null` olarak döndürülür.
- **Önbellek:** `CACHE_TTL_POOLS` (varsayılan `180` sn).

**Sorgu parametreleri (`CgPoolsQuery`):**

| Parametre | Zorunlu | Açıklama |
|---|---|---|
| `addresses` | Evet | Virgülle ayrılmış base58 Solana token mint adresleri. En fazla `30` (Demo) veya `50` (Pro). |

**Örnek istek:**

```http
GET /cg/pools?addresses=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm
```

**Örnek yanıt (`200 OK`, `CgPoolsResponse`):**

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

USDC (`usd-coin`) için istenen fiat para birimlerindeki kurları döndürür.

- **Üst servis:** `GET /simple/price?ids=usd-coin&vs_currencies={vs}&include_last_updated_at=true`
- **Doğrulanan doküman:** `https://docs.coingecko.com/reference/simple-price`
- **Önbellek:** `CACHE_TTL_FIAT` (varsayılan `300` sn).

**Sorgu parametreleri (`CgFiatQuery`):**

| Parametre | Zorunlu | Açıklama |
|---|---|---|
| `vs` | Hayır | Virgülle ayrılmış izinli fiat para birimi kodları (`usd`, `eur`, `try`). Varsayılan: `usd,eur,try`. İzin listesi dışındaki kodlar `400 BAD_REQUEST` ile reddedilir. |

**Örnek istek:**

```http
GET /cg/fiat?vs=usd,eur,try
```

**Örnek yanıt (`200 OK`, `CgFiatResponse`):**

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

Jupiter Swap V2 `/build` ucundan ham swap talimatlarını ve teklif bilgilerini iletir. Yalnızca `ExactIn` desteklenir. `/order` ve `/execute` uçları uygulanmaz.

- **Üst servis:** `GET https://api.jup.ag/swap/v2/build` (`x-api-key` başlığı ile)
- **Doğrulanan doküman:** `https://developers.jup.ag/docs/api-reference/swap/build` ve `https://developers.jup.ag/docs/swap/build`
- **Önbellek:** Yok (`Cache-Control: no-store`).
- **Hız sınırı:** Genel IP sınırına ek olarak `JUP_RATE_LIMIT_PER_MIN` (varsayılan `60` istek/dk/IP) uygulanır.

**Sorgu parametreleri (`JupBuildQuery`):**

| Parametre | Zorunlu | Açıklama |
|---|---|---|
| `taker` | Evet | Swap'ı başlatan cüzdanın base58 açık adresi. |
| `inputMint` | Evet | Harcanacak token mint adresi (base58, `outputMint` ile aynı olamaz). |
| `outputMint` | Evet | Yalnızca mainnet USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`). Diğer mint'ler `400 BAD_REQUEST` döner. |
| `amount` | Evet | Harcanacak miktar (en küçük birim, pozitif tam sayı string, azami `u64` = `18446744073709551615`). |
| `slippageBps` | Hayır | Kayma toleransı baz puan tam sayısı (`0..500`). `"rtse"` ve `500` üstü değerler `400 BAD_REQUEST` döner. |
| `maxAccounts` | Hayır | Rota için en fazla hesap sayısı; yalnızca uygulamanın boyut merdiveni değerleri (`20`, `30`, `40`, `64`). |

**Örnek istek:**

```http
GET /jup/build?taker=GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ&inputMint=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000&slippageBps=100&maxAccounts=64
```

**Örnek yanıt (`200 OK`, `JupBuildResponse`):**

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

Yalnızca izin listesindeki Solana JSON-RPC 2.0 metotlarını `SOLANA_RPC_URL` adresine iletir.

- **Üst servis:** `POST {SOLANA_RPC_URL}`
- **Önbellek:** Yok (`Cache-Control: no-store`).
- **Gövde boyut sınırı:** En fazla `64 KB` (`65536` bayt). Aşımda `413 PAYLOAD_TOO_LARGE` döner.
- **Batch desteği:** Kapalı. JSON-RPC batch dizileri `400 BAD_REQUEST` ile reddedilir; yalnızca tekil JSON-RPC 2.0 nesneleri kabul edilir.
- **Parametre doğrulaması:** Her izinli metot için parametre biçimi ve üst sınırlar doğrulanır; geçersiz parametreler `400 BAD_REQUEST` döner:
  - `getBalance`: `[address, { commitment?, minContextSlot? }?]`
  - `getBlockHeight` / `getLatestBlockhash`: `[{ commitment?, minContextSlot? }?]` (veya boş)
  - `getTokenAccountsByOwner`: `[owner, filter, { commitment?, encoding?, minContextSlot? }?]` — `filter` yalnızca `{ programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }` veya `{ mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }` olabilir.
  - `simulateTransaction`: `[txBase64 (<= 4096 karakter), { commitment?, encoding: "base64"?, sigVerify?, replaceRecentBlockhash?, innerInstructions?, minContextSlot? }?]` (`accounts` vb. desteklenmez)
  - `sendTransaction`: `[signedTxBase64 (<= 4096 karakter), { encoding: "base64"?, skipPreflight?, preflightCommitment?, maxRetries (0..5)?, minContextSlot? }?]`
  - `getSignaturesForAddress`: `[address, { limit (zorunlu, 1..20), commitment?, before?, until?, minContextSlot? }]`
  - `getTransaction`: `[signature, { commitment?, encoding?, maxSupportedTransactionVersion: 0? }?]`
  - `getSignatureStatuses`: `[[signature, ...] (1..10 imza), { searchTransactionHistory? }?]`
  - `getMultipleAccounts`: `[[address, ...] (1..10 adres), { commitment?, encoding?, dataSlice?, minContextSlot? }?]` (ALT hesapları için)

**İzin verilen metotlar (`ALLOWED_RPC_METHODS`):**

- `getBalance`
- `getBlockHeight`
- `getTokenAccountsByOwner`
- `getLatestBlockhash`
- `simulateTransaction`
- `sendTransaction`
- `getSignaturesForAddress`
- `getTransaction`
- `getMultipleAccounts` (ALT hesapları dahil, en fazla 10 anahtar)
- `getSignatureStatuses`

**Örnek istek (`RpcRequestBody`):**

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

**Örnek yanıt (`200 OK`, `RpcResponseBody`):**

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

**İzin dışı metot yanıtı (`403 Forbidden`):**

```json
{
  "error": {
    "code": "RPC_METHOD_FORBIDDEN",
    "message": "RPC method not allowed: getProgramAccounts"
  }
}
```

---

### 7. Herkese açık mağaza ve cüzdan kimliği uçları (hız sınırından muaf)

Solana dApp Store listelemesi, Mobile Wallet Adapter (MWA) kimlik doğrulaması ve Android App Links için sunulan statik/kamusal uçlardır. Hiçbir üst servis anahtarı gerektirmez ve hız sınırından muaftır.

| Uç | `Content-Type` | Açıklama |
|---|---|---|
| `GET /` | `text/html; charset=UTF-8` | Kısa tailpay tanıtım sayfası (`/privacy`, `/terms` ve GitHub bağlantılarıyla). |
| `GET /privacy` | `text/html; charset=UTF-8` | Mobil uyumlu gizlilik politikası sayfası (kök dizindeki `PRIVACY.md` ile aynı kaynaktan üretilir). |
| `GET /terms` | `text/html; charset=UTF-8` | Mobil uyumlu kullanım koşulları sayfası (kök dizindeki `TERMS.md` ile aynı kaynaktan üretilir). |
| `GET /icon.png` | `image/png` | MWA cüzdan onay ekranında ve sekme simgesinde kullanılan 512×512 tailpay uygulama ikonu. |
| `GET /.well-known/assetlinks.json` | `application/json` | `com.gtublockchain.tailpay` için Android Digital Asset Links bildirimi (`delegate_permission/common.handle_all_urls` ilişkisi ve `ANDROID_RELEASE_CERT_SHA256` sabitiyle). |
