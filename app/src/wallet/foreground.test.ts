import type { AppStateStatus } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitUntilForeground } from '@/src/wallet/foreground'

function fakeAppState(currentState: AppStateStatus) {
  let listener: ((state: AppStateStatus) => void) | null = null
  const remove = vi.fn()
  return {
    appState: {
      addEventListener: (_type: 'change', l: (state: AppStateStatus) => void) => ((listener = l), { remove }),
      currentState,
    },
    change: (state: AppStateStatus) => listener?.(state),
    remove,
  }
}

afterEach(() => vi.useRealTimers())

describe('waitUntilForeground', () => {
  it('goes on at once when the app is already in front, or its state is unknown', async () => {
    for (const state of ['active', 'unknown'] as AppStateStatus[]) {
      const { appState, remove } = fakeAppState(state)
      await expect(waitUntilForeground(appState)).resolves.toBeUndefined()
      expect(remove).not.toHaveBeenCalled()
    }
  })

  it('waits for the app to come back after the wallet, then stops listening', async () => {
    const { appState, change, remove } = fakeAppState('background')
    let resolved = false
    const waiting = waitUntilForeground(appState).then(() => (resolved = true))
    await Promise.resolve()
    expect(resolved).toBe(false)
    change('inactive')
    await Promise.resolve()
    expect(resolved).toBe(false)
    change('active')
    await waiting
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('never waits longer than its limit', async () => {
    vi.useFakeTimers()
    const { appState, remove } = fakeAppState('background')
    const waiting = waitUntilForeground(appState, 3_000)
    await vi.advanceTimersByTimeAsync(3_000)
    await expect(waiting).resolves.toBeUndefined()
    expect(remove).toHaveBeenCalledTimes(1)
  })
})
