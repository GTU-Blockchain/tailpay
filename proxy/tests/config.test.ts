import { describe, expect, it } from 'vitest'
import { COINGECKO_DEMO_BASE, COINGECKO_PRO_BASE, DEFAULT_JUPITER_BASE, loadConfig } from '../src/config.js'

describe('loadConfig', () => {
  it('loads with safe defaults when all optional keys are omitted', () => {
    const config = loadConfig({})

    expect(config.port).toBe(8787)
    expect(config.allowedOrigins).toEqual([])
    expect(config.rateLimitPerMin).toBe(60)
    expect(config.jupRateLimitPerMin).toBe(60)
    expect(config.coingeckoKeyType).toBe('demo')
    expect(config.coingeckoApiBase).toBe(COINGECKO_DEMO_BASE)
    expect(config.coingeckoAuthHeader).toBe('x-cg-demo-api-key')
    expect(config.coingeckoApiKey).toBeUndefined()
    expect(config.coingeckoMaxPriceAddresses).toBe(30)
    expect(config.coingeckoMaxPoolAddresses).toBe(30)
    expect(config.jupiterApiBase).toBe(DEFAULT_JUPITER_BASE)
    expect(config.jupiterApiKey).toBeUndefined()
    expect(config.solanaRpcUrl).toBeUndefined()
    expect(config.cacheTtlPrices).toBe(10)
    expect(config.cacheTtlPools).toBe(180)
    expect(config.cacheTtlFiat).toBe(300)
    expect(config.upstreamTimeoutMs).toBe(8000)
  })

  it('derives Pro base URL, header, and batch limits when COINGECKO_KEY_TYPE=pro', () => {
    const config = loadConfig({
      COINGECKO_KEY_TYPE: 'pro',
      COINGECKO_API_KEY: 'stub-cg-pro',
    })

    expect(config.coingeckoKeyType).toBe('pro')
    expect(config.coingeckoApiBase).toBe(COINGECKO_PRO_BASE)
    expect(config.coingeckoAuthHeader).toBe('x-cg-pro-api-key')
    expect(config.coingeckoMaxPriceAddresses).toBe(100)
    expect(config.coingeckoMaxPoolAddresses).toBe(50)
  })

  it('treats blank env strings as undefined and strips trailing slashes from base URLs', () => {
    const config = loadConfig({
      PORT: '9000',
      ALLOWED_ORIGINS: ' https://app.example.com , http://localhost:8081 ',
      COINGECKO_API_BASE: 'https://api.coingecko.com/api/v3///',
      COINGECKO_API_KEY: '   ',
      JUPITER_API_BASE: 'https://api.jup.ag/',
      JUPITER_API_KEY: '',
      SOLANA_RPC_URL: '',
      CACHE_TTL_PRICES: '15',
      CACHE_TTL_POOLS: '240',
      CACHE_TTL_FIAT: '600',
    })

    expect(config.port).toBe(9000)
    expect(config.allowedOrigins).toEqual(['https://app.example.com', 'http://localhost:8081'])
    expect(config.coingeckoApiBase).toBe('https://api.coingecko.com/api/v3')
    expect(config.coingeckoApiKey).toBeUndefined()
    expect(config.jupiterApiBase).toBe('https://api.jup.ag')
    expect(config.jupiterApiKey).toBeUndefined()
    expect(config.solanaRpcUrl).toBeUndefined()
    expect(config.cacheTtlPrices).toBe(15)
    expect(config.cacheTtlPools).toBe(240)
    expect(config.cacheTtlFiat).toBe(600)
  })

  it('rejects invalid port, key type, TTL, and URL values without leaking secrets', () => {
    expect(() => loadConfig({ PORT: '0' })).toThrow(/PORT/)
    expect(() => loadConfig({ PORT: 'not-a-port' })).toThrow(/PORT/)
    expect(() => loadConfig({ JUP_RATE_LIMIT_PER_MIN: '0' })).toThrow(/JUP_RATE_LIMIT_PER_MIN/)
    expect(() => loadConfig({ COINGECKO_KEY_TYPE: 'enterprise' })).toThrow(/COINGECKO_KEY_TYPE/)
    expect(() => loadConfig({ CACHE_TTL_PRICES: '-5' })).toThrow(/CACHE_TTL_PRICES/)

    const badRpc = 'not-a-valid-url-with-secret-token-xyz'
    try {
      loadConfig({ SOLANA_RPC_URL: badRpc })
      expect.unreachable('expected loadConfig to throw for invalid SOLANA_RPC_URL')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      const message = (error as Error).message
      expect(message).toContain('SOLANA_RPC_URL')
      expect(message).not.toContain(badRpc)
    }
  })
})
