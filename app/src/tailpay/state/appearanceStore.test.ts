import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
let failReads = false

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => {
      if (failReads) throw new Error('storage unavailable')
      return store.get(key) ?? null
    }),
    setItem: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
    }),
  },
}))

const { APPEARANCE_KEY, loadAppearance, parseAppearance, saveAppearance } = await import('./appearanceStore')
const { initialState, reducer } = await import('./AppState')

beforeEach(() => {
  store.clear()
  failReads = false
})

describe('saved appearance', () => {
  it('follows the phone on first launch: nothing is saved', async () => {
    expect(await loadAppearance()).toBeNull()
    expect(initialState.appearance).toBe('system')
  })

  it('reopens in the mode picked in Settings', async () => {
    await saveAppearance('dark')
    expect(store.get(APPEARANCE_KEY)).toBe('dark')
    expect(await loadAppearance()).toBe('dark')

    await saveAppearance('system')
    expect(await loadAppearance()).toBe('system')
  })

  it('ignores a value it does not know, and a storage error', async () => {
    expect(parseAppearance('sepia')).toBeNull()
    expect(parseAppearance(null)).toBeNull()

    store.set(APPEARANCE_KEY, 'sepia')
    expect(await loadAppearance()).toBeNull()

    failReads = true
    expect(await loadAppearance()).toBeNull()
  })

  it('keeps the picked mode when the wallet disconnects', () => {
    const dark = reducer(initialState, { type: 'setAppearance', appearance: 'dark' })
    expect(reducer(dark, { type: 'disconnect' }).appearance).toBe('dark')
  })
})
