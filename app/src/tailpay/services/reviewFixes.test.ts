import { describe, expect, it } from 'vitest'
import { formatUsdc, splitDecimalParts } from '../lib/format'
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

  it('does not list USDC as a coin that falls short in live mode', () => {
    expect(noCoinRows(state, true)).toEqual([])
    expect(noCoinRows(state, false)).toContain('usdc')
  })
})
