import { describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyApiError } from '@/src/api'

describe('proxyClient', () => {
  describe('mock mode', () => {
    const client = createProxyClient({ useMocks: true })

    it('returns fixture responses for every proxy endpoint without calling fetch', async () => {
      const health = await client.getHealth()
      expect(health.status).toBe('ok')
      expect(health.services.coingecko).toBe(true)

      const prices = await client.getPrices([MOCK_MINTS.WIF, MOCK_MINTS.BONK])
      expect(prices.network).toBe('solana')
      expect(prices.prices[MOCK_MINTS.WIF].priceUsd).toBeTruthy()

      const pools = await client.getPools([MOCK_MINTS.WIF])
      expect(pools.tokens[MOCK_MINTS.WIF].symbol).toBe('WIF')

      const fiat = await client.getFiatRates(['usd', 'eur', 'try'])
      expect(fiat.base).toBe('usd-coin')
      expect(fiat.rates.usd).toBe(1)
      expect(fiat.rates.eur).toBeGreaterThan(0)
      expect(fiat.rates.try).toBeGreaterThan(0)

      const swap = await client.buildSwap({
        amount: '1000000',
        inputMint: MOCK_MINTS.WIF,
        maxAccounts: '64',
        outputMint: MOCK_MINTS.USDC,
        slippageBps: '100',
        taker: 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ',
      })
      expect(swap.swapMode).toBe('ExactIn')
      expect(swap.swapInstruction.programId).toBeTruthy()

      const sim = await client.rpc('simulateTransaction', ['AAAA', { encoding: 'base64' }])
      expect(sim).toMatchObject({ value: { err: null } })

      const batch = await client.rpcBatch([
        { id: 1, jsonrpc: '2.0', method: 'getBalance', params: ['GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'] },
      ])
      expect(batch).toHaveLength(1)
    })
  })

  describe('live fetch mode', () => {
    it('builds correct URLs and parses JSON responses', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ base: 'usd-coin', cached: false, lastUpdatedAt: 1, rates: { usd: 1 } }), {
          headers: { 'Content-Type': 'application/json' },
          status: 200,
        }),
      )

      const client = createProxyClient({
        baseUrl: 'https://proxy.example.com/',
        fetchFn: fetchMock,
        useMocks: false,
      })

      const fiat = await client.getFiatRates(['usd', 'try'])
      expect(fiat.rates.usd).toBe(1)
      expect(fetchMock).toHaveBeenCalledWith(
        'https://proxy.example.com/cg/fiat?vs=usd%2Ctry',
        expect.objectContaining({
          headers: expect.objectContaining({ Accept: 'application/json' }),
        }),
      )
    })

    it('throws typed ProxyApiError when proxy returns ApiErrorResponse', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } }), {
          headers: { 'Content-Type': 'application/json' },
          status: 429,
        }),
      )

      const client = createProxyClient({
        baseUrl: 'https://proxy.example.com',
        fetchFn: fetchMock,
        useMocks: false,
      })

      await expect(client.getHealth()).rejects.toMatchObject({
        code: 'RATE_LIMITED',
        name: 'ProxyApiError',
        status: 429,
      })
      await expect(Promise.reject(new ProxyApiError(400, 'BAD_REQUEST', 'bad'))).rejects.toBeInstanceOf(ProxyApiError)
    })
  })
})
