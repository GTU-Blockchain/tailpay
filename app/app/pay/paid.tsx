import { useRouter } from 'expo-router'
import React, { useMemo } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { DEFAULT_PAYMENT_AMOUNT_USDC, resolveUsdcPaymentRequest } from '@/src/payment'
import { usePayFlow } from '@/src/state/pay-flow-context'

export default function PayPaidScreen() {
  const router = useRouter()
  const { executionResult, parsedRequest, resetPayFlow, selectedToken } = usePayFlow()

  const isSimulated = executionResult?.simulated ?? true

  const amountDisplay = useMemo(() => {
    if (!parsedRequest) {
      return `${DEFAULT_PAYMENT_AMOUNT_USDC} USDC`
    }
    try {
      return `${resolveUsdcPaymentRequest(parsedRequest).amountUsdc} USDC`
    } catch {
      return parsedRequest.amount ? `${parsedRequest.amount} USDC` : `${DEFAULT_PAYMENT_AMOUNT_USDC} USDC`
    }
  }, [parsedRequest])

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]}>
          <View style={[skeletonStyles.badge, skeletonStyles.badgeGreen]}>
            <Text style={[skeletonStyles.badgeText, skeletonStyles.badgeTextGreen]}>
              {isSimulated ? 'SIMULATED' : 'CONFIRMED'}
            </Text>
          </View>
          <Text style={skeletonStyles.title} testID="paid-screen-title">
            {isSimulated ? 'Simulation Complete' : 'Paid'}
          </Text>
          <Text style={skeletonStyles.subtitle} testID="paid-screen-subtitle">
            {isSimulated
              ? 'Simulation successful, no payment was sent'
              : 'Your atomic swap + USDC transfer was confirmed on-chain.'}
          </Text>
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.label}>Recipient</Text>
          <Text style={skeletonStyles.mono}>{parsedRequest?.recipient ?? '—'}</Text>
          <Text style={skeletonStyles.label}>{isSimulated ? 'Simulated amount' : 'Amount paid'}</Text>
          <Text style={skeletonStyles.sectionTitle}>{amountDisplay}</Text>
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
