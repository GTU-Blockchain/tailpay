/**
 * Remembers the Appearance picked in Settings on the phone, so the app opens in it next time.
 * Nothing saved (first launch) means 'system': the app follows the phone's light / dark mode.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { useAppState, type Appearance } from './AppState'

export const APPEARANCE_KEY = 'tailpay.appearance'

/** A saved value, or null when it is missing or not one of the three choices. */
export function parseAppearance(raw: string | null): Appearance | null {
  return raw === 'system' || raw === 'light' || raw === 'dark' ? raw : null
}

/** The saved Appearance; null when nothing is saved or the phone storage can't be read. */
export async function loadAppearance(): Promise<Appearance | null> {
  try {
    return parseAppearance(await AsyncStorage.getItem(APPEARANCE_KEY))
  } catch {
    return null
  }
}

export async function saveAppearance(appearance: Appearance): Promise<void> {
  try {
    await AsyncStorage.setItem(APPEARANCE_KEY, appearance)
  } catch {
    // Not saved: the app still works and follows this choice until it is closed.
  }
}

/** The saved Appearance once read (`fallback` when nothing is saved); undefined while reading. */
export function useSavedAppearance(fallback: Appearance): Appearance | undefined {
  const [saved, setSaved] = useState<Appearance | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void loadAppearance().then((value) => {
      if (alive) setSaved(value)
    })
    return () => {
      alive = false
    }
  }, [])
  return saved === undefined ? undefined : (saved ?? fallback)
}

/** Saves the Appearance whenever it changes in Settings. */
export function AppearanceSync(): null {
  const { state } = useAppState()
  useEffect(() => {
    void saveAppearance(state.appearance)
  }, [state.appearance])
  return null
}
