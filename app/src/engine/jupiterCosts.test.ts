import { describe, expect, it, vi } from 'vitest'
import { MOCK_MINTS } from '@/src/api'
import { JupBuildQuery } from '@/src/api/contract'
import { ProxyApiError, ProxyClient } from '@/src/api/proxyClient'
import {
  fetchJupiterCosts,
  MAX_QUOTE_CANDIDATES,
  NATIVE_SOL_MINT,
  selectQuoteCandidates,
  TokenMarketSnapshot,
  WalletTokenHolding,
} from '@/src/engine'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const TAKER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const REQUIRED_USDC = 100_000n // 0.10 USDC

function market(priceUsd: number | null, liquidityUsd = 8_000_000): TokenMarketSnapshot {
  return { coingeckoListed: true, liquidityUsd, priceChange24hPct: 1, priceUsd, volume24hUsd: 1_000_000 }
}

function holding(mint: string, symbol: string, uiBalance: number, decimals = 6): WalletTokenHolding {
  return { decimals, mint, name: symbol, symbol, uiBalance }
}

/** Fake `/jup/build`: echoes the requested amount and returns the given output / minimum output. */
function jupResponse(query: JupBuildQuery, outAmount = '102000', threshold = '101000') {
  return {
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: threshold,
    outAmount,
    outputMint: query.outputMint,
    swapMode: 'ExactIn',
  }
}

function makeClient(buildSwap: (query: JupBuildQuery) => Promise<unknown>) {
  const fn = vi.fn(buildSwap)
  return { buildSwap: fn, client: { buildSwap: fn } as unknown as ProxyClient }
}

describe('selectQuoteCandidates', () => {
  it('keeps only priced, unlocked tokens whose balance covers the payment, ordered by value', () => {
    const holdings = [
      holding(MOCK_MINTS.WIF, 'WIF', 1), // $2.45
      holding(MOCK_MINTS.BONK, 'BONK', 10_000_000, 5), // $280
      holding(MOCK_MINTS.POPCAT, 'POPCAT', 0.1, 9), // $0.072 < $0.10 payment
      holding('NoPrice111111111111111111111111111111111111', 'NOPX', 100),
      { ...holding(NATIVE_SOL_MINT, 'SOL', 1, 9), isNativeSol: true },
    ]
    const markets = {
      [MOCK_MINTS.WIF]: market(2.45),
      [MOCK_MINTS.BONK]: market(0.000028),
      [MOCK_MINTS.POPCAT]: market(0.72),
      [NATIVE_SOL_MINT]: market(185),
    }

    const candidates = selectQuoteCandidates(holdings, markets, 0.1)

    expect(candidates.map((c) => c.symbol)).toEqual(['BONK', 'WIF'])
  })

  it(`limits candidates to ${MAX_QUOTE_CANDIDATES}`, () => {
    const holdings = Array.from({ length: 8 }, (_, i) => holding(`Mint${i}${'1'.repeat(39)}`, `T${i}`, 10 + i))
    const markets = Object.fromEntries(holdings.map((h) => [h.mint, market(1)]))

    expect(selectQuoteCandidates(holdings, markets, 0.1)).toHaveLength(MAX_QUOTE_CANDIDATES)
  })
})

describe('fetchJupiterCosts', () => {
  it('computes net cost as quoted input value minus the expected change', async () => {
    const { buildSwap, client } = makeClient(async (query) => jupResponse(query))

    const results = await fetchJupiterCosts({
      client,
      delayFn: async () => {},
      holdings: [holding(MOCK_MINTS.WIF, 'WIF', 10)],
      marketByMint: { [MOCK_MINTS.WIF]: market(2.45) },
      requiredOutputBaseUnits: REQUIRED_USDC,
      targetAmountUsd: 0.1,
      taker: TAKER,
    })

    // 0.10 USDC × 1.02 buffer / $2.45 = 0.041633 WIF (rounded up to base units).
    expect(buildSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '41633',
        inputMint: MOCK_MINTS.WIF,
        outputMint: USDC_MAINNET_MINT,
        taker: TAKER,
      }),
    )
    const result = results[MOCK_MINTS.WIF]
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.inputAmountUi).toBeCloseTo(0.041633, 6)
    expect(result.inputValueUsd).toBeCloseTo(0.10200085, 6)
    expect(result.changeUsd).toBeCloseTo(0.002, 6)
    expect(result.netCostUsd).toBeCloseTo(0.10000085, 6)
  })

  it('records a missing Jupiter route per token without hiding the others', async () => {
    const { client } = makeClient(async (query) => {
      if (query.inputMint === MOCK_MINTS.POPCAT) {
        throw new ProxyApiError(400, 'UPSTREAM_BAD_REQUEST', 'No routes found')
      }
      return jupResponse(query)
    })

    const results = await fetchJupiterCosts({
      client,
      delayFn: async () => {},
      holdings: [holding(MOCK_MINTS.WIF, 'WIF', 10), holding(MOCK_MINTS.POPCAT, 'POPCAT', 100, 9)],
      marketByMint: { [MOCK_MINTS.POPCAT]: market(0.72), [MOCK_MINTS.WIF]: market(2.45) },
      requiredOutputBaseUnits: REQUIRED_USDC,
      targetAmountUsd: 0.1,
      taker: TAKER,
    })

    expect(results[MOCK_MINTS.WIF].ok).toBe(true)
    expect(results[MOCK_MINTS.POPCAT]).toEqual({ ok: false, reason: 'No Jupiter route for this token' })
  })

  it('quotes sequentially, spaced for the Jupiter 1 req/s limit, and reports progress', async () => {
    const events: string[] = []
    const { client } = makeClient(async (query) => {
      events.push(`quote:${query.inputMint.slice(0, 4)}`)
      return jupResponse(query)
    })
    const delayFn = vi.fn(async (ms: number) => {
      events.push(`wait:${ms}`)
    })
    const onProgress = vi.fn()

    await fetchJupiterCosts({
      client,
      delayFn,
      holdings: [holding(MOCK_MINTS.WIF, 'WIF', 100), holding(MOCK_MINTS.POPCAT, 'POPCAT', 10, 9)],
      marketByMint: { [MOCK_MINTS.POPCAT]: market(0.72), [MOCK_MINTS.WIF]: market(2.45) },
      onProgress,
      requiredOutputBaseUnits: REQUIRED_USDC,
      targetAmountUsd: 0.1,
      taker: TAKER,
    })

    expect(events).toEqual(['quote:EKpQ', 'wait:1100', 'quote:7GCi'])
    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ])
  })

  it('makes no Jupiter calls when no token can cover the payment', async () => {
    const { buildSwap, client } = makeClient(async (query) => jupResponse(query))

    const results = await fetchJupiterCosts({
      client,
      holdings: [holding(MOCK_MINTS.WIF, 'WIF', 0.01)],
      marketByMint: { [MOCK_MINTS.WIF]: market(2.45) },
      requiredOutputBaseUnits: REQUIRED_USDC,
      targetAmountUsd: 0.1,
      taker: TAKER,
    })

    expect(results).toEqual({})
    expect(buildSwap).not.toHaveBeenCalled()
  })
})
