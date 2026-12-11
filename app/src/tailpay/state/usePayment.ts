import { useEffect } from 'react'
import { DEMO_PAY_URL } from '../data/mock'
import { parseSolanaPayUrl, type PaymentRequest } from '../lib/solanaPay'
import { buildQuotes, type Quote } from '../services/payments'
import { useAppState } from './AppState'

export const DEMO_REQUEST: PaymentRequest = parseSolanaPayUrl(DEMO_PAY_URL)!

/**
 * Returns the active payment request and its quotes. Screens deep in the pay flow
 * can be opened directly (dev gallery, state restoration); in that case this seeds
 * the demo request and synchronous quotes so the screen always has data.
 */
export function usePayment(): { request: PaymentRequest; quotes: Quote[]; selected: Quote | undefined } {
  const { state, dispatch } = useAppState()
  const request = state.request ?? DEMO_REQUEST
  const quotes = state.quotes.length ? state.quotes : buildQuotes(request, state.balances, state.coins)

  useEffect(() => {
    if (!state.request) dispatch({ type: 'setRequest', request: DEMO_REQUEST })
    else if (!state.quotes.length)
      dispatch({ type: 'setQuotes', quotes: buildQuotes(state.request, state.balances, state.coins) })
  }, [state.request, state.quotes.length, state.balances, state.coins, dispatch])

  const selected = quotes.find((q) => q.coinId === state.selectedCoin) ?? quotes[0]
  return { request, quotes, selected }
}
