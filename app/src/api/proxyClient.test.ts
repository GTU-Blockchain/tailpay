import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProxyClient, DEFAULT_PROXY_URL, MOCK_MINTS, ProxyApiError } from '@/src/api'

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

describe('proxyClient when the network drops', () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
  const offline = () => Promise.reject(new TypeError('Unable to resolve host "tailpaysol.vercel.app"'))
  const waits: number[] = []
  const client = (fetchFn: typeof fetch, requestTimeoutMs?: number) =>
    createProxyClient({
      baseUrl: 'https://proxy.test',
      delayFn: async (ms) => void waits.push(ms),
      fetchFn,
      requestTimeoutMs,
      useMocks: false,
    })

  it('retries a request that never reached the proxy, e.g. right after the wallet hands the app back', async () => {
    waits.length = 0
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(offline)
      .mockImplementationOnce(offline)
      .mockResolvedValueOnce(ok({ id: 1, jsonrpc: '2.0', result: { value: { err: null } } }))
    await expect(client(fetchFn).rpc('simulateTransaction', ['AAAA'])).resolves.toEqual({ value: { err: null } })
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect(waits).toEqual([500, 1_000])
  })

  it('gives up after the last retry with a network error', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(offline)
    await expect(client(fetchFn).getHealth()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetchFn).toHaveBeenCalledTimes(4)
  })

  it('never retries an answer from the proxy, even an error', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'BAD_REQUEST', message: 'bad' } }), { status: 400 }),
      )
    await expect(client(fetchFn).getHealth()).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('aborts a stalled request and treats it as a network error', async () => {
    const stalls: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    const fetchFn = vi.fn(stalls)
    await expect(client(fetchFn, 10).getHealth()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Request timed out after 0.01 s',
    })
    expect(fetchFn).toHaveBeenCalledTimes(4)
  })
})

describe('proxyClient never resends a transaction by itself', () => {
  const offline = () => Promise.reject(new TypeError('Unable to resolve host "tailpaysol.vercel.app"'))
  const client = (fetchFn: typeof fetch, requestTimeoutMs?: number) =>
    createProxyClient({
      baseUrl: 'https://proxy.test',
      delayFn: async () => {},
      fetchFn,
      requestTimeoutMs,
      useMocks: false,
    })

  it('calls sendTransaction once on a network error: it may have landed, so the payment flow follows it up', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(offline)
    await expect(client(fetchFn).rpc('sendTransaction', ['AAAA'])).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('calls sendTransaction once when it times out', async () => {
    const stalls: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    const fetchFn = vi.fn(stalls)
    await expect(client(fetchFn, 10).rpc('sendTransaction', ['AAAA'])).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('does not retry status polls or a batch that sends', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(offline)
    await expect(client(fetchFn).rpc('getSignatureStatuses', [['sig']])).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    })
    await expect(
      client(fetchFn).rpcBatch([
        { id: 1, jsonrpc: '2.0', method: 'getBlockHeight', params: [] },
        { id: 2, jsonrpc: '2.0', method: 'sendTransaction', params: ['AAAA'] },
      ]),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('times out a response whose body stalls', async () => {
    const bodyStalls: typeof fetch = async (_url, init) =>
      ({
        json: () =>
          new Promise((_resolve, reject) =>
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
          ),
        ok: true,
        status: 200,
      }) as Response
    await expect(client(vi.fn(bodyStalls), 10).getHealth()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Request timed out after 0.01 s',
    })
  })
})

describe('proxyClient release HTTPS and dev fallback policy', () => {
  const originalProxyUrl = process.env.EXPO_PUBLIC_PROXY_URL

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalProxyUrl === undefined) {
      delete process.env.EXPO_PUBLIC_PROXY_URL
    } else {
      process.env.EXPO_PUBLIC_PROXY_URL = originalProxyUrl
    }
  })

  it('falls back to the local Android emulator HTTP proxy only in __DEV__', () => {
    vi.stubGlobal('__DEV__', true)
    delete process.env.EXPO_PUBLIC_PROXY_URL

    const devClient = createProxyClient({ useMocks: false })
    expect(devClient.baseUrl).toBe(DEFAULT_PROXY_URL)

    const customHttp = createProxyClient({ baseUrl: 'http://localhost:8787/', useMocks: false })
    expect(customHttp.baseUrl).toBe('http://localhost:8787')
  })

  it('falls back to the https production proxy (never 10.0.2.2) when the URL is missing in release builds', () => {
    vi.stubGlobal('__DEV__', false)
    delete process.env.EXPO_PUBLIC_PROXY_URL

    expect(createProxyClient({ useMocks: false }).baseUrl).toBe('https://tailpaysol.vercel.app')
  })

  it('rejects non-https proxy URLs in release builds', () => {
    vi.stubGlobal('__DEV__', false)

    for (const badUrl of [
      'http://10.0.2.2:8787',
      'http://tailpaysol.vercel.app',
      'ftp://tailpaysol.vercel.app',
      'not-a-url',
    ]) {
      expect(() => createProxyClient({ baseUrl: badUrl, useMocks: false })).toThrow(/https|invalid proxy url/i)
    }

    process.env.EXPO_PUBLIC_PROXY_URL = 'http://tailpaysol.vercel.app'
    expect(() => createProxyClient({ useMocks: false })).toThrow(/https/i)
  })

  it('accepts https proxy URLs in release builds and allows mock mode without a URL', () => {
    vi.stubGlobal('__DEV__', false)
    delete process.env.EXPO_PUBLIC_PROXY_URL

    const liveRelease = createProxyClient({ baseUrl: 'https://tailpaysol.vercel.app/', useMocks: false })
    expect(liveRelease.baseUrl).toBe('https://tailpaysol.vercel.app')

    process.env.EXPO_PUBLIC_PROXY_URL = 'https://tailpaysol.vercel.app'
    expect(createProxyClient({ useMocks: false }).baseUrl).toBe('https://tailpaysol.vercel.app')

    delete process.env.EXPO_PUBLIC_PROXY_URL
    const mockRelease = createProxyClient({ useMocks: true })
    expect(mockRelease.useMocks).toBe(true)
    expect(mockRelease.baseUrl).toBe('https://tailpaysol.vercel.app')
  })
})
