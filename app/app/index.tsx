import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { useSettings } from '@/src/state/settings-context'
import { useWallet } from '@/src/wallet'

export default function HomeScreen() {
  const router = useRouter()
  const { account, connect, connected, disconnect } = useWallet()
  const { simulateOnly } = useSettings()
  const { resetPayFlow } = usePayFlow()
  const [walletError, setWalletError] = useState<string | null>(null)

  async function handleWalletToggle() {
    setWalletError(null)
    try {
      if (connected) {
        await disconnect()
      } else {
        await connect()
      }
    } catch (error) {
      setWalletError(error instanceof Error ? error.message : 'Wallet action failed')
    }
  }

  return (
    <SafeAreaView style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={skeletonStyles.rowBetween}>
          <Text style={skeletonStyles.title}>Tap &amp; Swap Pay</Text>
          <View style={[skeletonStyles.badge, simulateOnly ? skeletonStyles.badgeGreen : skeletonStyles.badgeRed]}>
            <Text
              style={[
                skeletonStyles.badgeText,
                simulateOnly ? skeletonStyles.badgeTextGreen : skeletonStyles.badgeTextRed,
              ]}
            >
              {simulateOnly ? 'SIMULATE ONLY' : 'LIVE MODE'}
            </Text>
          </View>
        </View>
        <Text style={skeletonStyles.subtitle}>
          Scan a Solana Pay QR, pick the cheapest token, and settle in exact USDC in one atomic transaction.
        </Text>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Wallet</Text>
          {account ? (
            <>
              <Text style={skeletonStyles.muted}>Connected: {account.label}</Text>
              <Text numberOfLines={1} style={skeletonStyles.mono}>
                {account.address}
              </Text>
            </>
          ) : (
            <Text style={skeletonStyles.muted}>Not connected (mock flows remain navigable without a wallet)</Text>
          )}
          {walletError ? <Text style={skeletonStyles.errorText}>{walletError}</Text> : null}
          <Pressable onPress={handleWalletToggle} style={skeletonStyles.buttonSecondary}>
            <Text style={skeletonStyles.buttonSecondaryText}>{connected ? 'Disconnect Wallet' : 'Connect Wallet'}</Text>
          </Pressable>
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Pay</Text>
          <Text style={skeletonStyles.muted}>Scan or paste a Solana Pay URL, rank wallet tokens, and confirm.</Text>
          <Pressable
            onPress={() => {
              resetPayFlow()
              router.push('/pay')
            }}
            style={skeletonStyles.buttonPrimary}
          >
            <Text style={skeletonStyles.buttonPrimaryText}>Pay with Any Token</Text>
          </Pressable>
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Request Money</Text>
          <Text style={skeletonStyles.muted}>Enter USD, EUR, or TRY and generate a Solana Pay USDC QR code.</Text>
          <Pressable onPress={() => router.push('/request')} style={skeletonStyles.buttonPrimary}>
            <Text style={skeletonStyles.buttonPrimaryText}>Request Money</Text>
          </Pressable>
        </View>

        <Pressable onPress={() => router.push('/settings')} style={skeletonStyles.buttonSecondary}>
          <Text style={skeletonStyles.buttonSecondaryText}>Settings</Text>
        </Pressable>

        {/* TEMP: opens the imported tailpay UI for testing */}
        <Pressable onPress={() => router.push('/tailpay')} style={skeletonStyles.buttonSecondary} testID="open-tailpay">
          <Text style={skeletonStyles.buttonSecondaryText}>Open tailpay UI (test)</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}
