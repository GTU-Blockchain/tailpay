import { describe, expect, it } from 'vitest'
import type { RiskLabel, TokenScore } from '@/src/engine/types'
import { COIN_DEFS } from '../data/coins'
import { DEMO_PAY_URL } from '../data/mock'
import { parseSolanaPayUrl } from '../lib/solanaPay'
import { darkTheme, lightTheme, riskBadgeColors } from '../theme/tokens'
import { quotesFromRanking } from './liveQuotes'
import { buildQuotes } from './payments'

const LEVELS: RiskLabel[] = ['green', 'yellow', 'red']

function contrast(a: string, b: string): number {
  const lum = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('risk label colors', () => {
  it.each(LEVELS)('keeps %s text readable on the badge and on both themes', (level) => {
    expect(contrast(riskBadgeColors[level].fg, riskBadgeColors[level].bg)).toBeGreaterThanOrEqual(4.5)
    for (const theme of [lightTheme, darkTheme]) {
      expect(contrast(theme.risk[level], theme.bg)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('risk on quotes', () => {
  it('carries the engine label and reasons to a live quote', () => {
    const score = (riskLabel: RiskLabel): TokenScore => ({
      mint: 'mint-' + riskLabel,
      symbol: riskLabel.toUpperCase(),
      decimals: 6,
      priceUsd: 1,
      paymentCost: 1.01,
      costSource: 'estimate',
      referenceConfidence: 0.9,
      riskLabel,
      reasons: ['Deep liquidity ($12.4M)'],
      locked: false,
    })
    const quotes = quotesFromRanking(LEVELS.map(score), {}, {}, 1)
    expect(quotes.map((q) => [q.riskLevel, q.risk])).toEqual([
      ['green', 'Low risk'],
      ['yellow', 'Medium risk'],
      ['red', 'High risk'],
    ])
    expect(quotes.every((q) => q.reasons?.length)).toBe(true)
  })

  it('gives every demo coin that needs a swap a label and reasons, and USDC neither', () => {
    const balances = Object.fromEntries(Object.values(COIN_DEFS).map((c) => [c.id, c.balance]))
    const quotes = buildQuotes(parseSolanaPayUrl(DEMO_PAY_URL)!, balances, COIN_DEFS)
    expect(new Set(quotes.map((q) => q.riskLevel))).toEqual(new Set([undefined, ...LEVELS]))
    for (const q of quotes) {
      if (q.coinId === 'usdc') {
        expect([q.riskLevel, q.reasons]).toEqual([undefined, undefined])
      } else {
        expect(q.reasons?.[0]).toMatch(/^Swap costs \$/)
        expect(q.reasons?.length).toBeGreaterThan(1)
      }
    }
  })
})
