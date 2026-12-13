import React from 'react'
import { fireEvent, render } from '@testing-library/react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { describe, expect, it, vi } from 'vitest'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { parsePayLink } from '../services/payRequest'
import { buildQuotes } from '../services/payments'
import { initialState } from '../state/AppState'
import { ThemeProvider } from '../theme/ThemeProvider'
import { ChooseScreen } from './ChooseScreen'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const parsed = parsePayLink(
  `solana:${RECIPIENT}?amount=1.00&spl-token=${USDC_MAINNET_MINT}&label=${encodeURIComponent('Coffee\u202E\nShop')}`,
  true,
)
if (!parsed.ok) throw new Error(parsed.message)
const testRequest = parsed.request
const testQuotes = buildQuotes(testRequest, initialState.balances, initialState.coins)

vi.mock('expo-font', () => ({
  isLoaded: () => true,
  useFonts: () => [true, null],
}))

vi.mock('react-native-gesture-handler', () => {
  const chainable = (): Record<string, unknown> =>
    new Proxy(
      {},
      {
        get: () => () => chainable(),
      },
    )
  return {
    Gesture: { Pan: () => chainable(), Tap: () => chainable() },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  }
})

vi.mock('../state/AppState', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../state/AppState')>()),
  useAppState: () => ({
    dispatch: vi.fn(),
    state: { ...initialState, quotes: testQuotes, request: testRequest, selectedCoin: testQuotes[0].coinId },
  }),
}))

vi.mock('../state/usePayment', () => ({
  usePayment: () => ({
    quotes: testQuotes,
    request: testRequest,
    selected: testQuotes[0],
  }),
}))

const safeAreaMetrics = {
  frame: { height: 800, width: 390, x: 0, y: 0 },
  insets: { bottom: 0, left: 0, right: 0, top: 0 },
}

describe('ChooseScreen recipient visibility', () => {
  it('shows the sanitized label alongside the short recipient address and expands the full address on press', async () => {
    const navigation = { goBack: vi.fn(), navigate: vi.fn() } as unknown as Parameters<
      typeof ChooseScreen
    >[0]['navigation']
    const route = { key: 'Choose-1', name: 'Choose' } as unknown as Parameters<typeof ChooseScreen>[0]['route']

    const screen = await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <ThemeProvider>
          <ChooseScreen navigation={navigation} route={route} />
        </ThemeProvider>
      </SafeAreaProvider>,
    )

    expect(testRequest.label).toBe('CoffeeShop')
    expect(screen.getByText('CoffeeShop gets')).toBeTruthy()
    expect(screen.getByTestId('hero-sub')).toBeTruthy()
    expect(screen.getByText(testRequest.recipientShort)).toBeTruthy()
    expect(screen.queryByTestId('hero-sub-full')).toBeNull()

    await fireEvent.press(screen.getByTestId('hero-sub'))
    expect(screen.getByTestId('hero-sub-full')).toBeTruthy()
    expect(screen.getByText(RECIPIENT)).toBeTruthy()
  })
})
