import { useRouter } from 'expo-router'
import React from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { usePayFlow } from '@/src/state/pay-flow-context'

export default function RequestPaidScreen() {
  const router = useRouter()
  const { requestSnapshot, setRequestSnapshot } = usePayFlow()

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]}>
          <View style={[skeletonStyles.badge, skeletonStyles.badgeGreen]}>
            <Text style={[skeletonStyles.badgeText, skeletonStyles.badgeTextGreen]}>PAID (MOCK)</Text>
          </View>
          <Text style={skeletonStyles.title}>Payment Received</Text>
          <Text style={skeletonStyles.subtitle}>
            {requestSnapshot
              ? `${requestSnapshot.usdcAmount} USDC (${requestSnapshot.fiatAmount} ${requestSnapshot.fiatCurrency})`
              : 'USDC payment received.'}
          </Text>
        </View>

        {requestSnapshot ? (
          <View style={skeletonStyles.card}>
            <Text style={skeletonStyles.label}>Recipient</Text>
            <Text style={skeletonStyles.mono}>{requestSnapshot.built.recipient}</Text>
            <Text style={skeletonStyles.label}>Matched Reference</Text>
            <Text style={skeletonStyles.mono}>{requestSnapshot.built.references[0] ?? '—'}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={() => {
            setRequestSnapshot(null)
            router.replace('/request')
          }}
          style={skeletonStyles.buttonPrimary}
        >
          <Text style={skeletonStyles.buttonPrimaryText}>New Request</Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setRequestSnapshot(null)
            router.replace('/')
          }}
          style={skeletonStyles.buttonSecondary}
        >
          <Text style={skeletonStyles.buttonSecondaryText}>Back to Home</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}
