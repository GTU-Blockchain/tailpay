import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { useAppState } from '../state/AppState'
import { activityKey, parseActivity, serializeActivity } from './activityLog'

/** Loads the connected wallet's activity from the phone and saves it back when it changes (live mode). */
export function useActivityLog(): void {
  const { state, dispatch } = useAppState()
  const address = state.walletSource === 'live' ? state.walletAddress : null
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  useEffect(() => {
    if (!address) return
    let alive = true
    AsyncStorage.getItem(activityKey(address))
      .catch(() => null)
      .then((raw) => {
        if (!alive) return
        dispatch({ type: 'restoreActivity', address, activity: parseActivity(raw, Date.now()) })
        setLoadedFor(address)
      })
    return () => {
      alive = false
    }
  }, [address, dispatch])

  useEffect(() => {
    // Never save before this wallet's list was read, or it would be overwritten with an empty one.
    if (!address || loadedFor !== address) return
    AsyncStorage.setItem(activityKey(address), serializeActivity(state.activity)).catch(() => {})
  }, [address, loadedFor, state.activity])
}

export function ActivityLog(): null {
  useActivityLog()
  return null
}
