import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react'
import { useColorScheme } from 'react-native'
import { darkColors, lightColors, ThemeColors } from '@/src/theme/colors'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ColorScheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'tailpay.theme-preference'

export interface ThemeContextValue {
  colors: ThemeColors
  scheme: ColorScheme
  preference: ThemePreference
  setPreference: (preference: ThemePreference) => void
}

/** Picks the scheme to render: an explicit choice wins, otherwise follow the phone. */
export function resolveColorScheme(preference: ThemePreference, system: string | null | undefined): ColorScheme {
  if (preference === 'light' || preference === 'dark') return preference
  return system === 'dark' ? 'dark' : 'light'
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: lightColors,
  preference: 'system',
  scheme: 'light',
  setPreference: () => {},
})

export function ThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme()
  const [preference, setPreferenceState] = useState<ThemePreference>('system')

  // Restore the saved choice once; a storage failure just keeps following the phone.
  useEffect(() => {
    let active = true
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((stored) => {
        if (active && isThemePreference(stored)) setPreferenceState(stored)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const value = useMemo<ThemeContextValue>(() => {
    const scheme = resolveColorScheme(preference, systemScheme)
    return {
      colors: scheme === 'dark' ? darkColors : lightColors,
      preference,
      scheme,
      setPreference: (next) => {
        setPreferenceState(next)
        AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {})
      },
    }
  }, [preference, systemScheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}
