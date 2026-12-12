import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { SettingsProvider } from '@/src/state/settings-context'

export default function RootLayout() {
  return (
    <AppProviders>
      <SettingsProvider>
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
        </Stack>
        <StatusBar style="auto" />
      </SettingsProvider>
    </AppProviders>
  )
}
