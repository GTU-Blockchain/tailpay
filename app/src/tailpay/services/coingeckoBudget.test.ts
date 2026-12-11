/**
 * CoinGecko call budget: how many `/cg/*` proxy calls each tailpay screen makes.
 * Runs the screens' real data functions against a fake proxy that counts calls.
 * The numbers are written up in docs/TECHNICAL.md "CoinGecko çağrı bütçesi".
 */
import { describe, expect, it, vi } from 'vitest'
import type { CgFiatResponse, CgPoolsResponse, CgPricesResponse, JupBuildQuery } from '@/src/api/contract'
import type { ProxyClient } from '@/src/api/proxyClient'
import { COINGECKO_MAX_ADDRESSES_PER_CALL } from '@/src/engine'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { COIN_DEFS } from '../data/coins'
import { fetchLiveQuotes } from './liveQuotes'
import { fetchLiveRate } from './liveRequest'
import { loadLiveWallet } from './liveWallet'
import { parsePayLink } from './payRequest'

const OWNER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const SHOP = 'Shop111111111111111111111111111111111111111'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'

function fakeMint(i: number): string {
  return `Mint${String(i).padStart(3, '0')}`.padEnd(44, '1')
}

function tokenAccount(mint: string, amount: string, decimals: number) {
  return {
    account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals } } } } },
    pubkey: `acct-${mint}`,
  }
}

interface WalletShape {
  lamports: number
  mints: string[]
}

/** A proxy that answers RPC and Jupiter, and counts every CoinGecko call. */
function countingProxy(wallet: WalletShape) {
  const rpc = vi.fn(async (method: string): Promise<unknown> => {
    if (method === 'getBalance') return { context: { slot: 1 }, value: wallet.lamports }
    if (method === 'getTokenAccountsByOwner') {
      return {
        context: { slot: 1 },
        value: [
          tokenAccount(USDC_MAINNET_MINT, '5000000', 6),
          ...wallet.mints.map((m) => tokenAccount(m, '1000000000', 6)),
        ],
      }
    }
    throw new Error(`unexpected rpc ${method}`)
  })
  const getPools = vi.fn(async (addresses: string[]): Promise<CgPoolsResponse> => ({
    cached: false,
    network: 'solana',
    tokens: {},
  }))
  const getPrices = vi.fn(async (addresses: string[]): Promise<CgPricesResponse> => ({
    cached: false,
    network: 'solana',
    // Only WIF is priced, so a payment quotes exactly one candidate.
    prices: Object.fromEntries(
      addresses
        .filter((a) => a === WIF)
        .map((a) => [
          a,
          { address: a, h24PriceChangePercentage: null, h24VolumeUsd: null, priceUsd: '2.00', totalReserveInUsd: null },
        ]),
    ),
  }))
  const getFiatRates = vi.fn(
    async (): Promise<CgFiatResponse> =>
      ({ cached: false, rates: { eur: 0.92, try: 34.1, usd: 1 } }) as unknown as CgFiatResponse,
  )
  const buildSwap = vi.fn(async (query: JupBuildQuery) => ({
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '101000',
    outAmount: '102000',
    outputMint: query.outputMint,
    swapMode: 'ExactIn',
  }))
  const client = { buildSwap, getFiatRates, getPools, getPrices, rpc } as unknown as ProxyClient
  const cgCalls = () => ({
    fiat: getFiatRates.mock.calls.length,
    pools: getPools.mock.calls.length,
    prices: getPrices.mock.calls.length,
  })
  const reset = () => [getPools, getPrices, getFiatRates, buildSwap].forEach((fn) => fn.mockClear())
  return { buildSwap, cgCalls, client, getPools, getPrices, reset }
}

function payRequest() {
  const res = parsePayLink(`solana:${SHOP}?amount=0.10&spl-token=${USDC_MAINNET_MINT}`, true)
  if (!res.ok) throw new Error(res.message)
  return res.request
}

describe('CoinGecko call budget', () => {
  it('Home: one pools call and one prices call for a small wallet, plus one for SOL', async () => {
    const proxy = countingProxy({ lamports: 29_000_000, mints: [BONK, WIF] })

    await loadLiveWallet(proxy.client, OWNER)

    expect(proxy.cgCalls()).toEqual({ fiat: 0, pools: 1, prices: 2 })
    // USDC is the payment currency: never sent to CoinGecko.
    expect(proxy.getPools.mock.calls[0][0]).toEqual([BONK, WIF])
    expect(proxy.getPrices.mock.calls[1][0]).toHaveLength(1) // wrapped SOL
  })

  it('Home: no SPL tokens and no SOL means no CoinGecko calls', async () => {
    const proxy = countingProxy({ lamports: 0, mints: [] })

    await loadLiveWallet(proxy.client, OWNER)

    expect(proxy.cgCalls()).toEqual({ fiat: 0, pools: 0, prices: 0 })
  })

  it(`Home: a wallet past ${COINGECKO_MAX_ADDRESSES_PER_CALL} tokens splits into batches`, async () => {
    const mints = Array.from({ length: COINGECKO_MAX_ADDRESSES_PER_CALL + 1 }, (_, i) => fakeMint(i))
    const proxy = countingProxy({ lamports: 0, mints })

    await loadLiveWallet(proxy.client, OWNER)

    expect(proxy.cgCalls()).toEqual({ fiat: 0, pools: 2, prices: 2 })
  })

  it('Quoting: reads the wallet again (one pools, one prices); Jupiter quotes cost no CoinGecko calls', async () => {
    const proxy = countingProxy({ lamports: 29_000_000, mints: [BONK, WIF] })

    const quotes = await fetchLiveQuotes(proxy.client, OWNER, payRequest(), COIN_DEFS)

    expect(proxy.buildSwap).toHaveBeenCalledTimes(1)
    expect(quotes.length).toBeGreaterThan(0)
    // Quoting does not ask for the SOL price: SOL is locked and never quoted.
    expect(proxy.cgCalls()).toEqual({ fiat: 0, pools: 1, prices: 1 })
  })

  it('Request money: one fiat call per rate load', async () => {
    const proxy = countingProxy({ lamports: 0, mints: [] })

    await fetchLiveRate(proxy.client, 'USD')
    await fetchLiveRate(proxy.client, 'TRY')

    // The app asks for all three currencies each time; the proxy caches that one key for 5 minutes.
    expect(proxy.cgCalls()).toEqual({ fiat: 2, pools: 0, prices: 0 })
  })
})
