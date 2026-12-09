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
import { defaultClientIpResolver } from '../src/rate-limit.js'

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const TAKER_PUBKEY = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Tap & Swap Pay proxy', () => {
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

  describe('CoinGecko routes and TTL caching', () => {
    it('forwards /cg/prices with demo header, strips client headers, caches normalized keys, and expires by TTL', async () => {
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

      // Verify upstream call URL and sanitized headers
      expect(fetchFn).toHaveBeenCalledTimes(1)
      const [calledUrl, calledInit] = fetchFn.mock.calls[0] ?? []
      expect(String(calledUrl)).toContain(
        `https://api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/${BONK_MINT},${WIF_MINT}`,
      )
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

    it('forwards /cg/pools using onchain tokens/multi?include=top_pools and resolves top pool data', async () => {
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
                image_url: 'https://example.com/wif.png',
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

      const res = await app.request(`/cg/pools?addresses=${WIF_MINT}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('X-Cache')).toBe('MISS')

      const body = (await res.json()) as CgPoolsResponse
      expect(body.cached).toBe(false)
      expect(body.tokens[WIF_MINT]?.coingeckoCoinId).toBe('dogwifcoin')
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
        `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${WIF_MINT}?include=top_pools&include_inactive_source=true`,
      )
      expect(calledInit?.headers).toEqual({
        Accept: 'application/json',
        'x-cg-pro-api-key': 'test-pro-key',
      })

      // Cache HIT
      const res2 = await app.request(`/cg/pools?addresses=${WIF_MINT}`)
      expect(res2.status).toBe(200)
      expect(res2.headers.get('X-Cache')).toBe('HIT')
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it('forwards /cg/fiat and caches USDC fiat rates', async () => {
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

    it('forwards allowlisted params with x-api-key and never caches', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(sampleBuildResponse))

      const config = loadConfig({ JUPITER_API_KEY: 'test-jup-key' })
      const app = createApp(config, { fetchFn })

      const query = `taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000000&slippageBps=100&maxAccounts=40&ignoredParam=foo`
      const res1 = await app.request(`/jup/build?${query}`)
      expect(res1.status).toBe(200)
      expect(res1.headers.get('Cache-Control')).toBe('no-store')
      const body1 = (await res1.json()) as JupBuildResponse
      expect(body1.otherAmountThreshold).toBe('2425500')

      const res2 = await app.request(`/jup/build?${query}`)
      expect(res2.status).toBe(200)
      expect(fetchFn).toHaveBeenCalledTimes(2)

      const [calledUrl, calledInit] = fetchFn.mock.calls[0] ?? []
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

    it('rejects ExactOut and does not expose /jup/order', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ JUPITER_API_KEY: 'test-jup-key' })
      const app = createApp(config, { fetchFn })

      const exactOutRes = await app.request(
        `/jup/build?taker=${TAKER_PUBKEY}&inputMint=${WIF_MINT}&outputMint=${USDC_MINT}&amount=1000&swapMode=ExactOut`,
      )
      expect(exactOutRes.status).toBe(400)

      const orderRes = await app.request('/jup/order')
      expect(orderRes.status).toBe(404)
      expect(fetchFn).not.toHaveBeenCalled()
    })
  })

  describe('Solana POST /rpc allowlist', () => {
    it('allows every method in the allowlist', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
        const req = JSON.parse(String(init?.body)) as { id: number }
        return jsonResponse({ jsonrpc: '2.0', id: req.id, result: { ok: true } })
      })

      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      for (const [index, method] of ALLOWED_RPC_METHODS.entries()) {
        const res = await app.request('/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: index + 1, method, params: [] }),
        })
        expect(res.status, `method ${method} should be allowed`).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe('no-store')
      }

      expect(fetchFn).toHaveBeenCalledTimes(ALLOWED_RPC_METHODS.length)
      expect(ALLOWED_RPC_METHODS).toContain('getBlockHeight')
    })

    it('forwards getBlockHeight with commitment params for transaction expiry checks', async () => {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 7, result: 312_456_789 }))
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      const res = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 7,
          method: 'getBlockHeight',
          params: [{ commitment: 'confirmed' }],
        }),
      })

      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 7, result: 312_456_789 })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it('rejects disallowed single RPC methods with 403 without calling upstream', async () => {
      const fetchFn = vi.fn<typeof fetch>()
      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      for (const method of ['getProgramAccounts', 'requestAirdrop', 'getSlot', 'getVersion']) {
        const res = await app.request('/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
        })
        expect(res.status).toBe(403)
        const err = (await res.json()) as ApiErrorResponse
        expect(err.error.code).toBe('RPC_METHOD_FORBIDDEN')
      }

      expect(fetchFn).not.toHaveBeenCalled()
    })

    it('allows batch arrays of allowlisted methods and rejects batches containing any disallowed method', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse([
          { jsonrpc: '2.0', id: 1, result: { value: 100 } },
          { jsonrpc: '2.0', id: 2, result: { value: null } },
        ]),
      )

      const config = loadConfig({ SOLANA_RPC_URL: 'https://rpc.example.test/mainnet' })
      const app = createApp(config, { fetchFn })

      // Valid batch -> 200
      const okBatchRes = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY] },
          { jsonrpc: '2.0', id: 2, method: 'getAccountInfo', params: [TAKER_PUBKEY] },
        ]),
      })
      expect(okBatchRes.status).toBe(200)
      expect(fetchFn).toHaveBeenCalledTimes(1)

      // Mixed batch with one disallowed method -> 403, upstream NOT called
      const badBatchRes = await app.request('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'getBalance', params: [TAKER_PUBKEY] },
          { jsonrpc: '2.0', id: 2, method: 'getProgramAccounts', params: [] },
        ]),
      })
      expect(badBatchRes.status).toBe(403)
      const err = (await badBatchRes.json()) as ApiErrorResponse
      expect(err.error.code).toBe('RPC_METHOD_FORBIDDEN')
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })
  })

  describe('Rate limit, timeout, and CORS', () => {
    it('enforces per-IP rate limit and returns 429 with Retry-After', async () => {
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

    it('applies CORS strictly from ALLOWED_ORIGINS', async () => {
      const config = loadConfig({ ALLOWED_ORIGINS: 'https://allowed.example' })
      const app = createApp(config)

      const allowed = await app.request('/health', {
        headers: { Origin: 'https://allowed.example' },
      })
      expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://allowed.example')

      const blocked = await app.request('/health', {
        headers: { Origin: 'https://evil.example' },
      })
      expect(blocked.headers.get('Access-Control-Allow-Origin')).toBeNull()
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
