import React, { createContext, useContext, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { useAppState } from '../state/AppState'
import { darkTheme, lightTheme, type Theme } from './tokens'

const ThemeContext = createContext<Theme>(lightTheme)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { state } = useAppState()
  const system = useColorScheme()
  const resolved = state.appearance === 'system' ? (system === 'dark' ? 'dark' : 'light') : state.appearance
  return <ThemeContext.Provider value={resolved === 'dark' ? darkTheme : lightTheme}>{children}</ThemeContext.Provider>
}

export function useTheme(): Theme {
  return useContext(ThemeContext)
}
