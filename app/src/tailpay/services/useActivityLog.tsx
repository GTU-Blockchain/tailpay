import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect, useState } from 'react'
import { useAppState } from '../state/AppState'
import { activityKey, parseActivity, serializeActivity } from './activityLog'

/**
 * Loads one wallet's activity from the phone and saves it back when it changes (live mode).
 * Mounted once per address (see `ActivityLog`), so a reconnect starts unloaded again and
 * never saves the empty list it starts with over the stored one.
 */
function useActivityLog(address: string): void {
  const { state, dispatch } = useAppState()
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  useEffect(() => {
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
    if (loadedFor !== address) return
    AsyncStorage.setItem(activityKey(address), serializeActivity(state.activity)).catch(() => {})
  }, [address, loadedFor, state.activity])
}

function ActivitySync({ address }: { address: string }): null {
  useActivityLog(address)
  return null
}

export function ActivityLog(): React.JSX.Element | null {
  const { state } = useAppState()
  const address = state.walletSource === 'live' ? state.walletAddress : ''
  return address ? <ActivitySync key={address} address={address} /> : null
}
