import { describe, expect, it, vi } from 'vitest'
import { MOCK_MINTS } from '@/src/api'
import { CgPoolsResponse, CgPricesResponse, TokenPoolsData } from '@/src/api/contract'
import { ProxyClient } from '@/src/api/proxyClient'
import {
  COINGECKO_MAX_ADDRESSES_PER_CALL,
  fetchLiveWalletData,
  NATIVE_SOL_MINT,
  rankTokens,
  SPL_TOKEN_PROGRAM_ID,
} from '@/src/engine'

const OWNER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const NOW_MS = Date.parse('2026-12-09T00:00:00Z')
const UNKNOWN_MINT = 'Unkn0wnMint1111111111111111111111111111111'

function tokenAccount(mint: string, amount: string, decimals: number) {
  return {
    account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals } } } } },
    pubkey: `acct-${mint}-${amount}`,
  }
}

function poolData(address: string, overrides: Partial<TokenPoolsData> = {}): TokenPoolsData {
  return {
    address,
    coingeckoCoinId: 'dogwifcoin',
    decimals: 6,
    imageUrl: null,
    name: 'dogwifhat',
    priceUsd: '1.00',
    symbol: 'WIF',
    topPools: [
      {
        dex: 'raydium',
        name: 'WIF / SOL',
        poolAddress: 'pool-1',
        poolCreatedAt: '2025-12-09T00:00:00Z',
        priceChangePercentage: { d7: null, h1: null, h24: '-3.5', h6: null, m15: null, m30: null, m5: null },
        reserveInUsd: '7000000',
        volume24hUsd: '12000000',
      },
    ],
    totalReserveInUsd: '8000000',
    volume24hUsd: '15000000',
    ...overrides,
  }
}

interface FakeClientOptions {
  lamports?: number
  accounts?: unknown[]
  pools?: Record<string, TokenPoolsData>
  prices?: CgPricesResponse['prices']
}

function makeClient(options: FakeClientOptions = {}) {
  const rpc = vi.fn(async (method: string): Promise<unknown> => {
    if (method === 'getBalance') return { context: { slot: 1 }, value: options.lamports ?? 0 }
    if (method === 'getTokenAccountsByOwner') return { context: { slot: 1 }, value: options.accounts ?? [] }
    throw new Error(`unexpected rpc ${method}`)
  })
  const getPools = vi.fn(async (addresses: string[]): Promise<CgPoolsResponse> => ({
    cached: false,
    network: 'solana',
    tokens: Object.fromEntries(addresses.filter((a) => options.pools?.[a]).map((a) => [a, options.pools![a]] as const)),
  }))
  const getPrices = vi.fn(async (addresses: string[]): Promise<CgPricesResponse> => ({
    cached: false,
    network: 'solana',
    prices: Object.fromEntries(
      addresses.filter((a) => options.prices?.[a]).map((a) => [a, options.prices![a]] as const),
    ),
  }))
  const client = { getPools, getPrices, rpc } as unknown as ProxyClient
  return { client, getPools, getPrices, rpc }
}

describe('fetchLiveWalletData', () => {
  it('reads SOL and classic SPL balances through the proxy RPC', async () => {
    const { client, rpc } = makeClient({
      accounts: [tokenAccount(MOCK_MINTS.WIF, '18500000', 6)],
      lamports: 1_450_000_000,
      pools: { [MOCK_MINTS.WIF]: poolData(MOCK_MINTS.WIF) },
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(rpc).toHaveBeenCalledWith('getBalance', [OWNER, { commitment: 'confirmed' }])
    expect(rpc).toHaveBeenCalledWith('getTokenAccountsByOwner', [
      OWNER,
      { programId: SPL_TOKEN_PROGRAM_ID },
      { commitment: 'confirmed', encoding: 'jsonParsed' },
    ])
    expect(data.holdings).toEqual([
      { decimals: 9, isNativeSol: true, mint: NATIVE_SOL_MINT, name: 'Solana', symbol: 'SOL', uiBalance: 1.45 },
      { decimals: 6, mint: MOCK_MINTS.WIF, name: 'dogwifhat', symbol: 'WIF', uiBalance: 18.5 },
    ])
  })

  it('uses the fresh /cg/prices price and pool data for the market snapshot', async () => {
    const { client } = makeClient({
      accounts: [tokenAccount(MOCK_MINTS.WIF, '18500000', 6)],
      pools: { [MOCK_MINTS.WIF]: poolData(MOCK_MINTS.WIF, { priceUsd: '1.00' }) },
      prices: {
        [MOCK_MINTS.WIF]: {
          h24PriceChangePercentage: '4.75',
          h24VolumeUsd: '16000000',
          priceUsd: '2.45',
          totalReserveInUsd: '8500000',
        },
      },
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data.marketByMint[MOCK_MINTS.WIF]).toEqual({
      coingeckoListed: true,
      liquidityUsd: 8_500_000,
      poolAgeDays: 365,
      priceChange24hPct: 4.75,
      priceUsd: 2.45,
      volume24hUsd: 16_000_000,
    })
  })

  it('never uses the minutes-old pool price when the fresh price is missing', async () => {
    const { client } = makeClient({
      accounts: [tokenAccount(MOCK_MINTS.WIF, '18500000', 6)],
      pools: { [MOCK_MINTS.WIF]: poolData(MOCK_MINTS.WIF, { coingeckoCoinId: null, priceUsd: '2.40' }) },
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)
    const market = data.marketByMint[MOCK_MINTS.WIF]

    expect(market.priceUsd).toBeNull()
    expect(market.coingeckoListed).toBe(false)
    expect(market.liquidityUsd).toBe(8_000_000)
    expect(market.priceChange24hPct).toBe(-3.5)
  })

  it('sums accounts of the same mint and drops empty accounts, USDC and malformed entries', async () => {
    const { client, getPools, getPrices } = makeClient({
      accounts: [
        tokenAccount(MOCK_MINTS.WIF, '1000000', 6),
        tokenAccount(MOCK_MINTS.WIF, '500000', 6),
        tokenAccount(MOCK_MINTS.BONK, '0', 5),
        tokenAccount(MOCK_MINTS.USDC, '2000000', 6),
        tokenAccount(MOCK_MINTS.POPCAT, '12.5', 9),
        { account: { data: { parsed: { info: { mint: MOCK_MINTS.SKR } } } } },
      ],
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data.holdings.map((h) => [h.mint, h.uiBalance])).toEqual([[MOCK_MINTS.WIF, 1.5]])
    expect(data.usdcBalance).toBe(2)
    expect(data.usdcBalanceBaseUnits).toBe(2_000_000n)
    expect(getPools).toHaveBeenCalledWith([MOCK_MINTS.WIF])
    expect(getPrices).toHaveBeenCalledWith([MOCK_MINTS.WIF])
  })

  it('preserves exact USDC base units for values with float rounding error (e.g. $19.99)', async () => {
    const { client } = makeClient({
      accounts: [tokenAccount(MOCK_MINTS.USDC, '19990000', 6)],
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data.usdcBalance).toBe(19.99)
    expect(data.usdcBalanceBaseUnits).toBe(19_990_000n)
  })

  it('passes the CoinGecko logo URL through when there is one', async () => {
    const { client } = makeClient({
      accounts: [tokenAccount(MOCK_MINTS.WIF, '1000000', 6)],
      pools: { [MOCK_MINTS.WIF]: poolData(MOCK_MINTS.WIF, { imageUrl: 'https://example.com/wif.png' }) },
    })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data.holdings[0].imageUrl).toBe('https://example.com/wif.png')
  })

  it('keeps tokens unknown to CoinGecko with a shortened label and no market data', async () => {
    const { client } = makeClient({ accounts: [tokenAccount(UNKNOWN_MINT, '42', 0)] })

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data.holdings).toEqual([
      { decimals: 0, mint: UNKNOWN_MINT, name: 'Unkn…1111', symbol: 'Unkn…1111', uiBalance: 42 },
    ])
    expect(data.marketByMint[UNKNOWN_MINT]).toBeUndefined()

    const [ranked] = rankTokens({ holdings: data.holdings, marketByMint: data.marketByMint, targetAmountUsd: 0.1 })
    expect(ranked.paymentCost).toBeNull()
    expect(ranked.reasons).toContain('No CoinGecko reference price available')
  })

  it(`chunks CoinGecko calls to at most ${COINGECKO_MAX_ADDRESSES_PER_CALL} addresses`, async () => {
    const mints = Array.from({ length: 31 }, (_, i) => `Mint${String(i).padStart(2, '0')}${'1'.repeat(36)}`)
    const { client, getPools, getPrices } = makeClient({
      accounts: mints.map((mint) => tokenAccount(mint, '1', 0)),
    })

    await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(getPools.mock.calls.map(([batch]) => batch.length)).toEqual([30, 1])
    expect(getPrices.mock.calls.map(([batch]) => batch.length)).toEqual([30, 1])
  })

  it('skips CoinGecko entirely for an empty wallet', async () => {
    const { client, getPools, getPrices } = makeClient()

    const data = await fetchLiveWalletData(client, OWNER, NOW_MS)

    expect(data).toEqual({ holdings: [], marketByMint: {}, usdcBalance: 0, usdcBalanceBaseUnits: 0n })
    expect(getPools).not.toHaveBeenCalled()
    expect(getPrices).not.toHaveBeenCalled()
  })

  it('fails loudly on an invalid RPC response instead of showing an empty wallet', async () => {
    const { client, rpc } = makeClient()
    rpc.mockImplementation(async (method: string) => (method === 'getBalance' ? { value: 0 } : { value: null }))

    await expect(fetchLiveWalletData(client, OWNER, NOW_MS)).rejects.toThrow(/invalid getTokenAccountsByOwner/)
  })
})
