import { describe, expect, it } from 'vitest'
import {
  assessMarketRisk,
  DEEP_LIQUIDITY_USD,
  formatSignedPct,
  formatUsdAmount,
  getLiveTokenMetadata,
  MODERATE_LIQUIDITY_USD,
  isLockedToken,
  MOCK_WALLET_HOLDINGS,
  NATIVE_SOL_MINT,
  preselectCandidates,
  rankTokens,
  SKR_MINT,
  TokenScore,
  toSelectedToken,
  WalletTokenHolding,
  WSOL_MINT,
} from '@/src/engine'

describe('evaluation engine', () => {
  it('marks SOL, wSOL, and SKR as locked tokens', () => {
    expect(isLockedToken(NATIVE_SOL_MINT)).toBe(true)
    expect(isLockedToken(WSOL_MINT)).toBe(true)
    expect(isLockedToken(SKR_MINT)).toBe(true)
    expect(isLockedToken('Tok7Mint11111111111111111111111111111111111')).toBe(false)
  })

  it('preselectCandidates drops locked, dust, and illiquid tokens and caps at max=5', () => {
    const extraHoldings: WalletTokenHolding[] = [
      ...MOCK_WALLET_HOLDINGS,
      {
        decimals: 6,
        mint: 'DustMint11111111111111111111111111111111111',
        name: 'Dust',
        symbol: 'DUST',
        uiBalance: 0.001,
      },
      {
        decimals: 6,
        mint: 'IlliqMint1111111111111111111111111111111111',
        name: 'Illiq',
        symbol: 'ILLIQ',
        uiBalance: 1000,
      },
      {
        decimals: 6,
        mint: 'Tok4Mint11111111111111111111111111111111111',
        name: 'Tok4',
        symbol: 'TOK4',
        uiBalance: 100,
      },
      {
        decimals: 6,
        mint: 'Tok5Mint11111111111111111111111111111111111',
        name: 'Tok5',
        symbol: 'TOK5',
        uiBalance: 200,
      },
      {
        decimals: 6,
        mint: 'Tok6Mint11111111111111111111111111111111111',
        name: 'Tok6',
        symbol: 'TOK6',
        uiBalance: 300,
      },
    ]

    const candidates = preselectCandidates(extraHoldings, 5, {
      DustMint11111111111111111111111111111111111: {
        coingeckoListed: false,
        liquidityUsd: 50_000,
        priceChange24hPct: 0,
        priceUsd: 0.01,
        volume24hUsd: 10_000,
      },
      IlliqMint1111111111111111111111111111111111: {
        coingeckoListed: false,
        liquidityUsd: 500,
        priceChange24hPct: 0,
        priceUsd: 1,
        volume24hUsd: 100,
      },
      Tok4Mint11111111111111111111111111111111111: {
        coingeckoListed: true,
        liquidityUsd: 100_000,
        priceChange24hPct: 0,
        priceUsd: 1,
        volume24hUsd: 50_000,
      },
      Tok5Mint11111111111111111111111111111111111: {
        coingeckoListed: true,
        liquidityUsd: 100_000,
        priceChange24hPct: 0,
        priceUsd: 1,
        volume24hUsd: 50_000,
      },
      Tok6Mint11111111111111111111111111111111111: {
        coingeckoListed: true,
        liquidityUsd: 100_000,
        priceChange24hPct: 0,
        priceUsd: 1,
        volume24hUsd: 50_000,
      },
    })

    expect(candidates.length).toBeLessThanOrEqual(5)
    expect(candidates.some((t) => isLockedToken(t.mint))).toBe(false)
    expect(candidates.some((t) => t.symbol === 'DUST')).toBe(false)
    expect(candidates.some((t) => t.symbol === 'ILLIQ')).toBe(false)
  })

  it('rankTokens never recommends locked tokens first and always provides reasons', () => {
    const ranked = rankTokens({
      holdings: MOCK_WALLET_HOLDINGS,
      targetAmountUsd: 3.0,
    })

    expect(ranked.length).toBe(MOCK_WALLET_HOLDINGS.length)
    expect(ranked[0].locked).toBe(false)
    expect(ranked[0].paymentCost).not.toBeNull()

    for (const item of ranked) {
      expect(item.reasons.length).toBeGreaterThan(0)
    }

    const lockedEntries = ranked.filter((r) => r.locked)
    expect(lockedEntries.map((l) => l.symbol).sort()).toEqual(['SKR', 'SOL', 'wSOL'])
    // All locked entries are placed at the end
    expect(ranked.slice(-lockedEntries.length).every((r) => r.locked)).toBe(true)
  })

  it('rankTokens carries each holding decimals and CoinGecko priceUsd', () => {
    const ranked = rankTokens({
      holdings: MOCK_WALLET_HOLDINGS,
      targetAmountUsd: 0.1,
      marketByMint: {
        [MOCK_WALLET_HOLDINGS[0].mint]: {
          coingeckoListed: true,
          liquidityUsd: 8_000_000,
          priceChange24hPct: 1,
          priceUsd: 3.1,
          volume24hUsd: 1_000_000,
        },
      },
    })

    const priced = ranked.find((t) => t.mint === MOCK_WALLET_HOLDINGS[0].mint)!
    expect(priced.decimals).toBe(MOCK_WALLET_HOLDINGS[0].decimals)
    expect(priced.priceUsd).toBe(3.1)

    for (const item of ranked) {
      const holding = MOCK_WALLET_HOLDINGS.find((h) => h.mint === item.mint)!
      expect(item.decimals).toBe(holding.decimals)
      if (item.mint !== priced.mint) {
        expect(item.priceUsd).toBeNull()
      }
    }
  })

  describe('getLiveTokenMetadata', () => {
    const token: TokenScore = {
      costSource: 'jupiter',
      decimals: 6,
      locked: false,
      mint: MOCK_WALLET_HOLDINGS[0].mint,
      paymentCost: 0.1,
      priceUsd: 2.45,
      reasons: ['test'],
      referenceConfidence: 0.95,
      riskLabel: 'green',
      symbol: 'WIF',
    }

    it('returns decimals and priceUsd for live tokens', () => {
      expect(getLiveTokenMetadata(toSelectedToken(token, 'live'))).toEqual({ decimals: 6, priceUsd: 2.45 })
    })

    it('never returns metadata for mock tokens, missing prices, or no selection', () => {
      expect(getLiveTokenMetadata(toSelectedToken(token, 'mock'))).toBeUndefined()
      expect(getLiveTokenMetadata(toSelectedToken({ ...token, priceUsd: null }, 'live'))).toBeUndefined()
      expect(getLiveTokenMetadata(null)).toBeUndefined()
    })
  })

  describe('rankTokens with Jupiter costs', () => {
    const WIF = MOCK_WALLET_HOLDINGS[0]
    const BONK = MOCK_WALLET_HOLDINGS[1]
    const POPCAT = MOCK_WALLET_HOLDINGS[2]
    const quoted = (netCostUsd: number) =>
      ({ changeUsd: 0.002, inputAmountUi: 0.04, inputValueUsd: netCostUsd + 0.002, netCostUsd, ok: true }) as const

    it('ranks quoted tokens by real net cost ahead of estimates and shows the quote as a reason', () => {
      const ranked = rankTokens({
        holdings: MOCK_WALLET_HOLDINGS,
        jupiterCostByMint: { [BONK.mint]: quoted(0.1015), [WIF.mint]: quoted(0.1009) },
        targetAmountUsd: 0.1,
      })

      expect(ranked.slice(0, 3).map((t) => [t.symbol, t.costSource])).toEqual([
        ['WIF', 'jupiter'],
        ['BONK', 'jupiter'],
        ['POPCAT', 'estimate'],
      ])
      expect(ranked[0].paymentCost).toBe(0.1009)
      expect(ranked[0].reasons[0]).toMatch(
        /^Jupiter quote: sells 0\.0400 WIF ≈ \$0\.1009 after change \(\+0\.9% vs payment\)/,
      )
      expect(ranked[2].reasons[0]).toBe('Estimated cost from liquidity (no Jupiter quote yet)')
    })

    it('colors quoted tokens by cost overhead: >3% yellow, >10% red', () => {
      const ranked = rankTokens({
        holdings: [WIF, BONK, POPCAT],
        jupiterCostByMint: { [BONK.mint]: quoted(0.105), [POPCAT.mint]: quoted(0.12), [WIF.mint]: quoted(0.102) },
        // Deep liquidity everywhere so only the cost drives the label.
        marketByMint: Object.fromEntries(
          [WIF, BONK, POPCAT].map((h) => [
            h.mint,
            { coingeckoListed: true, liquidityUsd: 10_000_000, priceChange24hPct: 0, priceUsd: 1, volume24hUsd: 1 },
          ]),
        ),
        targetAmountUsd: 0.1,
      })

      expect(Object.fromEntries(ranked.map((t) => [t.symbol, t.riskLabel]))).toEqual({
        BONK: 'yellow',
        POPCAT: 'red',
        WIF: 'green',
      })
    })

    it('marks tokens without a Jupiter route as red and not selectable', () => {
      const ranked = rankTokens({
        holdings: [WIF],
        jupiterCostByMint: { [WIF.mint]: { ok: false, reason: 'No Jupiter route for this token' } },
        targetAmountUsd: 0.1,
      })

      expect(ranked[0]).toMatchObject({ costSource: null, paymentCost: null, riskLabel: 'red' })
      expect(ranked[0].reasons[0]).toBe('No Jupiter route for this token')
    })
  })
})

describe('liquidity labels', () => {
  const market = (liquidityUsd: number) => ({
    coingeckoListed: true,
    liquidityUsd,
    priceChange24hPct: 1,
    priceUsd: 1,
    volume24hUsd: 230_000,
  })

  it('calls a coin with $1M or more of liquidity easy to swap, and below $500k hard', () => {
    expect(assessMarketRisk(market(1_296_000))).toMatchObject({ riskLabel: 'green' })
    expect(assessMarketRisk(market(DEEP_LIQUIDITY_USD - 1))).toMatchObject({ riskLabel: 'yellow' })
    expect(assessMarketRisk(market(MODERATE_LIQUIDITY_USD))).toMatchObject({ riskLabel: 'yellow' })
    expect(assessMarketRisk(market(MODERATE_LIQUIDITY_USD - 1))).toMatchObject({ riskLabel: 'red' })
  })

  it('writes amounts the way people read them', () => {
    expect(assessMarketRisk(market(4_087_000)).reasons.slice(0, 2)).toEqual([
      'Deep liquidity ($4.1M)',
      '24h volume $230k',
    ])
    expect(assessMarketRisk(market(310_000)).reasons[0]).toBe('Low liquidity ($310k)')
    expect([formatUsdAmount(950), formatUsdAmount(12_400_000)]).toEqual(['$950', '$12.4M'])
  })

  it('handles compact USD boundaries, billions, and invalid inputs', () => {
    expect(formatUsdAmount(0)).toBe('$0')
    expect(formatUsdAmount(-0)).toBe('$0')
    expect(formatUsdAmount(999.49)).toBe('$999')
    expect(formatUsdAmount(999.5)).toBe('$1k')
    expect(formatUsdAmount(1_000)).toBe('$1k')
    expect(formatUsdAmount(999_499)).toBe('$999k')
    expect(formatUsdAmount(999_500)).toBe('$1.0M')
    expect(formatUsdAmount(999_999)).toBe('$1.0M')
    expect(formatUsdAmount(999_949_999)).toBe('$999.9M')
    expect(formatUsdAmount(999_950_000)).toBe('$1.0B')
    expect(formatUsdAmount(1_000_000_000)).toBe('$1.0B')
    expect(formatUsdAmount(2_400_000_000)).toBe('$2.4B')
    expect(formatUsdAmount(-5_000)).toBe('—')
    expect(formatUsdAmount(Number.NaN)).toBe('—')
    expect(formatUsdAmount(Number.POSITIVE_INFINITY)).toBe('—')
    expect(formatUsdAmount(Number.NEGATIVE_INFINITY)).toBe('—')
  })

  it('normalizes signed percentages that round to zero and guards non-finite values', () => {
    expect(formatSignedPct(-0.04)).toBe('0.0%')
    expect(formatSignedPct(-0.049)).toBe('0.0%')
    expect(formatSignedPct(0.04)).toBe('0.0%')
    expect(formatSignedPct(0)).toBe('0.0%')
    expect(formatSignedPct(-0)).toBe('0.0%')
    expect(formatSignedPct(-0.05)).toBe('-0.1%')
    expect(formatSignedPct(0.05)).toBe('+0.1%')
    expect(formatSignedPct(4.2)).toBe('+4.2%')
    expect(formatSignedPct(-1.84)).toBe('-1.8%')
    expect(formatSignedPct(Number.NaN)).toBe('—')
    expect(formatSignedPct(Number.POSITIVE_INFINITY)).toBe('—')
  })
})
