import type { CoinId } from '../data/coins'
import { coinOf, type AppState } from './AppState'

/**
 * Coins listed on No coin: the two largest spendable ones. Live payments always swap, so USDC
 * is not one of them there (it would read "Short by $0.00").
 */
export function noCoinRows(
  state: Pick<AppState, 'ledgerOrder' | 'coins' | 'balances' | 'usds'>,
  live: boolean,
): CoinId[] {
  return state.ledgerOrder
    .filter((k) => coinOf(state, k).spendable && (state.balances[k] ?? 0) > 0 && !(live && k === 'usdc'))
    .sort((a, b) => (state.usds[b] ?? 0) - (state.usds[a] ?? 0))
    .slice(0, 2)
}
