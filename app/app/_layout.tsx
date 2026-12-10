import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { PayFlowProvider } from '@/src/state/pay-flow-context'
import { SettingsProvider } from '@/src/state/settings-context'
import { ThemeProvider } from '@/src/theme'

export default function RootLayout() {
  return (
    <AppProviders>
      <ThemeProvider>
        <SettingsProvider>
          <PayFlowProvider>
            <Stack>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="pay/index" options={{ title: 'Pay' }} />
              <Stack.Screen name="pay/scan" options={{ title: 'Scan QR' }} />
              <Stack.Screen name="pay/tokens" options={{ title: 'Choose Token' }} />
              <Stack.Screen name="pay/confirm" options={{ title: 'Confirm Payment' }} />
              <Stack.Screen name="pay/paid" options={{ headerBackVisible: false, title: 'Paid' }} />
              <Stack.Screen name="request/index" options={{ title: 'Request Money' }} />
              <Stack.Screen name="request/paid" options={{ headerBackVisible: false, title: 'Payment Received' }} />
              <Stack.Screen name="settings" options={{ title: 'Settings' }} />
            </Stack>
            <StatusBar style="auto" />
          </PayFlowProvider>
        </SettingsProvider>
      </ThemeProvider>
    </AppProviders>
  )
}
