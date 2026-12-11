import React from 'react'
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme as NavTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { ActivityScreen, ReceiptScreen } from '../screens/ActivityScreens'
import { AllCoinsScreen } from '../screens/AllCoinsScreen'
import { CamDeniedScreen } from '../screens/CamDeniedScreen'
import { ChooseScreen } from '../screens/ChooseScreen'
import { CoinDetailScreen } from '../screens/CoinDetailScreen'
import { ConfirmScreen } from '../screens/ConfirmScreen'
import { ConnectScreen } from '../screens/ConnectScreen'
import { DevGalleryScreen } from '../screens/DevGalleryScreen'
import { EmptyWalletScreen } from '../screens/EmptyWalletScreen'
import { HomeScreen } from '../screens/HomeScreen'
import { PaidScreen } from '../screens/PaidScreen'
import { PasteScreen } from '../screens/PasteScreen'
import { QuotingScreen } from '../screens/QuotingScreen'
import {
  RateUnavailableScreen,
  RequestAmountScreen,
  RequestCodeScreen,
  RequestReceivedScreen,
} from '../screens/RequestScreens'
import {
  FailedScreen,
  NoCoinScreen,
  OverLimitScreen,
  PracticeResultScreen,
  UnknownScreen,
} from '../screens/ResultScreens'
import { ScanScreen } from '../screens/ScanScreen'
import { SendingScreen } from '../screens/SendingScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import { useTailpayConnected } from '../services/useLiveWallet'
import { useTheme } from '../theme/ThemeProvider'
import type { RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()

/** Standalone app: owns the NavigationContainer. */
export function RootNavigator() {
  const t = useTheme()
  const base = t.name === 'dark' ? DarkTheme : DefaultTheme
  const navTheme: NavTheme = {
    ...base,
    colors: { ...base.colors, background: t.bg, card: t.bg, text: t.ink, border: t.hairline, primary: t.ink },
  }
  return (
    <NavigationContainer theme={navTheme}>
      <TailpayStack />
    </NavigationContainer>
  )
}

/**
 * The tailpay screens as a plain stack navigator, with no NavigationContainer.
 * Render it inside a screen of an existing app (React Navigation or expo-router)
 * and it becomes a nested navigator there.
 */
export function TailpayStack() {
  const t = useTheme()
  const connected = useTailpayConnected()

  return (
    <>
      <StatusBar style={t.name === 'dark' ? 'light' : 'dark'} />
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          animationDuration: 200,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        {!connected ? (
          <Stack.Screen name="Connect" component={ConnectScreen} />
        ) : (
          <>
            <Stack.Screen name="Home" component={HomeScreen} />
            <Stack.Screen name="Empty" component={EmptyWalletScreen} />
            <Stack.Screen name="CoinDetail" component={CoinDetailScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Activity" component={ActivityScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Receipt" component={ReceiptScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Settings" component={SettingsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="DevGallery" component={DevGalleryScreen} options={{ animation: 'slide_from_right' }} />

            <Stack.Screen name="Scan" component={ScanScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="CamDenied" component={CamDeniedScreen} />
            <Stack.Screen name="Paste" component={PasteScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Quoting" component={QuotingScreen} />
            <Stack.Screen name="NoCoin" component={NoCoinScreen} />
            <Stack.Screen name="Choose" component={ChooseScreen} />
            <Stack.Screen
              name="AllCoins"
              component={AllCoinsScreen}
              options={{ animation: 'slide_from_bottom', presentation: 'fullScreenModal' }}
            />
            <Stack.Screen name="Confirm" component={ConfirmScreen} />
            <Stack.Screen name="Sending" component={SendingScreen} options={{ gestureEnabled: false }} />
            <Stack.Screen name="Paid" component={PaidScreen} options={{ gestureEnabled: false }} />
            <Stack.Screen name="Failed" component={FailedScreen} />
            <Stack.Screen name="Unknown" component={UnknownScreen} options={{ gestureEnabled: false }} />
            <Stack.Screen name="OverLimit" component={OverLimitScreen} />
            <Stack.Screen name="PracticeResult" component={PracticeResultScreen} options={{ gestureEnabled: false }} />

            <Stack.Screen
              name="RequestAmount"
              component={RequestAmountScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen name="RequestCode" component={RequestCodeScreen} />
            <Stack.Screen
              name="RequestReceived"
              component={RequestReceivedScreen}
              options={{ gestureEnabled: false }}
            />
            <Stack.Screen name="RateUnavailable" component={RateUnavailableScreen} />
          </>
        )}
      </Stack.Navigator>
    </>
  )
}
