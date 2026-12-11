/**
 * Drop-in entry point for embedding tailpay inside an existing app.
 *
 * React Navigation:   <Stack.Screen name="Tailpay" component={TailpayScreen} options={{ headerShown: false }} />
 * expo-router:        app/tailpay.tsx → export default function () { return <TailpayRoot onExit={() => router.back()} />; }
 *
 * The host app keeps its own NavigationContainer; tailpay renders as a nested stack.
 */
import React from 'react'
import { StyleSheet } from 'react-native'
import { useFonts } from 'expo-font'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { ToastProvider } from './components/Toast'
import { TailpayStack } from './navigation/RootNavigator'
import { ActivityLog } from './services/useActivityLog'
import { LIVE_WALLET } from './services/useLiveWallet'
import { AppearanceSync, useSavedAppearance } from './state/appearanceStore'
import { useSkrChoiceLoaded } from './state/skrStore'
import { AppStateProvider, liveInitialState, type Appearance } from './state/AppState'
import { ExitContext, LegacyContext } from './state/exit'
import { fontAssets } from './theme/fonts'
import { ThemeProvider } from './theme/ThemeProvider'

export interface TailpayRootProps {
  /**
   * Mock mode only: skip the "Connect wallet" screen. Default true. With a live wallet the
   * Connect screen shows whenever no wallet is connected.
   */
  startConnected?: boolean
  /** Called by the back button on tailpay's Home screen to leave tailpay. */
  onExit?: () => void
  /** Opens the host app's older screens; Settings shows an "Old screens" link when set. */
  onOpenLegacy?: () => void
  /** Used until the user picks one in Settings; that choice is saved and wins from then on. */
  appearance?: Appearance
}

export function TailpayRoot({ startConnected = true, onExit, onOpenLegacy, appearance = 'system' }: TailpayRootProps) {
  const [fontsLoaded, fontError] = useFonts(fontAssets)
  // Read before the first frame, so the app never flashes the other mode.
  const savedAppearance = useSavedAppearance(appearance)
  // Before any quote, so a coin the user unlocked is never left out (or a locked one let in).
  const skrChoiceLoaded = useSkrChoiceLoaded()
  if ((!fontsLoaded && !fontError) || savedAppearance === undefined || !skrChoiceLoaded) return null

  return (
    <GestureHandlerRootView style={styles.root}>
      <ExitContext.Provider value={onExit}>
        <LegacyContext.Provider value={onOpenLegacy}>
          <AppStateProvider
            initial={{
              connected: startConnected,
              appearance: savedAppearance,
              ...(LIVE_WALLET ? liveInitialState() : {}),
            }}
          >
            <AppearanceSync />
            {LIVE_WALLET ? <ActivityLog /> : null}
            <ThemeProvider>
              <ToastProvider>
                <TailpayStack />
              </ToastProvider>
            </ThemeProvider>
          </AppStateProvider>
        </LegacyContext.Provider>
      </ExitContext.Provider>
    </GestureHandlerRootView>
  )
}

/** Convenience wrapper for a React Navigation screen: back on Home leaves tailpay. */
export function TailpayScreen({ navigation }: { navigation: { goBack: () => void } }) {
  return <TailpayRoot onExit={() => navigation.goBack()} />
}

const styles = StyleSheet.create({ root: { flex: 1 } })
