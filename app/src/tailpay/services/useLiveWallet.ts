import { useCallback, useEffect } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { useQuery } from '@tanstack/react-query'
import { proxyClient } from '@/src/api/proxyClient'
import { useWallet } from '@/src/wallet'
import { useAppState } from '../state/AppState'
import { loadLiveWallet } from './liveWallet'
import { userFacingError } from '../lib/errors'

/** True when tailpay shows the connected wallet; false in mock mode (EXPO_PUBLIC_USE_MOCKS=true). */
export const LIVE_WALLET_QUERY = 'tailpay-live-wallet'
export const LIVE_WALLET = !proxyClient.useMocks

/** Whether tailpay should show its wallet screens or the Connect screen. */
export function useTailpayConnected(): boolean {
  const { state } = useAppState()
  const { connected } = useWallet()
  return LIVE_WALLET ? connected : state.connected
}

/**
 * Keeps tailpay's wallet in step with the connected wallet: loads balances when Home is
 * focused. Balances are never cached (CLAUDE.md), so every focus reads them again.
 * Does nothing in mock mode, where tailpay shows its demo wallet.
 */
export function useLiveWallet(): { reload: () => void } {
  const { dispatch } = useAppState()
  const { account } = useWallet()
  const owner = LIVE_WALLET ? account?.address : undefined

  useEffect(() => {
    if (owner) dispatch({ type: 'setLiveAddress', address: owner })
  }, [owner, dispatch])

  const query = useQuery({
    enabled: Boolean(owner),
    gcTime: 0,
    queryFn: () => loadLiveWallet(proxyClient, owner as string),
    queryKey: [LIVE_WALLET_QUERY, owner],
    retry: 1,
    staleTime: 0,
  })
  const { refetch } = query

  useEffect(() => {
    if (query.data) dispatch({ type: 'loadLiveWallet', wallet: query.data })
  }, [query.data, dispatch])

  useEffect(() => {
    if (query.error) {
      dispatch({
        type: 'walletError',
        message: userFacingError(query.error, 'Could not load your coins.'),
      })
    }
  }, [query.error, dispatch])

  const reload = useCallback(() => {
    if (owner) void refetch({ cancelRefetch: false })
  }, [owner, refetch])

  useFocusEffect(reload)

  return { reload }
}
