import { Hono } from 'hono'
import type { TtlCache } from '../cache.js'
import type { ProxyConfig } from '../config.js'
import type {
  CgFiatResponse,
  CgPoolsResponse,
  CgPricesResponse,
  PoolData,
  TokenPoolsData,
  TokenPriceData,
} from '../contract.js'
import { ProxyError } from '../errors.js'
import { type FetchLike, fetchUpstreamJson } from '../upstream.js'
import { parseFiatCurrencies, parseSolanaAddressList } from '../validation.js'

interface UpstreamOnchainSimplePriceResponse {
  data?: {
    attributes?: {
      token_prices?: Record<string, string | null>
      h24_volume_usd?: Record<string, string | null>
      h24_price_change_percentage?: Record<string, string | null>
      total_reserve_in_usd?: Record<string, string | null>
    }
  }
}

interface UpstreamPoolIncludedItem {
  id: string
  type: string
  attributes?: {
    address?: string
    name?: string | null
    pool_created_at?: string | null
    reserve_in_usd?: string | null
    volume_usd?: {
      h24?: string | null
    }
    price_change_percentage?: {
      m5?: string | null
      m15?: string | null
      m30?: string | null
      h1?: string | null
      h6?: string | null
      h24?: string | null
    }
  }
  relationships?: {
    dex?: {
      data?: {
        id?: string | null
      }
    }
  }
}

interface UpstreamMultiTokenResponse {
  data?: {
    id: string
    type: string
    attributes?: {
      address?: string
      name?: string | null
      symbol?: string | null
      decimals?: number | null
      image_url?: string | null
      coingecko_coin_id?: string | null
      price_usd?: string | null
      total_reserve_in_usd?: string | null
      volume_usd?: {
        h24?: string | null
      }
    }
    relationships?: {
      top_pools?: {
        data?: {
          id: string
          type: string
        }[]
      }
    }
  }[]
  included?: UpstreamPoolIncludedItem[]
}

interface UpstreamSimplePriceResponse {
  'usd-coin'?: Record<string, number>
}

export interface CoinGeckoRouteDeps {
  config: ProxyConfig
  cache: TtlCache
  fetchFn: FetchLike
}

function requireCoinGeckoKey(config: ProxyConfig): string {
  if (!config.coingeckoApiKey) {
    throw new ProxyError(503, 'UPSTREAM_NOT_CONFIGURED', 'COINGECKO_API_KEY is not configured')
  }
  return config.coingeckoApiKey
}

function buildCoinGeckoHeaders(config: ProxyConfig, apiKey: string): Record<string, string> {
  return {
    Accept: 'application/json',
    [config.coingeckoAuthHeader]: apiKey,
  }
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

export function createCoinGeckoRoutes({ config, cache, fetchFn }: CoinGeckoRouteDeps): Hono {
  const app = new Hono()

  /**
   * GET /cg/prices?addresses=...
   * Uses CoinGecko Onchain Simple Token Price:
   *   GET /onchain/simple/networks/solana/token_price/{addresses}
   * Chosen over /simple/token_price/solana because onchain (GeckoTerminal-backed) covers
   * unlisted / long-tail DEX-traded Solana tokens, not just CoinGecko directory listings.
   */
  app.get('/cg/prices', async (c) => {
    const apiKey = requireCoinGeckoKey(config)
    const addresses = parseSolanaAddressList(c.req.query('addresses'), config.coingeckoMaxPriceAddresses)
    const sortedAddresses = [...addresses].sort()
    const cacheKey = `cg:prices:${sortedAddresses.join(',')}`

    const cachedPayload = cache.get(cacheKey) as Omit<CgPricesResponse, 'cached'> | undefined
    if (cachedPayload) {
      c.header('X-Cache', 'HIT')
      c.header('Cache-Control', `public, max-age=${config.cacheTtlPrices}`)
      const response: CgPricesResponse = { ...cachedPayload, cached: true }
      return c.json(response, 200)
    }

    const encodedAddresses = sortedAddresses.map(encodeURIComponent).join(',')
    const searchParams = new URLSearchParams({
      include_24hr_vol: 'true',
      include_24hr_price_change: 'true',
      include_total_reserve_in_usd: 'true',
      include_inactive_source: 'true',
    })
    const url = `${config.coingeckoApiBase}/onchain/simple/networks/solana/token_price/${encodedAddresses}?${searchParams.toString()}`

    const upstream = await fetchUpstreamJson<UpstreamOnchainSimplePriceResponse>({
      url,
      method: 'GET',
      headers: buildCoinGeckoHeaders(config, apiKey),
      timeoutMs: config.upstreamTimeoutMs,
      serviceName: 'CoinGecko',
      fetchFn,
    })

    const attrs = upstream.data?.attributes
    const tokenPrices = attrs?.token_prices ?? {}
    const volumes = attrs?.h24_volume_usd ?? {}
    const changes = attrs?.h24_price_change_percentage ?? {}
    const reserves = attrs?.total_reserve_in_usd ?? {}

    const prices: Record<string, TokenPriceData> = {}
    for (const [mint, priceValue] of Object.entries(tokenPrices)) {
      prices[mint] = {
        priceUsd: asNullableString(priceValue),
        h24VolumeUsd: asNullableString(volumes[mint]),
        h24PriceChangePercentage: asNullableString(changes[mint]),
        totalReserveInUsd: asNullableString(reserves[mint]),
      }
    }

    const payload: Omit<CgPricesResponse, 'cached'> = {
      network: 'solana',
      prices,
    }
    cache.set(cacheKey, payload, config.cacheTtlPrices)

    c.header('X-Cache', 'MISS')
    c.header('Cache-Control', `public, max-age=${config.cacheTtlPrices}`)
    const response: CgPricesResponse = { ...payload, cached: false }
    return c.json(response, 200)
  })

  /**
   * GET /cg/pools?addresses=...
   * Uses CoinGecko Onchain Multi-Token Data with top pools included:
   *   GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools&include_inactive_source=true
   * Batches up to 30 Solana token mints (Demo) / 50 (Pro) in a single upstream call and returns
   * each token's top liquidity pool metrics (reserve_in_usd, volume_usd.h24, pool_created_at,
   * price_change_percentage up to h24) plus coingecko_coin_id for listing status.
   */
  app.get('/cg/pools', async (c) => {
    const apiKey = requireCoinGeckoKey(config)
    const addresses = parseSolanaAddressList(c.req.query('addresses'), config.coingeckoMaxPoolAddresses)
    const sortedAddresses = [...addresses].sort()
    const cacheKey = `cg:pools:${sortedAddresses.join(',')}`

    const cachedPayload = cache.get(cacheKey) as Omit<CgPoolsResponse, 'cached'> | undefined
    if (cachedPayload) {
      c.header('X-Cache', 'HIT')
      c.header('Cache-Control', `public, max-age=${config.cacheTtlPools}`)
      const response: CgPoolsResponse = { ...cachedPayload, cached: true }
      return c.json(response, 200)
    }

    const encodedAddresses = sortedAddresses.map(encodeURIComponent).join(',')
    const searchParams = new URLSearchParams({
      include: 'top_pools',
      include_inactive_source: 'true',
    })
    const url = `${config.coingeckoApiBase}/onchain/networks/solana/tokens/multi/${encodedAddresses}?${searchParams.toString()}`

    const upstream = await fetchUpstreamJson<UpstreamMultiTokenResponse>({
      url,
      method: 'GET',
      headers: buildCoinGeckoHeaders(config, apiKey),
      timeoutMs: config.upstreamTimeoutMs,
      serviceName: 'CoinGecko',
      fetchFn,
    })

    const poolsById = new Map<string, PoolData>()
    for (const item of upstream.included ?? []) {
      const p = item.attributes
      if (item.type !== 'pool' || !p?.address) continue
      poolsById.set(item.id, {
        poolAddress: p.address,
        name: asNullableString(p.name),
        dex: asNullableString(item.relationships?.dex?.data?.id),
        reserveInUsd: asNullableString(p.reserve_in_usd),
        volume24hUsd: asNullableString(p.volume_usd?.h24),
        poolCreatedAt: asNullableString(p.pool_created_at),
        priceChangePercentage: {
          m5: asNullableString(p.price_change_percentage?.m5),
          m15: asNullableString(p.price_change_percentage?.m15),
          m30: asNullableString(p.price_change_percentage?.m30),
          h1: asNullableString(p.price_change_percentage?.h1),
          h6: asNullableString(p.price_change_percentage?.h6),
          h24: asNullableString(p.price_change_percentage?.h24),
          // CoinGecko Onchain pool attributes only include timeframes up to h24.
          d7: null,
        },
      })
    }

    const tokens: Record<string, TokenPoolsData> = {}
    for (const item of upstream.data ?? []) {
      const attrs = item.attributes
      if (!attrs?.address) continue

      const topPools: PoolData[] = []
      for (const ref of item.relationships?.top_pools?.data ?? []) {
        const pool = poolsById.get(ref.id)
        if (pool) topPools.push(pool)
      }

      tokens[attrs.address] = {
        address: attrs.address,
        name: asNullableString(attrs.name),
        symbol: asNullableString(attrs.symbol),
        decimals: typeof attrs.decimals === 'number' ? attrs.decimals : null,
        imageUrl: asNullableString(attrs.image_url),
        coingeckoCoinId: asNullableString(attrs.coingecko_coin_id),
        priceUsd: asNullableString(attrs.price_usd),
        totalReserveInUsd: asNullableString(attrs.total_reserve_in_usd),
        volume24hUsd: asNullableString(attrs.volume_usd?.h24),
        topPools,
      }
    }

    const payload: Omit<CgPoolsResponse, 'cached'> = {
      network: 'solana',
      tokens,
    }
    cache.set(cacheKey, payload, config.cacheTtlPools)

    c.header('X-Cache', 'MISS')
    c.header('Cache-Control', `public, max-age=${config.cacheTtlPools}`)
    const response: CgPoolsResponse = { ...payload, cached: false }
    return c.json(response, 200)
  })

  /**
   * GET /cg/fiat?vs=usd,eur,try
   * Uses CoinGecko Simple Price:
   *   GET /simple/price?ids=usd-coin&vs_currencies={vs}&include_last_updated_at=true
   */
  app.get('/cg/fiat', async (c) => {
    const apiKey = requireCoinGeckoKey(config)
    const currencies = parseFiatCurrencies(c.req.query('vs'))
    const sortedCurrencies = [...currencies].sort()
    const cacheKey = `cg:fiat:${sortedCurrencies.join(',')}`

    const cachedPayload = cache.get(cacheKey) as Omit<CgFiatResponse, 'cached'> | undefined
    if (cachedPayload) {
      c.header('X-Cache', 'HIT')
      c.header('Cache-Control', `public, max-age=${config.cacheTtlFiat}`)
      const response: CgFiatResponse = { ...cachedPayload, cached: true }
      return c.json(response, 200)
    }

    const searchParams = new URLSearchParams({
      ids: 'usd-coin',
      vs_currencies: sortedCurrencies.join(','),
      include_last_updated_at: 'true',
    })
    const url = `${config.coingeckoApiBase}/simple/price?${searchParams.toString()}`

    const upstream = await fetchUpstreamJson<UpstreamSimplePriceResponse>({
      url,
      method: 'GET',
      headers: buildCoinGeckoHeaders(config, apiKey),
      timeoutMs: config.upstreamTimeoutMs,
      serviceName: 'CoinGecko',
      fetchFn,
    })

    const usdcEntry = upstream['usd-coin'] ?? {}
    const rates: Record<string, number> = {}
    for (const code of sortedCurrencies) {
      const rate = usdcEntry[code]
      if (typeof rate === 'number' && Number.isFinite(rate)) {
        rates[code] = rate
      }
    }
    const lastUpdatedAt =
      typeof usdcEntry.last_updated_at === 'number' && Number.isFinite(usdcEntry.last_updated_at)
        ? usdcEntry.last_updated_at
        : null

    const payload: Omit<CgFiatResponse, 'cached'> = {
      base: 'usd-coin',
      rates,
      lastUpdatedAt,
    }
    cache.set(cacheKey, payload, config.cacheTtlFiat)

    c.header('X-Cache', 'MISS')
    c.header('Cache-Control', `public, max-age=${config.cacheTtlFiat}`)
    const response: CgFiatResponse = { ...payload, cached: false }
    return c.json(response, 200)
  })

  return app
}
