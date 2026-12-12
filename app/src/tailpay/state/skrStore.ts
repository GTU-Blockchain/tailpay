/**
 * "Pay with SKR" from Settings, remembered on the phone. Off unless the user turned it on: SKR is
 * the Seeker's own token, so it is never spent by accident.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isSkrSpendable, setSkrSpendable } from '@/src/engine/constants'

export const SKR_KEY = 'tailpay.paysWithSkr'

const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Turns paying with SKR on or off for the whole app and remembers it. */
export function setPaysWithSkr(on: boolean): void {
  setSkrSpendable(on)
  listeners.forEach((listener) => listener())
  AsyncStorage.setItem(SKR_KEY, on ? 'on' : 'off').catch(() => {
    // Not saved: the choice still holds until the app is closed.
  })
}

/** The saved choice: true only when 'on' was saved; anything else, or unreadable storage, is off. */
export async function loadPaysWithSkr(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SKR_KEY)) === 'on'
  } catch {
    return false
  }
}

/** For Settings: the current choice and a setter. */
export function usePaysWithSkr(): [on: boolean, setOn: (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, isSkrSpendable, isSkrSpendable)
  return [on, setPaysWithSkr]
}

/** Reads the saved choice once at start-up and applies it; false until it has been read. */
export function useSkrChoiceLoaded(): boolean {
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let alive = true
    void loadPaysWithSkr().then((on) => {
      if (!alive) return
      setSkrSpendable(on)
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [])
  return loaded
}
