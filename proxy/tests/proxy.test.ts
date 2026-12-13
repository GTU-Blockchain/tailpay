import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/create-app.js'
import { loadConfig } from '../src/config.js'
import {
  ALLOWED_RPC_METHODS,
  type ApiErrorResponse,
  type CgFiatResponse,
  type CgPoolsResponse,
  type CgPricesResponse,
  type HealthResponse,
  type JupBuildResponse,
} from '../src/contract.js'
import { createLocalClientIpResolver, defaultClientIpResolver } from '../src/rate-limit.js'
import { MAX_RPC_BODY_BYTES } from '../src/routes/rpc.js'
import { CLASSIC_SPL_PROGRAM_ID, MAX_U64, USDC_MAINNET_MINT } from '../src/validation.js'

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const JUP_MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const WSOL_MINT = 'So11111111111111111111111111111111111111112'
const SPL_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const USDC_MINT = USDC_MAINNET_MINT
const TAKER_PUBKEY = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const SAMPLE_SIGNATURE = '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW'
const SAMPLE_TX_BASE64 = Buffer.alloc(1232, 0x42).toString('base64')

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('tailpay proxy', () => {
  describe('GET /health and missing key 503 behavior', () => {
    it('starts cleanly with no keys, reports readiness on /health, and returns 503 on unconfigured routes', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({})
      const app = createApp(config, { fetchFn })

      const healthRes = await app.request('/health')
      expect(healthRes.status).toBe(200)
      const healthBody = (await healthRes.json()) as HealthResponse
      expect(healthBody.status).toBe('ok')
      expect(healthBody.services).toEqual({
        coingecko: false,
        jupiter: false,
        rpc: false,
      })

      const cgPricesRes = await app.request(`/cg/prices?addresses=${WIF_MINT}`)
      expect(cgPricesRes.status).toBe(503)
      const cgPricesErr = (await cgPricesRes.json()) as ApiErrorResponse
      expect(cgPricesErr.error.code).toBe('UPSTREAM_NOT_CONFIGURED')
      expect(cgPricesErr.error.message).toContain('COINGECKO_API_KEY')

      const cgPoolsRes = await app.request(`/cg/pools?addresses=${WIF_MINT}`)
      expect(cgPoolsRes.status).toBe(503)

      const cgFiatRes = await app.request('/cg/fiat?vs=usd,eur,try')
      expect(cgFiatRes.status).toBe(503)

      const jupRes = await app.request(
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000000`,
      )
      expect(jupRes.status).toBe(503)
      const jupErr = (await jupRes.json()) as ApiErrorResponse
      expect(jupErr.error.code).toBe('UPSTREAM_NOT_CONFIGURED')
      expect(jupErr.error.message).toContain('JUPITER_API_KEY')

      const rpcRes = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY] }),
      })
      expect(rpcRes.status).toBe(503)
      const rpcErr = (await rpcRes.json()) as ApiErrorResponse
      expect(rpcErr.error.code).toBe('UPSTREAM_NOT_CONFIGURED')
      expect(rpcErr.error.message).toContain('SOLANA_RPC_URL')

      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('only returns 503 for the missing upstream while configured upstreams succeed', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          'usd-coin': { usd: 1, eur: 0.92, try: 35.4, last_updated_at: 1733600000 },
        }),
      )

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-cg-key',
      })
      const app = createApp(config, { fetchFn })

      const cgRes = await app.request('/cg/fiat?vs=usd,eur,try')
      expect(cgRes.status).toBe(200)

      const rpcRes = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY] }),
      })
      expect(rpcRes.status).toBe(503)
    })
  })

  describe('CoinGecko routes, TTL caching, stale-price prevention, and imageUrl sanitization', () => {
    it('forwards /cg/prices without include_inactive_source, strips client headers, caches normalized keys, and expires by TTL', async () => {
      let currentTime = 1_000_000
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () =>
        jsonResponse({
          data: {
            id: 'req-1',
            type: 'simple_token_price',
            attributes: {
              token_prices: {
                [WIF_MINT]: '2.45',
                [BONK_MINT]: '0.000031',
              },
              h24_volume_usd: {
                [WIF_MINT]: '15000000',
                [BONK_MINT]: '42000000',
              },
              h24_price_change_percentage: {
                [WIF_MINT]: '-3.2',
                [BONK_MINT]: '5.1',
              },
              total_reserve_in_usd: {
                [WIF_MINT]: '8500000',
                [BONK_MINT]: '19000000',
              },
            },
          },
        }),
      )

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-demo-key',
        COINGECKO_KEY_TYPE: 'demo',
        CACHE_TTL_PRICES: '10',
      })
      const app = createApp(config, { fetchFn, now: () => currentTime })

      // First request -> cache MISS
      const res1 = await app.request(`/cg/prices?addresses=${WIF_MINT},${BONK_MINT}`, {
        headers: {
          Authorization: 'Bearer should-not-forward',
          Cookie: 'session=secret',
          'X-Client-Header': 'drop-me',
        },
      })
      expect(res1.status).toBe(200)
      expect(res1.headers.get('X-Cache')).toBe('MISS')
      const body1 = (await res1.json()) as CgPricesResponse
      expect(body1.cached).toBe(false)
      expect(body1.network).toBe('solana')
      expect(body1.prices[WIF_MINT]?.priceUsd).toBe('2.45')
      expect(body1.prices[BONK_MINT]?.h24PriceChangePercentage).toBe('5.1')

      // Verify upstream call URL, absence of include_inactive_source, and sanitized headers
      expect(fetchFn).toHaveBeenCalledTimes(1)
      const [calledUrl, calledInit] = fetchFn.mock.calls[0] ?? []
      const parsedUrl = new URL(String(calledUrl))
      expect(parsedUrl.origin + parsedUrl.pathname).toBe(
        `https://api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/${BONK_MINT},${WIF_MINT}`,
      )
      expect(parsedUrl.searchParams.get('include_24hr_vol')).toBe('true')
      expect(parsedUrl.searchParams.get('include_24hr_price_change')).toBe('true')
      expect(parsedUrl.searchParams.get('include_total_reserve_in_usd')).toBe('true')
      expect(parsedUrl.searchParams.has('include_inactive_source')).toBe(false)
      expect(calledInit?.headers).toEqual({
        Accept: 'application/json',
        'x-cg-demo-api-key': 'test-demo-key',
      })

      // Reversed order within TTL -> cache HIT, no extra upstream fetch
      currentTime += 5_000
      const res2 = await app.request(`/cg/prices?addresses=${BONK_MINT},${WIF_MINT}`)
      expect(res2.status).toBe(200)
      expect(res2.headers.get('X-Cache')).toBe('HIT')
      const body2 = (await res2.json()) as CgPricesResponse
      expect(body2.cached).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(1)

      // Advance past TTL -> cache MISS again
      currentTime += 6_000
      const res3 = await app.request(`/cg/prices?addresses=${WIF_MINT},${BONK_MINT}`)
      expect(res3.status).toBe(200)
      expect(res3.headers.get('X-Cache')).toBe('MISS')
      expect(fetchFn).toHaveBeenCalledTimes(2)
    })

    it('rejects invalid addresses / path traversal attempts on /cg/prices', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ COINGECKO_API_KEY: 'test-key' })
      const app = createApp(config, { fetchFn })

      const res = await app.request('/cg/prices?addresses=../../ping')
      expect(res.status).toBe(400)
      const err = (await res.json()) as ApiErrorResponse
      expect(err.error.code).toBe('BAD_REQUEST')
      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('forwards /cg/pools using onchain tokens/multi?include=top_pools, resolves top pool data, and filters imageUrl hosts', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: `solana_${WIF_MINT}`,
              type: 'token',
              attributes: {
                address: WIF_MINT,
                name: 'dogwifhat',
                symbol: 'WIF',
                decimals: 6,
                image_url: 'https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg',
                coingecko_coin_id: 'dogwifcoin',
                price_usd: '2.45',
                total_reserve_in_usd: '8500000',
                volume_usd: { h24: '15000000' },
              },
              relationships: {
                top_pools: {
                  data: [{ id: 'solana_PoolAddr111111111111111111111111111111111', type: 'pool' }],
                },
              },
            },
            {
              id: `solana_${BONK_MINT}`,
              type: 'token',
              attributes: {
                address: BONK_MINT,
                name: 'Bonk',
                symbol: 'BONK',
                decimals: 5,
                image_url: 'https://assets.coingecko.com/coins/images/28600/large/bonk.jpg',
                coingecko_coin_id: 'bonk',
                price_usd: '0.000031',
                total_reserve_in_usd: '19000000',
                volume_usd: { h24: '42000000' },
              },
            },
          ],
          included: [
            {
              id: 'solana_PoolAddr111111111111111111111111111111111',
              type: 'pool',
              attributes: {
                address: 'PoolAddr111111111111111111111111111111111',
                name: 'WIF / SOL',
                pool_created_at: '2023-11-20T12:00:00Z',
                reserve_in_usd: '4200000.5',
                volume_usd: { h24: '9100000.25' },
                price_change_percentage: {
                  m5: '0.1',
                  m15: '0.3',
                  m30: '-0.2',
                  h1: '1.1',
                  h6: '-2.5',
                  h24: '4.75',
                },
              },
              relationships: {
                dex: { data: { id: 'raydium' } },
              },
            },
          ],
        }),
      )

      const config = loadConfig({
        COINGECKO_KEY_TYPE: 'pro',
        COINGECKO_API_KEY: 'test-pro-key',
      })
      const app = createApp(config, { fetchFn })

      const res = await app.request(`/cg/pools?addresses=${WIF_MINT},${BONK_MINT}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('X-Cache')).toBe('MISS')

      const body = (await res.json()) as CgPoolsResponse
      expect(body.cached).toBe(false)
      expect(body.tokens[WIF_MINT]?.coingeckoCoinId).toBe('dogwifcoin')
      expect(body.tokens[WIF_MINT]?.imageUrl).toBe(
        'https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg',
      )
      expect(body.tokens[BONK_MINT]?.imageUrl).toBe('https://assets.coingecko.com/coins/images/28600/large/bonk.jpg')
      expect(body.tokens[WIF_MINT]?.topPools).toHaveLength(1)
      expect(body.tokens[WIF_MINT]?.topPools[0]).toEqual({
        poolAddress: 'PoolAddr111111111111111111111111111111111',
        name: 'WIF / SOL',
        dex: 'raydium',
        reserveInUsd: '4200000.5',
        volume24hUsd: '9100000.25',
        poolCreatedAt: '2023-11-20T12:00:00Z',
        priceChangePercentage: {
          m5: '0.1',
          m15: '0.3',
          m30: '-0.2',
          h1: '1.1',
          h6: '-2.5',
          h24: '4.75',
          d7: null,
        },
      })

      const [calledUrl, calledInit] = fetchFn.mock.calls[0] ?? []
      expect(String(calledUrl)).toBe(
        `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${BONK_MINT},${WIF_MINT}?include=top_pools&include_inactive_source=true`,
      )
      expect(calledInit?.headers).toEqual({
        Accept: 'application/json',
        'x-cg-pro-api-key': 'test-pro-key',
      })

      // Cache HIT
      const res2 = await app.request(`/cg/pools?addresses=${WIF_MINT},${BONK_MINT}`)
      expect(res2.status).toBe(200)
      expect(res2.headers.get('X-Cache')).toBe('HIT')
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it('strips non-CoinGecko, non-HTTPS, credentialed, and malformed image_url values to null on /cg/pools', async () => {
      const badUrls = [
        'http://coin-images.coingecko.com/coins/images/1/large/http.png',
        'https://example.com/evil.png',
        'https://coin-images.coingecko.com.evil.com/x.png',
        'https://user@coin-images.coingecko.com/x.png',
        'https://coin-images.coingecko.com:8443/x.png',
        'javascript:alert(1)',
        'data:image/png;base64,AAAA',
        'missing.png',
      ]

      const config = loadConfig({ COINGECKO_API_KEY: 'test-key' })

      for (const badUrl of badUrls) {
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
          jsonResponse({
            data: [
              {
                id: `solana_${WIF_MINT}`,
                type: 'token',
                attributes: {
                  address: WIF_MINT,
                  name: 'Test',
                  symbol: 'TST',
                  decimals: 6,
                  image_url: badUrl,
                },
              },
            ],
          }),
        )
        const app = createApp(config, { fetchFn })
        const res = await app.request(`/cg/pools?addresses=${WIF_MINT}`)
        expect(res.status).toBe(200)
        const body = (await res.json()) as CgPoolsResponse
        expect(body.tokens[WIF_MINT]?.imageUrl, `expected "${badUrl}" to be stripped to null`).toBeNull()
      }
    })

    it('forwards /cg/fiat for allowlisted currencies (usd, eur, try) and rejects unsupported codes', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          'usd-coin': {
            usd: 1.0,
            eur: 0.92,
            try: 35.5,
            last_updated_at: 1733600000,
          },
        }),
      )

      const config = loadConfig({ COINGECKO_API_KEY: 'test-cg-key' })
      const app = createApp(config, { fetchFn })

      const res1 = await app.request('/cg/fiat?vs=usd,eur,try')
      expect(res1.status).toBe(200)
      const body1 = (await res1.json()) as CgFiatResponse
      expect(body1).toEqual({
        base: 'usd-coin',
        rates: { eur: 0.92, try: 35.5, usd: 1.0 },
        lastUpdatedAt: 1733600000,
        cached: false,
      })

      const res2 = await app.request('/cg/fiat?vs=TRY,EUR,USD')
      expect(res2.status).toBe(200)
      const body2 = (await res2.json()) as CgFiatResponse
      expect(body2.cached).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(1)

      for (const badVs of ['btc', 'usd,gbp', 'jpy', 'sol']) {
        const badRes = await app.request(`/cg/fiat?vs=${badVs}`)
        expect(badRes.status, `vs=${badVs} should be rejected`).toBe(400)
        const err = (await badRes.json()) as ApiErrorResponse
        expect(err.error.code).toBe('BAD_REQUEST')
      }
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })
  })

  describe('Jupiter GET /jup/build', () => {
    const sampleBuildResponse: JupBuildResponse = {
      inputMint: WIF_MINT,
      outputMint: USDC_MINT,
      inAmount: '1000000',
      outAmount: '2450000',
      otherAmountThreshold: '2425500',
      swapMode: 'ExactIn',
      slippageBps: 100,
      priceImpactPct: '0.0004',
      routePlan: [],
      computeBudgetInstructions: [],
      setupInstructions: [],
      swapInstruction: {
        programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
        accounts: [],
        data: 'AAAA',
      },
      cleanupInstruction: null,
      otherInstructions: [],
      tipInstruction: null,
      addressesByLookupTableAddress: {},
      transactionVersion: 0,
      blockhashWithMetadata: {
        blockhash: [1, 2, 3],
        lastValidBlockHeight: 123456,
      },
    }

    it('forwards allowlisted params for all app maxAccounts ladder steps with x-api-key and never caches', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(sampleBuildResponse))

      const config = loadConfig({ JUPITER_API_KEY: 'test-jup-key' })
      const app = createApp(config, { fetchFn })

      for (const step of ['64', '40', '30', '20']) {
        const query = `taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000000&slippageBps=100&maxAccounts=${step}&ignoredParam=foo`
        const res = await app.request(`/jup/build?${query}`)
        expect(res.status, `maxAccounts=${step} should succeed`).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe('no-store')
      }

      // Max u64 amount and max slippageBps (500) succeed
      const boundaryRes = await app.request(
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${BONK_MINT}&outputMint=${USDC_MINT}&amount=${MAX_U64.toString()}&slippageBps=500&maxAccounts=64`,
      )
      expect(boundaryRes.status).toBe(200)
      expect(fetchFn).toHaveBeenCalledTimes(5)

      const [calledUrl, calledInit] = fetchFn.mock.calls[1] ?? []
      const parsed = new URL(String(calledUrl))
      expect(parsed.origin + parsed.pathname).toBe('https://api.jup.ag/swap/v2/build')
      expect(parsed.searchParams.get('taker')).toBe(TAKER_PUBKEY)
      expect(parsed.searchParams.get('inputMint')).toBe(WIF_MINT)
      expect(parsed.searchParams.get('outputMint')).toBe(USDC_MINT)
      expect(parsed.searchParams.get('amount')).toBe('1000000')
      expect(parsed.searchParams.get('slippageBps')).toBe('100')
      expect(parsed.searchParams.get('maxAccounts')).toBe('40')
      expect(parsed.searchParams.has('ignoredParam')).toBe(false)
      expect(calledInit?.headers).toEqual({
        Accept: 'application/json',
        'x-api-key': 'test-jup-key',
      })
    })

    it('rejects non-USDC outputMint, identical mints, >u64 amount, slippageBps >500 or rtse, non-ladder maxAccounts, ExactOut, and /jup/order', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ JUPITER_API_KEY: 'test-jup-key' })
      const app = createApp(config, { fetchFn })

      const badQueries = [
        // Non-USDC outputMint
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${BONK_MINT}&amount=1000`,
        // Same inputMint and outputMint (USDC -> USDC)
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${USDC_MINT}&outputMint=${USDC_MINT}&amount=1000`,
        // Amount exceeding u64 max
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=${(MAX_U64 + 1n).toString()}`,
        // Zero / negative amount
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=0`,
        // Slippage > 500 or rtse
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&slippageBps=501`,
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&slippageBps=rtse`,
        // Non-ladder maxAccounts
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&maxAccounts=32`,
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&maxAccounts=1`,
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&maxAccounts=65`,
        // ExactOut
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&swapMode=ExactOut`,
      ]

      for (const path of badQueries) {
        const res = await app.request(path)
        expect(res.status, `expected 400 for ${path}`).toBe(400)
        const err = (await res.json()) as ApiErrorResponse
        expect(err.error.code).toBe('BAD_REQUEST')
      }

      const orderRes = await app.request('/jup/order')
      expect(orderRes.status).toBe(404)
      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('enforces the tighter per-IP Jupiter rate limit independently of the global limit', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(sampleBuildResponse))
      const config = loadConfig({
        JUPITER_API_KEY: 'test-jup-key',
        RATE_LIMIT_PER_MIN: '60',
        JUP_RATE_LIMIT_PER_MIN: '2',
      })
      const app = createApp(config, { fetchFn })
      const url = `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000000&slippageBps=100&maxAccounts=64`

      const r1 = await app.request(url, { headers: { 'x-vercel-forwarded-for': '203.0.113.55' } })
      const r2 = await app.request(url, { headers: { 'x-vercel-forwarded-for': '203.0.113.55' } })
      const r3 = await app.request(url, { headers: { 'x-vercel-forwarded-for': '203.0.113.55' } })

      expect(r1.status).toBe(200)
      expect(r1.headers.get('X-RateLimit-Limit')).toBe('2')
      expect(r1.headers.get('X-RateLimit-Remaining')).toBe('1')
      expect(r2.status).toBe(200)
      expect(r2.headers.get('X-RateLimit-Remaining')).toBe('0')
      expect(r3.status).toBe(429)
      expect(r3.headers.get('X-RateLimit-Limit')).toBe('2')
      expect(Number(r3.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(fetchFn).toHaveBeenCalledTimes(2)
    })
  })

  describe('Real mobile app request replay suite (regression guard)', () => {
    it('accepts every real HTTP and RPC request shape sent by app/src', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
        const href = String(url)
        if (href.includes('/onchain/simple/networks/solana/token_price/')) {
          return jsonResponse({
            data: {
              attributes: {
                token_prices: { [WIF_MINT]: '2.45', [WSOL_MINT]: '180.0' },
                h24_volume_usd: { [WIF_MINT]: '15000000', [WSOL_MINT]: '500000000' },
                h24_price_change_percentage: { [WIF_MINT]: '1.5', [WSOL_MINT]: '2.0' },
                total_reserve_in_usd: { [WIF_MINT]: '8500000', [WSOL_MINT]: '100000000' },
              },
            },
          })
        }
        if (href.includes('/onchain/networks/solana/tokens/multi/')) {
          return jsonResponse({ data: [], included: [] })
        }
        if (href.includes('/simple/price')) {
          return jsonResponse({ 'usd-coin': { usd: 1, eur: 0.92, try: 35.5, last_updated_at: 1733600000 } })
        }
        if (href.includes('/swap/v2/build')) {
          return jsonResponse({
            inputMint: WIF_MINT,
            outputMint: USDC_MINT,
            inAmount: '1000000',
            outAmount: '2450000',
            otherAmountThreshold: '2425500',
            swapMode: 'ExactIn',
            slippageBps: 100,
            routePlan: [],
            computeBudgetInstructions: [],
            setupInstructions: [],
            swapInstruction: { programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', accounts: [], data: 'AA' },
            cleanupInstruction: null,
            otherInstructions: [],
            addressesByLookupTableAddress: {},
            blockhashWithMetadata: { blockhash: [1], lastValidBlockHeight: 100 },
          })
        }
        const rpcReq = JSON.parse(String(init?.body)) as { id: number }
        return jsonResponse({ jsonrpc: '2.0', id: rpcReq.id, result: { ok: true } })
      })

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-cg',
        JUPITER_API_KEY: 'test-jup',
        SOLANA_RPC_URL: 'https://rpc.example.test/mainnet',
      })
      const app = createApp(config, { fetchFn })

      // 1. CoinGecko calls from liveHoldings.ts, liveWallet.ts, liveRequest.ts
      expect((await app.request(`/cg/pools?addresses=${WIF_MINT},${BONK_MINT},${JUP_MINT}`)).status).toBe(200)
      expect((await app.request(`/cg/prices?addresses=${WIF_MINT},${BONK_MINT},${JUP_MINT}`)).status).toBe(200)
      expect((await app.request(`/cg/prices?addresses=${WSOL_MINT}`)).status).toBe(200)
      expect((await app.request('/cg/fiat?vs=usd,eur,try')).status).toBe(200)

      // 2. Jupiter /jup/build calls from paymentFlow.ts (quoteForToken)
      expect(
        (
          await app.request(
            `/jup/build?amount=1000000&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&taker=${TAKER_PUBKEY}&slippageBps=100&maxAccounts=64`,
          )
        ).status,
      ).toBe(200)

      // 3. Every RPC call shape from app/src + parallel app PR getMultipleAccounts for ALTs
      const altKeys = [WIF_MINT, BONK_MINT, JUP_MINT, WSOL_MINT, USDC_MINT, TAKER_PUBKEY]
      const realRpcPayloads = [
        // liveHoldings.ts: readSolBalanceLamports
        { jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY, { commitment: 'confirmed' }] },
        // liveHoldings.ts: readSplTokenAccounts
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'getTokenAccountsByOwner',
          params: [
            TAKER_PUBKEY,
            { programId: CLASSIC_SPL_PROGRAM_ID },
            { commitment: 'confirmed', encoding: 'jsonParsed' },
          ],
        },
        // confirmFlow.ts: readPayerUsdcBalanceBaseUnits
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'getTokenAccountsByOwner',
          params: [TAKER_PUBKEY, { mint: USDC_MINT }, { commitment: 'confirmed', encoding: 'jsonParsed' }],
        },
        // usdcFlow.ts: direct USDC transfer blockhash
        { jsonrpc: '2.0', id: 4, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] },
        // confirmFlow.ts / splitFlow.ts / paymentFlow.ts: blockhash expiry check
        { jsonrpc: '2.0', id: 5, method: 'getBlockHeight', params: [{ commitment: 'confirmed' }] },
        // confirmFlow.ts / usdcFlow.ts / splitFlow.ts: pre-sign unsigned simulation
        {
          jsonrpc: '2.0',
          id: 6,
          method: 'simulateTransaction',
          params: [SAMPLE_TX_BASE64, { commitment: 'confirmed', encoding: 'base64', sigVerify: false }],
        },
        // paymentFlow.ts / confirmFlow.ts / splitFlow.ts: signed simulation
        {
          jsonrpc: '2.0',
          id: 7,
          method: 'simulateTransaction',
          params: [SAMPLE_TX_BASE64, { commitment: 'confirmed', encoding: 'base64', sigVerify: true }],
        },
        // confirmFlow.ts: two-tx fallback simulate-only Tx B
        {
          jsonrpc: '2.0',
          id: 8,
          method: 'simulateTransaction',
          params: [
            SAMPLE_TX_BASE64,
            { commitment: 'confirmed', encoding: 'base64', replaceRecentBlockhash: true, sigVerify: false },
          ],
        },
        // paymentFlow.ts: sendTransaction
        {
          jsonrpc: '2.0',
          id: 9,
          method: 'sendTransaction',
          params: [
            SAMPLE_TX_BASE64,
            { encoding: 'base64', maxRetries: 0, preflightCommitment: 'confirmed', skipPreflight: false },
          ],
        },
        // paymentFlow.ts: confirmation polling
        {
          jsonrpc: '2.0',
          id: 10,
          method: 'getSignatureStatuses',
          params: [[SAMPLE_SIGNATURE], { searchTransactionHistory: true }],
        },
        // paymentFlow.ts / findReference.ts: post-confirmation transaction inspection
        {
          jsonrpc: '2.0',
          id: 11,
          method: 'getTransaction',
          params: [
            SAMPLE_SIGNATURE,
            { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          ],
        },
        // findReference.ts: request money polling
        {
          jsonrpc: '2.0',
          id: 12,
          method: 'getSignaturesForAddress',
          params: [TAKER_PUBKEY, { commitment: 'confirmed', limit: 10 }],
        },
        // Parallel app PR: Address Lookup Table fetch via getMultipleAccounts (<= 10 keys)
        {
          jsonrpc: '2.0',
          id: 13,
          method: 'getMultipleAccounts',
          params: [altKeys, { commitment: 'confirmed', encoding: 'base64' }],
        },
      ]

      // Confirm every method in ALLOWED_RPC_METHODS is covered by the replay list
      const coveredMethods = new Set(realRpcPayloads.map((p) => p.method))
      for (const method of ALLOWED_RPC_METHODS) {
        expect(coveredMethods.has(method), `replay suite should cover ${method}`).toBe(true)
      }

      for (const payload of realRpcPayloads) {
        const res = await app.request('/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        expect(res.status, `RPC replay #${payload.id} (${payload.method}) should return 200`).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe('no-store')
      }
    })
  })

  describe('Solana POST /rpc hardening', () => {
    it('rejects disallowed RPC methods (including getAccountInfo and getProgramAccounts) with 403', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      for (const method of ['getProgramAccounts', 'getAccountInfo', 'requestAirdrop', 'getSlot', 'getVersion']) {
        const res = await app.request('/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
        })
        expect(res.status, `${method} should be 403`).toBe(403)
        const err = (await res.json()) as ApiErrorResponse
        expect(err.error.code).toBe('RPC_METHOD_FORBIDDEN')
      }

      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('rejects JSON-RPC batch arrays with 400 BAD_REQUEST without calling upstream', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      const res = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY] },
          { jsonrpc: '2.0', id: 2, method: 'getBlockHeight', params: [{ commitment: 'confirmed' }] },
        ]),
      })
      expect(res.status).toBe(400)
      const err = (await res.json()) as ApiErrorResponse
      expect(err.error.code).toBe('BAD_REQUEST')
      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('rejects POST /rpc bodies exceeding 64 KB with 413 PAYLOAD_TOO_LARGE (declared and streamed)', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      const oversized = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'simulateTransaction',
        params: ['A'.repeat(MAX_RPC_BODY_BYTES + 100)],
      })

      // 1. With Content-Length header
      const resDeclared = await app.request('/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(oversized)),
        },
        body: oversized,
      })
      expect(resDeclared.status).toBe(413)
      const errDeclared = (await resDeclared.json()) as ApiErrorResponse
      expect(errDeclared.error.code).toBe('PAYLOAD_TOO_LARGE')

      // 2. Streamed without Content-Length header
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(oversized))
          controller.close()
        },
      })
      const req = new Request('http://localhost/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: stream,
        duplex: 'half',
      } as RequestInit)
      const resStreamed = await app.request(req)
      expect(resStreamed.status).toBe(413)
      const errStreamed = (await resStreamed.json()) as ApiErrorResponse
      expect(errStreamed.error.code).toBe('PAYLOAD_TOO_LARGE')

      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('enforces per-method RPC parameter validation and caps', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      const elevenKeys = Array.from({ length: 11 }, () => WIF_MINT)
      const elevenSigs = Array.from({ length: 11 }, () => SAMPLE_SIGNATURE)

      const invalidPayloads = [
        // getSignaturesForAddress: limit > 20, limit = 0, missing limit
        { jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [TAKER_PUBKEY, { limit: 21 }] },
        { jsonrpc: '2.0', id: 2, method: 'getSignaturesForAddress', params: [TAKER_PUBKEY, { limit: 0 }] },
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'getSignaturesForAddress',
          params: [TAKER_PUBKEY, { commitment: 'confirmed' }],
        },
        { jsonrpc: '2.0', id: 4, method: 'getSignaturesForAddress', params: [TAKER_PUBKEY] },
        // getMultipleAccounts: > 10 keys, empty keys, invalid key
        { jsonrpc: '2.0', id: 5, method: 'getMultipleAccounts', params: [elevenKeys] },
        { jsonrpc: '2.0', id: 6, method: 'getMultipleAccounts', params: [[]] },
        { jsonrpc: '2.0', id: 7, method: 'getMultipleAccounts', params: [['not-a-valid-key']] },
        // getTokenAccountsByOwner: Token-2022 programId, non-USDC mint, both programId & mint, empty filter
        {
          jsonrpc: '2.0',
          id: 8,
          method: 'getTokenAccountsByOwner',
          params: [TAKER_PUBKEY, { programId: SPL_2022_PROGRAM_ID }],
        },
        {
          jsonrpc: '2.0',
          id: 9,
          method: 'getTokenAccountsByOwner',
          params: [TAKER_PUBKEY, { mint: WIF_MINT }],
        },
        {
          jsonrpc: '2.0',
          id: 10,
          method: 'getTokenAccountsByOwner',
          params: [TAKER_PUBKEY, { programId: CLASSIC_SPL_PROGRAM_ID, mint: USDC_MINT }],
        },
        {
          jsonrpc: '2.0',
          id: 11,
          method: 'getTokenAccountsByOwner',
          params: [TAKER_PUBKEY, {}],
        },
        // simulateTransaction: unsupported accounts state dump option, oversized tx, non-base64
        {
          jsonrpc: '2.0',
          id: 12,
          method: 'simulateTransaction',
          params: [SAMPLE_TX_BASE64, { encoding: 'base64', accounts: { addresses: [TAKER_PUBKEY] } }],
        },
        {
          jsonrpc: '2.0',
          id: 13,
          method: 'simulateTransaction',
          params: ['A'.repeat(4097), { encoding: 'base64' }],
        },
        // sendTransaction: excessive maxRetries
        {
          jsonrpc: '2.0',
          id: 14,
          method: 'sendTransaction',
          params: [SAMPLE_TX_BASE64, { encoding: 'base64', maxRetries: 10 }],
        },
        // getSignatureStatuses: > 10 signatures
        {
          jsonrpc: '2.0',
          id: 15,
          method: 'getSignatureStatuses',
          params: [elevenSigs],
        },
        // Non-array object params
        {
          jsonrpc: '2.0',
          id: 16,
          method: 'getBalance',
          params: { pubkey: TAKER_PUBKEY },
        },
      ]

      for (const payload of invalidPayloads) {
        const res = await app.request('/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        expect(res.status, `invalid RPC payload #${payload.id} (${payload.method}) should be 400`).toBe(400)
        const err = (await res.json()) as ApiErrorResponse
        expect(err.error.code).toBe('BAD_REQUEST')
      }

      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('allows getMultipleAccounts with exactly 10 keys', async () => {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: { value: [] } }))
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      const tenKeys = Array.from({ length: 10 }, () => WIF_MINT)
      const res = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getMultipleAccounts',
          params: [tenKeys, { commitment: 'confirmed', encoding: 'base64' }],
        }),
      })
      expect(res.status).toBe(200)
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })
  })

  describe('Rate limit, security headers, timeout, and CORS', () => {
    it('enforces per-IP rate limit and returns 429 with Retry-After and security headers', async () => {
      let currentTime = 500_000
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockImplementation(async () => jsonResponse({ 'usd-coin': { usd: 1, last_updated_at: 1733600000 } }))

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-key',
        RATE_LIMIT_PER_MIN: '2',
      })
      const app = createApp(config, { fetchFn, now: () => currentTime })

      const r1 = await app.request('/cg/fiat?vs=usd', { headers: { 'x-forwarded-for': '203.0.113.1' } })
      const r2 = await app.request('/cg/fiat?vs=usd', { headers: { 'x-forwarded-for': '203.0.113.1' } })
      const r3 = await app.request('/cg/fiat?vs=usd', { headers: { 'x-forwarded-for': '203.0.113.1' } })

      expect(r1.status).toBe(200)
      expect(r2.status).toBe(200)
      expect(r3.status).toBe(429)
      expect(Number(r3.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(r3.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(r3.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(r3.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()')
      expect(r3.headers.get('X-Frame-Options')).toBe('DENY')
      const err = (await r3.json()) as ApiErrorResponse
      expect(err.error.code).toBe('RATE_LIMITED')

      // Different IP is unaffected
      const otherIp = await app.request('/cg/fiat?vs=usd', {
        headers: { 'x-forwarded-for': '203.0.113.2' },
      })
      expect(otherIp.status).toBe(200)

      // Original IP recovers after window expires
      currentTime += 60_000
      const r4 = await app.request('/cg/fiat?vs=usd', { headers: { 'x-forwarded-for': '203.0.113.1' } })
      expect(r4.status).toBe(200)
    })

    it('returns 504 UPSTREAM_TIMEOUT when upstream exceeds timeout', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(
        async (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const abortErr = new Error('aborted')
              abortErr.name = 'AbortError'
              reject(abortErr)
            })
          }),
      )

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-key',
        UPSTREAM_TIMEOUT_MS: '100',
      })
      const app = createApp(config, { fetchFn })

      const res = await app.request('/cg/fiat?vs=usd')
      expect(res.status).toBe(504)
      const err = (await res.json()) as ApiErrorResponse
      expect(err.error.code).toBe('UPSTREAM_TIMEOUT')
    })

    it('applies CORS strictly from ALLOWED_ORIGINS and attaches baseline security headers to API and 404 responses', async () => {
      const config = loadConfig({ ALLOWED_ORIGINS: 'https://allowed.example' })
      const app = createApp(config)

      const allowed = await app.request('/health', {
        headers: { Origin: 'https://allowed.example' },
      })
      expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://allowed.example')
      expect(allowed.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(allowed.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(allowed.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()')
      expect(allowed.headers.get('X-Frame-Options')).toBe('DENY')

      const blocked = await app.request('/health', {
        headers: { Origin: 'https://evil.example' },
      })
      expect(blocked.headers.get('Access-Control-Allow-Origin')).toBeNull()

      const notFound = await app.request('/nonexistent')
      expect(notFound.status).toBe(404)
      expect(notFound.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(notFound.headers.get('X-Frame-Options')).toBe('DENY')
    })

    it('resolves client IP preferring Vercel edge headers over x-forwarded-for and cf-connecting-ip', async () => {
      const probe = new Hono()
      probe.get('/ip', (c) => c.text(defaultClientIpResolver(c)))

      // 1. x-vercel-forwarded-for takes highest precedence (even if cf-connecting-ip is spoofed)
      const r1 = await probe.request('/ip', {
        headers: {
          'x-vercel-forwarded-for': ' 198.51.100.10 , 10.0.0.1 ',
          'x-real-ip': '198.51.100.20',
          'x-forwarded-for': '198.51.100.30, 10.0.0.2',
          'cf-connecting-ip': '198.51.100.40',
        },
      })
      expect(await r1.text()).toBe('198.51.100.10')

      // 2. x-real-ip takes precedence over x-forwarded-for and cf-connecting-ip
      const r2 = await probe.request('/ip', {
        headers: {
          'x-real-ip': ' 198.51.100.20 ',
          'x-forwarded-for': '198.51.100.30, 10.0.0.2',
          'cf-connecting-ip': '198.51.100.40',
        },
      })
      expect(await r2.text()).toBe('198.51.100.20')

      // 3. First entry of x-forwarded-for takes precedence over cf-connecting-ip
      const r3 = await probe.request('/ip', {
        headers: {
          'x-forwarded-for': ' 198.51.100.30, 10.0.0.2 ',
          'cf-connecting-ip': '198.51.100.40',
        },
      })
      expect(await r3.text()).toBe('198.51.100.30')

      // 4. Falls back to cf-connecting-ip when Vercel / standard headers are absent or blank
      const r4 = await probe.request('/ip', {
        headers: {
          'x-vercel-forwarded-for': '   ',
          'x-real-ip': '',
          'cf-connecting-ip': '198.51.100.40',
        },
      })
      expect(await r4.text()).toBe('198.51.100.40')

      // 5. Falls back to unknown when no IP header is present
      const r5 = await probe.request('/ip')
      expect(await r5.text()).toBe('unknown')
    })

    it('prefers socket address over spoofable forwarded headers in local mode when not on Vercel', async () => {
      const localProbe = new Hono()
      const localResolver = createLocalClientIpResolver(() => '127.0.0.1', false)
      localProbe.get('/ip', (c) => c.text(localResolver(c)))

      const localRes = await localProbe.request('/ip', {
        headers: {
          'x-vercel-forwarded-for': '198.51.100.10',
          'x-real-ip': '198.51.100.20',
          'x-forwarded-for': '198.51.100.30',
        },
      })
      expect(await localRes.text()).toBe('127.0.0.1')

      // On Vercel (isVercel=true), Vercel edge headers still take precedence over socket address
      const vercelProbe = new Hono()
      const vercelResolver = createLocalClientIpResolver(() => '10.0.0.5', true)
      vercelProbe.get('/ip', (c) => c.text(vercelResolver(c)))

      const vercelRes = await vercelProbe.request('/ip', {
        headers: { 'x-vercel-forwarded-for': '198.51.100.10' },
      })
      expect(await vercelRes.text()).toBe('198.51.100.10')
    })

    it('prevents cf-connecting-ip spoofing from bypassing rate limits when Vercel IP header is set', async () => {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockImplementation(async () => jsonResponse({ 'usd-coin': { usd: 1, last_updated_at: 1733600000 } }))

      const config = loadConfig({
        COINGECKO_API_KEY: 'test-key',
        RATE_LIMIT_PER_MIN: '2',
      })
      const app = createApp(config, { fetchFn })

      const r1 = await app.request('/cg/fiat?vs=usd', {
        headers: { 'x-vercel-forwarded-for': '203.0.113.99', 'cf-connecting-ip': '192.0.2.1' },
      })
      const r2 = await app.request('/cg/fiat?vs=usd', {
        headers: { 'x-vercel-forwarded-for': '203.0.113.99', 'cf-connecting-ip': '192.0.2.2' },
      })
      const r3 = await app.request('/cg/fiat?vs=usd', {
        headers: { 'x-vercel-forwarded-for': '203.0.113.99', 'cf-connecting-ip': '192.0.2.3' },
      })

      expect(r1.status).toBe(200)
      expect(r2.status).toBe(200)
      expect(r3.status).toBe(429)
    })
  })

  describe('Vercel zero-config entrypoint (src/index.ts)', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.resetModules()
    })

    it('exports a default Hono app reading process.env at runtime with per-endpoint 503 and JSON 404', async () => {
      vi.resetModules()
      vi.stubEnv('COINGECKO_API_KEY', '')
      vi.stubEnv('JUPITER_API_KEY', 'stub-jup-configured')
      vi.stubEnv('SOLANA_RPC_URL', '')

      const mod = await import('../src/index.js')
      const vercelApp = mod.default

      expect(typeof vercelApp.fetch).toBe('function')

      const healthRes = await vercelApp.request('/health')
      expect(healthRes.status).toBe(200)
      const healthBody = (await healthRes.json()) as HealthResponse
      expect(healthBody.status).toBe('ok')
      expect(healthBody.services).toEqual({
        coingecko: false,
        jupiter: true,
        rpc: false,
      })

      // Missing CoinGecko key still returns 503 with rate-limit headers
      const cgRes = await vercelApp.request(`/cg/prices?addresses=${WIF_MINT}`, {
        headers: { 'x-vercel-forwarded-for': '198.51.100.77' },
      })
      expect(cgRes.status).toBe(503)
      expect(cgRes.headers.get('X-RateLimit-Limit')).toBe('60')
      const cgErr = (await cgRes.json()) as ApiErrorResponse
      expect(cgErr.error.code).toBe('UPSTREAM_NOT_CONFIGURED')

      // Unknown route returns JSON 404 NOT_FOUND directly on the exported Hono app
      const notFoundRes = await vercelApp.request('/does-not-exist')
      expect(notFoundRes.status).toBe(404)
      const notFoundErr = (await notFoundRes.json()) as ApiErrorResponse
      expect(notFoundErr.error.code).toBe('NOT_FOUND')
    })
  })
})
