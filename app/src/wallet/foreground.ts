import { AppState, type AppStateStatus } from 'react-native'

/** Longest wait for the app to come back after the wallet: past it, the request retries take over. */
export const FOREGROUND_WAIT_MS = 3_000

interface AppStateLike {
  currentState: AppStateStatus | string | null | undefined
  addEventListener: (type: 'change', listener: (state: AppStateStatus) => void) => { remove: () => void }
}

/**
 * Resolves once the app is in the foreground again, or after `timeoutMs`. A wallet like Phantom
 * hands the signed transactions back a moment before Android brings the app back, and newer Android
 * versions cut a background app's network: a request sent in that moment fails ("Unable to resolve
 * host"). Waiting here keeps the first request after signing from going out too early.
 */
export function waitUntilForeground(
  appState: AppStateLike = AppState,
  timeoutMs: number = FOREGROUND_WAIT_MS,
): Promise<void> {
  // Wait only when the app is known to be away; an unknown state (e.g. tests, early start-up) goes on.
  if (appState.currentState !== 'background' && appState.currentState !== 'inactive') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      subscription.remove()
      resolve()
    }
    const timer = setTimeout(done, timeoutMs)
    const subscription = appState.addEventListener('change', (state) => {
      if (state === 'active') done()
    })
  })
}
