import type { CoinId } from '../data/coins'
import { coinOf, type AppState } from './AppState'

/**
 * Coins listed on No coin: the two largest spendable ones, USDC included. No coin only shows when
 * even the USDC can't pay (alone or with a coin), so every row is really short.
 */
export function noCoinRows(state: Pick<AppState, 'ledgerOrder' | 'coins' | 'balances' | 'usds'>): CoinId[] {
  return state.ledgerOrder
    .filter((k) => coinOf(state, k).spendable && (state.balances[k] ?? 0) > 0)
    .sort((a, b) => (state.usds[b] ?? 0) - (state.usds[a] ?? 0))
    .slice(0, 2)
}
