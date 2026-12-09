import React from 'react'
import { Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { useSettings } from '@/src/state/settings-context'

export default function SettingsScreen() {
  const { setSimulateOnly, simulateOnly } = useSettings()

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <View style={skeletonStyles.content}>
        <View style={skeletonStyles.card}>
          <View style={skeletonStyles.rowBetween}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={skeletonStyles.sectionTitle}>Simulation Mode</Text>
              <Text style={skeletonStyles.muted}>
                {simulateOnly
                  ? 'Enabled (default): payments only simulate and never send mainnet transactions.'
                  : 'Disabled (LIVE MAINNET): payments will send real mainnet transactions up to the configured live USDC cap.'}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Simulation Mode"
              onValueChange={setSimulateOnly}
              testID="simulate-only-switch"
              value={simulateOnly}
            />
          </View>
        </View>
      </View>
    </SafeAreaView>
  )
}
