import { describe, expect, it } from 'vitest'
import { formatUsdc, heroAmountLabel, shouldStackUsdc, splitDecimalParts, splitUsdParts } from '../lib/format'
import { noCoinRows } from '../state/noCoin'
import { initialState, reducer, type AppState } from '../state/AppState'
import { parsePayLink } from './payRequest'
import { buildQuotes } from './payments'

const SHOP = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

describe('USDC amounts', () => {
  it('shows the QR amount as is, never rounded down to 0.00', () => {
    expect(formatUsdc(0.004)).toBe('0.004 USDC')
    expect(formatUsdc(4.5)).toBe('4.50 USDC')
    expect(formatUsdc(1234.123456)).toBe('1,234.123456 USDC')
    expect(formatUsdc(-0.25)).toBe('-0.25 USDC')
    expect(splitDecimalParts(0.004)).toEqual({ whole: '0', cents: '004' })
    expect(splitDecimalParts(4.9)).toEqual({ whole: '4', cents: '90' })
  })

  it('keeps a small amount from the QR through parsing', () => {
    const res = parsePayLink(`solana:${SHOP}?amount=0.004&spl-token=${USDC}`, true)
    expect(res.ok && formatUsdc(res.request.amount)).toBe('0.004 USDC')
  })

  it('always shows 2 rounded decimals for dollar totals, even mid-roll', () => {
    expect(splitUsdParts(133.412345)).toEqual({ whole: '133', cents: '41' })
    expect(splitUsdParts(133.416)).toEqual({ whole: '133', cents: '42' })
    expect(splitUsdParts(99.996)).toEqual({ whole: '100', cents: '00' })
    expect(splitUsdParts(12345.6)).toEqual({ whole: '12,345', cents: '60' })
    expect(splitUsdParts(0)).toEqual({ whole: '0', cents: '00' })
    expect(splitUsdParts(-5)).toEqual({ whole: '0', cents: '00' })
    expect(splitUsdParts(Number.NaN)).toEqual({ whole: '0', cents: '00' })
    expect(splitUsdParts(Number.POSITIVE_INFINITY)).toEqual({ whole: '0', cents: '00' })
  })
})

describe('Request hero layout and accessibility', () => {
  it('stacks the USDC equivalent before it can truncate on 360 dp phones', () => {
    // 360 dp viewport with 20 dp horizontal padding on each side => 320 dp row width.
    expect(shouldStackUsdc('999', '= 999.99 USDC', 320)).toBe(true)
    expect(shouldStackUsdc('99', '= 99.99 USDC', 320)).toBe(true)
    expect(shouldStackUsdc('1,000', '= 1,000.00 USDC', 320)).toBe(true)
    expect(shouldStackUsdc('9', '= 9.99 USDC', 320)).toBe(false)
    expect(shouldStackUsdc('0', '= 0.00 USDC', 320)).toBe(false)
    // Larger Android font scale also moves the trailing text below.
    expect(shouldStackUsdc('9', '= 9.99 USDC', 320, 1.3)).toBe(true)
  })

  it('includes inline trailing text in the HeroAmount accessibility label', () => {
    expect(heroAmountLabel({ whole: '250', cents: '00', unit: 'TRY', trailingLabel: '= 5.88 USDC' })).toBe(
      '250.00 TRY, = 5.88 USDC',
    )
    expect(heroAmountLabel({ whole: '999', cents: '99', unit: 'USD' })).toBe('999.99 USD')
    expect(heroAmountLabel({ prefix: '$', whole: '133', cents: '41' })).toBe('$133.41')
  })
})

describe('next payment', () => {
  const request = parsePayLink(`solana:${SHOP}?amount=1&spl-token=${USDC}`, true)
  if (!request.ok) throw new Error(request.message)

  it('starts on the suggested coin, not the one used last time', () => {
    const quotes = buildQuotes(request.request, initialState.balances, initialState.coins)
    const suggested = quotes.find((q) => q.recommended) ?? quotes[0]
    const other = quotes.find((q) => q.coinId !== suggested.coinId)!
    const s = reducer({ ...initialState, selectedCoin: other.coinId }, { type: 'setQuotes', quotes })
    expect(s.selectedCoin).toBe(suggested.coinId)
  })

  it('clears the last attempt’s error and Solscan link when a payment starts', () => {
    let s = reducer(initialState, {
      type: 'paymentSubmitted',
      signature: 'old',
      solscanUrl: 'https://solscan.io/tx/old',
    })
    s = reducer(s, { type: 'paymentFailed', message: 'Slippage' })
    s = reducer(s, { type: 'paymentStarted' })
    expect(s.payment).toMatchObject({ error: null, signature: null, solscanUrl: null, result: null })
  })
})

describe('No coin', () => {
  const state: Pick<AppState, 'ledgerOrder' | 'coins' | 'balances' | 'usds'> = {
    ...initialState,
    balances: { ...initialState.balances, usdc: 5, bonk: 0, jup: 0, popcat: 0, samo: 0, drift: 0 },
    usds: { ...initialState.usds, usdc: 5, bonk: 0, jup: 0, popcat: 0, samo: 0, drift: 0 },
  }

  it('lists USDC with the other coins, since USDC can pay now', () => {
    expect(noCoinRows(state)).toEqual(['usdc'])
  })
})
