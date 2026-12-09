import { describe, expect, it } from 'vitest'
import {
  getLiveTokenMetadata,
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
})
