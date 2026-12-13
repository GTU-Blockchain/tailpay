import React from 'react'
import { Text, View } from 'react-native'
import { render } from '@testing-library/react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TailpayStack } from './RootNavigator'

const { noopScreen } = vi.hoisted(() => ({ noopScreen: () => null }))

vi.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    Screen: ({ name }: { name: string }) => <Text testID={`route-${name}`}>{name}</Text>,
  }),
}))

vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('../screens/ActivityScreens', () => ({ ActivityScreen: noopScreen }))
vi.mock('../screens/AllCoinsScreen', () => ({ AllCoinsScreen: noopScreen }))
vi.mock('../screens/CamDeniedScreen', () => ({ CamDeniedScreen: noopScreen }))
vi.mock('../screens/ChooseScreen', () => ({ ChooseScreen: noopScreen }))
vi.mock('../screens/CoinDetailScreen', () => ({ CoinDetailScreen: noopScreen }))
vi.mock('../screens/ConfirmScreen', () => ({ ConfirmScreen: noopScreen }))
vi.mock('../screens/ConnectScreen', () => ({ ConnectScreen: noopScreen }))
vi.mock('../screens/DevGalleryScreen', () => ({ DevGalleryScreen: noopScreen }))
vi.mock('../screens/EmptyWalletScreen', () => ({ EmptyWalletScreen: noopScreen }))
vi.mock('../screens/HomeScreen', () => ({ HomeScreen: noopScreen }))
vi.mock('../screens/PaidScreen', () => ({ PaidScreen: noopScreen }))
vi.mock('../screens/PasteScreen', () => ({ PasteScreen: noopScreen }))
vi.mock('../screens/QuotingScreen', () => ({ QuotingScreen: noopScreen }))
vi.mock('../screens/RequestScreens', () => ({
  RateUnavailableScreen: noopScreen,
  RequestAmountScreen: noopScreen,
  RequestCodeScreen: noopScreen,
  RequestReceivedScreen: noopScreen,
}))
vi.mock('../screens/ResultScreens', () => ({
  FailedScreen: noopScreen,
  NoCoinScreen: noopScreen,
  OverLimitScreen: noopScreen,
  PracticeResultScreen: noopScreen,
  UnknownScreen: noopScreen,
}))
vi.mock('../screens/ScanScreen', () => ({ ScanScreen: noopScreen }))
vi.mock('../screens/SendingScreen', () => ({ SendingScreen: noopScreen }))
vi.mock('../screens/SettingsScreen', () => ({ SettingsScreen: noopScreen }))
vi.mock('../services/useLiveWallet', () => ({ useTailpayConnected: () => true }))
vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    bg: '#ffffff',
    hairline: '#e5e5e5',
    ink: '#111111',
    name: 'light',
  }),
}))

describe('TailpayStack DevGallery route gating', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('registers DevGallery when __DEV__ is true', async () => {
    vi.stubGlobal('__DEV__', true)
    const screen = await render(<TailpayStack />)

    expect(screen.getByTestId('route-Home')).toBeTruthy()
    expect(screen.getByTestId('route-Settings')).toBeTruthy()
    expect(screen.getByTestId('route-DevGallery')).toBeTruthy()
  })

  it('omits DevGallery from the stack navigator when __DEV__ is false', async () => {
    vi.stubGlobal('__DEV__', false)
    const screen = await render(<TailpayStack />)

    expect(screen.getByTestId('route-Home')).toBeTruthy()
    expect(screen.getByTestId('route-Settings')).toBeTruthy()
    expect(screen.queryByTestId('route-DevGallery')).toBeNull()
  })
})
