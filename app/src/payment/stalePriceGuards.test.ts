import {
  type Address,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase64Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, type ProxyClient } from '@/src/api'
import type { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import { fetchJupiterCosts, rankTokens, type TokenMarketSnapshot, type WalletTokenHolding } from '@/src/engine'
import {
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  executeConfirmPayment,
  executeSplitPayment,
  executeTwoTxFallbackPayment,
  executeUsdcPayment,
  JUPITER_V6_PROGRAM_ADDRESS,
  PRICE_MOVED_REVIEW_MESSAGE,
  quoteForToken,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { REQUIRED_WALLET_CHAIN } from '@/src/wallet'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const base64Decoder = getBase64Decoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()
const noDelay = vi.fn(async () => {})

let payerKeyPair: CryptoKeyPair
let payerAddress: Address

beforeAll(async () => {
  payerKeyPair = await generateKeyPair()
  payerAddress = await getAddressFromPublicKey(payerKeyPair.publicKey)
})

async function signWire(wireBytes: Uint8Array): Promise<Uint8Array> {
  const decoded = transactionDecoder.decode(wireBytes)
  const signature = await signBytes(payerKeyPair.privateKey, decoded.messageBytes)
  return new Uint8Array(
    transactionEncoder.encode({
      ...decoded,
      signatures: { ...decoded.signatures, [payerAddress]: signature },
    }),
  )
}

function makeJupBuild(query: JupBuildQuery, overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 17) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [{ accounts: [], data: 'A3gRAAAAAAAA', programId: COMPUTE_BUDGET_PROGRAM_ADDRESS }],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '101000',
    otherInstructions: [],
    outAmount: '102000',
    outputMint: query.outputMint,
    priceImpactPct: '0.001',
    routePlan: [],
    setupInstructions: [],
    slippageBps: Number(query.slippageBps ?? '100'),
    swapInstruction: {
      accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
      data: base64Decoder.decode(Uint8Array.from([0xaa, 0xbb])),
      programId: JUPITER_V6_PROGRAM_ADDRESS,
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
    ...overrides,
  }
}

function makeClient(buildSwap: ProxyClient['buildSwap']): ProxyClient {
  const base = createProxyClient({ useMocks: true })
  return {
    ...base,
    buildSwap,
    rpc: (async (method: string) => {
      if (method === 'getTokenAccountsByOwner') {
        return {
          value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '500000', decimals: 6 } } } } } }],
        }
      }
      return { context: { slot: 1 }, value: { err: null, logs: [] } }
    }) as ProxyClient['rpc'],
  }
}

describe('Fix 3A — quoteForToken oversized ExactIn resize & priceImpactPct cap', () => {
  it('re-sizes input once via Jupiter implied rate (rounding UP with slippage margin) when outAmount exceeds required by >10%', async () => {
    // Stale CoinGecko price says $0.50, while real Jupiter price is $2.50 (5x higher!).
    // Initial request for 0.10 USDC (+2% buffer): ceil(100_000 * 1.02 / 0.5) = 204_000 base units -> 510_000 USDC out!
    const seenAmounts: string[] = []
    const buildSwap = vi.fn(async (query: JupBuildQuery) => {
      seenAmounts.push(query.amount)
      const inUnits = BigInt(query.amount)
      // Real market: 1 token (1e6) = 2.50 USDC (2.5e6) -> out = in * 5 / 2
      const out = (inUnits * 5n) / 2n
      const threshold = (out * 99n) / 100n
      // Simulate high price impact ONLY on the oversized 5x initial quote; resized quote is clean.
      const impact = seenAmounts.length === 1 ? '0.08' : '0.004'
      return makeJupBuild(query, {
        otherAmountThreshold: threshold.toString(),
        outAmount: out.toString(),
        priceImpactPct: impact,
      })
    })

    const quote = await quoteForToken({
      client: makeClient(buildSwap),
      delayFn: noDelay,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 0.5,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      slippageBps: 100,
      taker: payerAddress,
    })

    expect(seenAmounts).toHaveLength(2)
    expect(seenAmounts[0]).toBe('204000')
    // Implied rate: 204_000 / 510_000 = 0.4; target with 100 bps slippage + 1% headroom:
    // ceil(100_000 * 204_000 * 101 * 10_000 / (510_000 * 100 * 9_900)) = ceil(40_808.08...) = 40_809
    expect(seenAmounts[1]).toBe('40809')
    expect(quote.inputAmountBaseUnits).toBe('40809')
    expect(BigInt(quote.minOutputBaseUnits)).toBeGreaterThanOrEqual(100_000n)
    expect(BigInt(quote.expectedOutputBaseUnits)).toBeLessThanOrEqual(110_000n)
  })

  it('does NOT trigger extra re-quote when outAmount is within +10% and priceImpactPct <= 5%', async () => {
    const buildSwap = vi.fn(async (query: JupBuildQuery) =>
      makeJupBuild(query, {
        otherAmountThreshold: '108900',
        outAmount: '110000', // exactly +10%
        priceImpactPct: '0.049', // 4.9% <= 5%
      }),
    )

    const quote = await quoteForToken({
      client: makeClient(buildSwap),
      delayFn: noDelay,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: payerAddress,
    })

    expect(buildSwap).toHaveBeenCalledTimes(1)
    expect(quote.expectedOutputBaseUnits).toBe('110000')
  })

  it('rejects quotes whose priceImpactPct exceeds 5% (or is malformed) without retrying larger buffers', async () => {
    for (const badImpact of ['0.0501', '0.2722', '-0.10', 'NaN']) {
      const buildSwap = vi.fn(async (query: JupBuildQuery) =>
        makeJupBuild(query, {
          otherAmountThreshold: '101000',
          outAmount: '102000',
          priceImpactPct: badImpact,
        }),
      )

      await expect(
        quoteForToken({
          client: makeClient(buildSwap),
          delayFn: noDelay,
          inputDecimals: 6,
          inputMint: MOCK_MINTS.WIF,
          inputPriceUsd: 2.0,
          outputMint: USDC_MAINNET_MINT,
          requiredOutputBaseUnits: 100_000n,
          taker: payerAddress,
        }),
      ).rejects.toThrow(/price impact|priceImpactPct/i)
      expect(buildSwap).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects when the single re-sized quote still returns >10% oversized output', async () => {
    const buildSwap = vi.fn(async (query: JupBuildQuery) =>
      makeJupBuild(query, {
        otherAmountThreshold: '495000',
        outAmount: '500000',
        priceImpactPct: '0.001',
      }),
    )

    await expect(
      quoteForToken({
        client: makeClient(buildSwap),
        delayFn: noDelay,
        inputDecimals: 6,
        inputMint: MOCK_MINTS.WIF,
        inputPriceUsd: 2.0,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: 100_000n,
        taker: payerAddress,
      }),
    ).rejects.toThrow(/still exceeds required output/)
    expect(buildSwap).toHaveBeenCalledTimes(2)
  })
})

describe('Fix 3B — Ranking stale CoinGecko price divergence (>25%) guard', () => {
  const STALE_MINT = MOCK_MINTS.POPCAT
  const FRESH_MINT = MOCK_MINTS.WIF

  const holdings: WalletTokenHolding[] = [
    { decimals: 6, mint: STALE_MINT, name: 'StaleCoin', symbol: 'STALE', uiBalance: 100 },
    { decimals: 6, mint: FRESH_MINT, name: 'FreshCoin', symbol: 'FRESH', uiBalance: 100 },
  ]
  const marketByMint: Record<string, TokenMarketSnapshot> = {
    [FRESH_MINT]: {
      coingeckoListed: true,
      liquidityUsd: 8_000_000,
      priceChange24hPct: 0,
      priceUsd: 2.0,
      volume24hUsd: 2_000_000,
    },
    [STALE_MINT]: {
      coingeckoListed: true,
      liquidityUsd: 8_000_000,
      priceChange24hPct: 0,
      // Stale CoinGecko price: $0.10, while Jupiter trades it at $1.00 (90% lower than Jupiter!)
      priceUsd: 0.1,
      volume24hUsd: 2_000_000,
    },
  }

  it('uses Jupiter implied rate on >25% divergence, never yields negative netCostUsd, adds reason line, and never beats a freshly priced coin', async () => {
    const buildSwap = vi.fn(async (query: JupBuildQuery) => {
      const inUnits = BigInt(query.amount)
      if (query.inputMint === STALE_MINT) {
        // Real price on Jupiter: $1.00/token -> 1:1 with USDC
        const out = inUnits
        return makeJupBuild(query, {
          otherAmountThreshold: ((out * 99n) / 100n).toString(),
          outAmount: out.toString(),
          priceImpactPct: '0.002',
        })
      }
      // Fresh coin: $2.00/token with 0.3% swap cost
      const out = (inUnits * 2000n * 997n) / 1_000_000n
      return makeJupBuild(query, {
        otherAmountThreshold: ((out * 99n) / 100n).toString(),
        outAmount: out.toString(),
        priceImpactPct: '0.002',
      })
    })

    const costs = await fetchJupiterCosts({
      client: makeClient(buildSwap),
      delayFn: noDelay,
      holdings,
      marketByMint,
      requiredOutputBaseUnits: 1_000_000n,
      taker: payerAddress,
      targetAmountUsd: 1.0,
    })

    const staleCost = costs[STALE_MINT]
    const freshCost = costs[FRESH_MINT]
    expect(staleCost.ok).toBe(true)
    expect(freshCost.ok).toBe(true)
    if (!staleCost.ok || !freshCost.ok) return

    expect(staleCost.priceDiverged).toBe(true)
    expect(staleCost.netCostUsd).toBeGreaterThanOrEqual(1.0)
    expect(freshCost.priceDiverged).toBe(false)

    const ranked = rankTokens({
      holdings,
      jupiterCostByMint: costs,
      marketByMint,
      targetAmountUsd: 1.0,
    })

    // Fresh coin MUST win #1 ahead of stale-price coin!
    expect(ranked[0].mint).toBe(FRESH_MINT)
    expect(ranked[1].mint).toBe(STALE_MINT)
    expect(ranked[1].paymentCost).toBeGreaterThanOrEqual(1.0)
    expect(ranked[1].riskLabel).not.toBe('green')
    expect(ranked[1].reasons.some((r) => r.includes('>25%') && r.includes('Jupiter rate'))).toBe(true)
  })

  it('guards rankTokens directly against a negative netCostUsd from a caller', () => {
    const ranked = rankTokens({
      holdings,
      jupiterCostByMint: {
        [FRESH_MINT]: { changeUsd: 0.02, inputAmountUi: 0.51, inputValueUsd: 1.023, netCostUsd: 1.003, ok: true },
        [STALE_MINT]: { changeUsd: 0.05, inputAmountUi: 1.05, inputValueUsd: 0.01, netCostUsd: -0.04, ok: true },
      },
      marketByMint,
      targetAmountUsd: 1.0,
    })

    expect(ranked[0].mint).toBe(FRESH_MINT)
    expect(ranked[1].mint).toBe(STALE_MINT)
    expect(ranked[1].paymentCost).toBeGreaterThanOrEqual(1.0)
    expect(ranked[1].reasons.some((r) => r.includes('Jupiter rate'))).toBe(true)
  })
})

describe('Fix 3C — Sending re-quote >5% input drift guard', () => {
  const req = { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT }

  it('fails safely with "Price moved, please review again." when fresh input exceeds confirmed input by >5%', async () => {
    const signTransactions = vi.fn()
    // For $0.10 at $2.00 + 2% buffer -> 51_000 base units requested.
    // Confirmed input was 48_000 -> 51_000 is +6.25% (> 5%)!
    const client = makeClient(async (q) => makeJupBuild(q))

    await expect(
      executeConfirmPayment({
        client,
        confirmedInputAmountBaseUnits: 48_000n,
        delayFn: noDelay,
        request: req,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        tokenMetadata: { decimals: 6, priceUsd: 2.0 },
        wallet: {
          account: { address: payerAddress, label: 'Test' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(PRICE_MOVED_REVIEW_MESSAGE)

    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('fails safely when refreshQuoteBeforeSign drifts >5% above the initial sending quote', async () => {
    const signTransactions = vi.fn()
    let nowCall = 0
    // First nowFn() records initialQuote.quotedAtMs = 1_000; subsequent calls return 25_000 so refreshQuoteBeforeSign runs.
    const nowFn = () => (++nowCall === 1 ? 1_000 : 25_000)

    let phase: 'initial' | 'refresh' = 'initial'
    // CoinGecko price is $1.00 (asks for 102_000 units).
    // During initial quote, Jupiter trades at $2.50 -> quoteForToken resizes down to 40_809 units.
    // On refresh (24s later), market drops to $2.00 -> quoteForToken resizes down to 51_011 units (+25% > 5%)!
    let buildCalls = 0
    const client = makeClient(async (q) => {
      buildCalls++
      if (buildCalls > 2) phase = 'refresh'
      const inUnits = BigInt(q.amount)
      const out = phase === 'initial' ? (inUnits * 5n) / 2n : inUnits * 2n
      const threshold = (out * 99n) / 100n
      return makeJupBuild(q, {
        otherAmountThreshold: threshold.toString(),
        outAmount: out.toString(),
      })
    })

    await expect(
      executeConfirmPayment({
        client,
        delayFn: noDelay,
        nowFn,
        request: req,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        tokenMetadata: { decimals: 6, priceUsd: 1.0 },
        wallet: {
          account: { address: payerAddress, label: 'Test' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(PRICE_MOVED_REVIEW_MESSAGE)

    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('allows a sending re-quote within <=5% upward drift (and any favorable downward move)', async () => {
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => [await signWire(payloads[0])])
    const client = makeClient(async (q) => makeJupBuild(q))

    // 51_000 vs confirmed 49_000 = +4.08% (<= 5%) -> accepted!
    const result = await executeConfirmPayment({
      client,
      confirmedInputAmountBaseUnits: 49_000n,
      delayFn: noDelay,
      request: req,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      tokenMetadata: { decimals: 6, priceUsd: 2.0 },
      wallet: {
        account: { address: payerAddress, label: 'Test' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(result.simulated).toBe(true)
    expect(signTransactions).toHaveBeenCalledTimes(1)
  })

  it('enforces the >5% input drift guard in two-tx fallback, USDC top-up, and split payment flows', async () => {
    const signTransactions = vi.fn()
    const client = makeClient(async (q) => makeJupBuild(q, { otherAmountThreshold: '255000', outAmount: '260000' }))
    const wallet = {
      account: { address: payerAddress, label: 'Test' },
      chain: REQUIRED_WALLET_CHAIN,
      signTransactions,
    }
    const halfReq = { amount: '0.50', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT }

    await expect(
      executeTwoTxFallbackPayment({
        client: makeClient(async (q) => makeJupBuild(q, { otherAmountThreshold: '505000', outAmount: '510000' })),
        confirmedInputAmountBaseUnits: 200_000n, // fresh is ~255_000 (+27.5%)
        delayFn: noDelay,
        request: halfReq,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        tokenMetadata: { decimals: 6, priceUsd: 2.0 },
        wallet,
      }),
    ).rejects.toThrow(PRICE_MOVED_REVIEW_MESSAGE)

    await expect(
      executeUsdcPayment({
        client,
        delayFn: noDelay,
        request: halfReq,
        simulateOnly: true,
        topUp: {
          confirmedInputAmountBaseUnits: 100_000n, // fresh is ~127_500 (+27.5%)
          mint: MOCK_MINTS.WIF,
          shareBaseUnits: 250_000n,
          tokenMetadata: { decimals: 6, priceUsd: 2.0 },
        },
        wallet,
      }),
    ).rejects.toThrow(PRICE_MOVED_REVIEW_MESSAGE)

    await expect(
      executeSplitPayment({
        client,
        delayFn: noDelay,
        legs: [
          {
            confirmedInputAmountBaseUnits: 100_000n,
            mint: MOCK_MINTS.WIF,
            shareBaseUnits: 250_000n,
            tokenMetadata: { decimals: 6, priceUsd: 2.0 },
          },
          {
            confirmedInputAmountBaseUnits: 9_000_000_000n,
            mint: MOCK_MINTS.BONK,
            shareBaseUnits: 250_000n,
            tokenMetadata: { decimals: 5, priceUsd: 0.000028 },
          },
        ],
        request: halfReq,
        simulateOnly: true,
        wallet,
      }),
    ).rejects.toThrow(PRICE_MOVED_REVIEW_MESSAGE)

    expect(signTransactions).not.toHaveBeenCalled()
  })
})
