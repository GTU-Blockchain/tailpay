import { describe, expect, it } from 'vitest'
import type { CoinDef } from '../data/coins'
import { HOME_VISIBLE_COINS, homeLedger } from './homeLedger'

function coin(id: string, priceUsd: number | null = 1, spendable = true): CoinDef {
  return { id, mint: id, name: id.toUpperCase(), balance: 1, usd: 1, decimals: 2, spendable, priceUsd } as CoinDef
}

const ids = Array.from({ length: 12 }, (_, i) => `c${i}`)
const coins: Record<string, CoinDef> = Object.fromEntries(ids.map((id) => [id, coin(id)]))
coins.spam = coin('spam', null)
coins.skr = coin('skr', 0.05, false)
coins.sol = coin('sol', 168, false)
const order = ['spam', ...ids, 'skr', 'sol']
const balances = Object.fromEntries(order.map((id) => [id, 1]))

describe('homeLedger', () => {
  it(`shows the first ${HOME_VISIBLE_COINS} spendable coins and folds the rest`, () => {
    const ledger = homeLedger(order, coins, balances, false)
    expect(ledger.shown).toEqual(ids.slice(0, HOME_VISIBLE_COINS))
    expect(ledger.hiddenCount).toBe(13 - HOME_VISIBLE_COINS)
    expect(ledger.locked).toEqual(['skr', 'sol'])
  })

  it('puts coins without a price last', () => {
    const ledger = homeLedger(order, coins, balances, true)
    expect(ledger.shown.at(-1)).toBe('spam')
    expect(ledger.hiddenCount).toBe(0)
  })

  it('does not fold a small wallet, or just one extra coin', () => {
    const six = ids.slice(0, HOME_VISIBLE_COINS + 1)
    expect(homeLedger([...six, 'sol'], coins, balances, false)).toEqual({ shown: six, hiddenCount: 0, locked: ['sol'] })
  })

  it('keeps the coin whose balance is animating after a payment', () => {
    const ledger = homeLedger(order, coins, balances, false, 'c9')
    expect(ledger.shown).toContain('c9')
    expect(ledger.hiddenCount).toBe(13 - HOME_VISIBLE_COINS - 1)
  })
})
