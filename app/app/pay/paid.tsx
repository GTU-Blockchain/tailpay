import { useRouter } from 'expo-router'
import React from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { usePayFlow } from '@/src/state/pay-flow-context'

export default function PayPaidScreen() {
  const router = useRouter()
  const { executionResult, parsedRequest, resetPayFlow, selectedToken } = usePayFlow()

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]}>
          <View style={[skeletonStyles.badge, skeletonStyles.badgeGreen]}>
            <Text style={[skeletonStyles.badgeText, skeletonStyles.badgeTextGreen]}>
              {executionResult?.simulated ? 'SIMULATED' : 'CONFIRMED'}
            </Text>
          </View>
          <Text style={skeletonStyles.title}>Paid</Text>
          <Text style={skeletonStyles.subtitle}>
            {executionResult?.simulated
              ? 'Atomic swap + USDC transfer simulation succeeded.'
              : 'Your atomic swap + USDC transfer was confirmed on-chain.'}
          </Text>
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.label}>Recipient</Text>
          <Text style={skeletonStyles.mono}>{parsedRequest?.recipient ?? '—'}</Text>
          <Text style={skeletonStyles.label}>Amount paid</Text>
          <Text style={skeletonStyles.sectionTitle}>
            {parsedRequest?.amount ? `${parsedRequest.amount} USDC` : '0.10 USDC'}
          </Text>
          <Text style={skeletonStyles.label}>Paid with</Text>
          <Text style={skeletonStyles.muted}>{selectedToken?.symbol ?? '—'}</Text>
          <Text style={skeletonStyles.label}>Change (&quot;Üstü&quot; leftover USDC)</Text>
          <Text style={skeletonStyles.muted}>+{executionResult?.estimatedChangeUsdc ?? '0.00'} USDC</Text>
          {executionResult?.solscanUrl ? (
            <>
              <Text style={skeletonStyles.label}>Solscan</Text>
              <Text style={skeletonStyles.mono}>{executionResult.solscanUrl}</Text>
            </>
          ) : null}
        </View>

        <Pressable
          onPress={() => {
            resetPayFlow()
            router.replace('/')
          }}
          style={skeletonStyles.buttonPrimary}
        >
          <Text style={skeletonStyles.buttonPrimaryText}>Done</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}
