import { StackActions, useNavigation } from '@react-navigation/native'
import { useEffect } from 'react'
import { DEMO_PAY_URL } from '../data/mock'
import { parseSolanaPayUrl, type PaymentRequest } from '../lib/solanaPay'
import { buildQuotes, type Quote } from '../services/payments'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { useAppState } from './AppState'

export const DEMO_REQUEST: PaymentRequest = parseSolanaPayUrl(DEMO_PAY_URL)!

/**
 * Returns the active payment request and its quotes. Screens deep in the pay flow
 * can be opened directly (dev gallery, state restoration); in that case this seeds
 * the demo request and synchronous quotes so the screen always has data.
 *
 * Live mode never seeds demo data: without a scanned request the screen goes back to Home,
 * and the only quotes are the real ones from Quoting.
 */
export function usePayment(): { request: PaymentRequest; quotes: Quote[]; selected: Quote | undefined } {
  const { state, dispatch } = useAppState()
  const navigation = useNavigation()
  const request = state.request ?? DEMO_REQUEST
  const quotes = state.quotes.length || LIVE_WALLET ? state.quotes : buildQuotes(request, state.balances, state.coins)

  useEffect(() => {
    if (LIVE_WALLET) {
      if (!state.request) navigation.dispatch(StackActions.popToTop())
      return
    }
    if (!state.request) dispatch({ type: 'setRequest', request: DEMO_REQUEST })
    else if (!state.quotes.length)
      dispatch({ type: 'setQuotes', quotes: buildQuotes(state.request, state.balances, state.coins) })
  }, [state.request, state.quotes.length, state.balances, state.coins, dispatch, navigation])

  const selected = quotes.find((q) => q.coinId === state.selectedCoin) ?? quotes[0]
  return { request, quotes, selected }
}
