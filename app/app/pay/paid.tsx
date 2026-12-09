import { useRouter } from 'expo-router'
import React, { useMemo } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import {
  DEFAULT_PAYMENT_AMOUNT_USDC,
  resolveUsdcPaymentRequest,
  TwoTxStepStatus,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
} from '@/src/payment'
import { usePayFlow } from '@/src/state/pay-flow-context'

function badgeForStepStatus(status: TwoTxStepStatus) {
  switch (status) {
    case 'confirmed':
    case 'simulated':
      return { container: skeletonStyles.badgeGreen, label: status.toUpperCase(), text: skeletonStyles.badgeTextGreen }
    case 'failed':
    case 'expired':
      return { container: skeletonStyles.badgeRed, label: status.toUpperCase(), text: skeletonStyles.badgeTextRed }
    case 'unknown':
    case 'skipped':
      return {
        container: skeletonStyles.badgeYellow,
        label: status.toUpperCase(),
        text: skeletonStyles.badgeTextYellow,
      }
  }
}

export default function PayPaidScreen() {
  const router = useRouter()
  const { executionResult, parsedRequest, resetPayFlow, selectedToken } = usePayFlow()

  const isSimulated = executionResult?.simulated ?? true
  const status = executionResult?.status ?? (isSimulated ? 'confirmed' : 'unknown')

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

  const header = useMemo(() => {
    if (isSimulated) {
      return {
        badgeContainer: skeletonStyles.badgeGreen,
        badgeLabel: 'SIMULATED',
        badgeText: skeletonStyles.badgeTextGreen,
        cardStyle: skeletonStyles.cardHighlight,
        subtitle: 'Simulation successful, no payment was sent',
        title: 'Simulation Complete',
      }
    }
    if (status === 'confirmed') {
      return {
        badgeContainer: skeletonStyles.badgeGreen,
        badgeLabel: 'CONFIRMED',
        badgeText: skeletonStyles.badgeTextGreen,
        cardStyle: skeletonStyles.cardHighlight,
        subtitle: 'Your atomic swap + USDC transfer was confirmed on-chain.',
        title: 'Paid',
      }
    }
    if (status === 'failed') {
      return {
        badgeContainer: skeletonStyles.badgeRed,
        badgeLabel: 'FAILED',
        badgeText: skeletonStyles.badgeTextRed,
        cardStyle: localStyles.cardFailed,
        subtitle: executionResult?.errorMessage ?? 'The transaction failed on-chain.',
        title: 'Payment Failed',
      }
    }
    return {
      badgeContainer: skeletonStyles.badgeYellow,
      badgeLabel: 'UNKNOWN',
      badgeText: skeletonStyles.badgeTextYellow,
      cardStyle: localStyles.cardUnknown,
      subtitle: executionResult?.errorMessage ?? UNKNOWN_PAYMENT_STATUS_MESSAGE,
      title: 'Payment Status Unknown',
    }
  }, [executionResult?.errorMessage, isSimulated, status])

  const symbol = selectedToken?.symbol ?? '—'
  const changeDisplay = useMemo(() => {
    if (!isSimulated && executionResult?.actualChangeUsdc && !executionResult.changeIsEstimated) {
      return `+${executionResult.actualChangeUsdc} USDC`
    }
    const est = executionResult?.estimatedChangeUsdc ?? '0.00'
    return !isSimulated ? `+${est} USDC (estimated)` : `+${est} USDC`
  }, [executionResult, isSimulated])

  const inputSpentDisplay = useMemo(() => {
    if (!isSimulated && executionResult?.actualInputSpentUi && !executionResult.inputSpentIsEstimated) {
      return `${executionResult.actualInputSpentUi} ${symbol}`
    }
    if (!isSimulated && executionResult?.estimatedInputSpentUi) {
      return `${executionResult.estimatedInputSpentUi} ${symbol} (estimated)`
    }
    return symbol
  }, [executionResult, isSimulated, symbol])

  const solscanUrl = executionResult?.solscanUrl ?? null
  const twoTx = executionResult?.twoTxFallback ?? null

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={[skeletonStyles.card, header.cardStyle]}>
          <View style={[skeletonStyles.badge, header.badgeContainer]}>
            <Text style={[skeletonStyles.badgeText, header.badgeText]} testID="paid-screen-badge">
              {header.badgeLabel}
            </Text>
          </View>
          <Text style={skeletonStyles.title} testID="paid-screen-title">
            {header.title}
          </Text>
          <Text style={skeletonStyles.subtitle} testID="paid-screen-subtitle">
            {header.subtitle}
          </Text>
          {twoTx?.userKeepsUsdc ? (
            <Text style={localStyles.keepsUsdcText} testID="paid-user-keeps-usdc">
              Your swap succeeded — you keep the USDC in your wallet, and the recipient was not paid.
            </Text>
          ) : null}
          {isSimulated && twoTx?.transferSimulationNote ? (
            <Text style={skeletonStyles.muted} testID="paid-two-tx-sim-note">
              {twoTx.transferSimulationNote}
            </Text>
          ) : null}
        </View>

        {twoTx ? (
          <View style={skeletonStyles.card} testID="paid-two-tx-steps">
            <Text style={skeletonStyles.sectionTitle}>Two-Transaction Fallback Steps</Text>
            {(
              [
                {
                  key: 'swap',
                  linkTestId: 'paid-swap-solscan-link',
                  statusTestId: 'paid-swap-status',
                  step: twoTx.swapStep,
                  title: '1. Swap to USDC',
                },
                {
                  key: 'transfer',
                  linkTestId: 'paid-transfer-solscan-link',
                  statusTestId: 'paid-transfer-status',
                  step: twoTx.transferStep,
                  title: '2. Transfer USDC to Recipient',
                },
              ] as const
            ).map(({ key, linkTestId, statusTestId, step, title }) => {
              const badge = badgeForStepStatus(step.status)
              return (
                <View key={key} style={localStyles.stepBlock}>
                  <View style={skeletonStyles.rowBetween}>
                    <Text style={skeletonStyles.label}>{title}</Text>
                    <View style={[skeletonStyles.badge, badge.container]}>
                      <Text style={[skeletonStyles.badgeText, badge.text]} testID={statusTestId}>
                        {badge.label}
                      </Text>
                    </View>
                  </View>
                  {step.signature ? (
                    <Text selectable style={skeletonStyles.mono}>
                      {step.signature}
                    </Text>
                  ) : null}
                  {step.errorMessage ? <Text style={skeletonStyles.muted}>{step.errorMessage}</Text> : null}
                  {step.solscanUrl ? (
                    <Pressable
                      onPress={() => {
                        void Linking.openURL(step.solscanUrl!)
                      }}
                      style={skeletonStyles.buttonSecondary}
                      testID={linkTestId}
                    >
                      <Text style={skeletonStyles.buttonSecondaryText}>View Step on Solscan</Text>
                    </Pressable>
                  ) : null}
                </View>
              )
            })}
          </View>
        ) : null}

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.label}>Recipient</Text>
          <Text style={skeletonStyles.mono}>{parsedRequest?.recipient ?? '—'}</Text>
          <Text style={skeletonStyles.label}>
            {isSimulated ? 'Simulated amount' : status === 'confirmed' ? 'Amount paid' : 'Requested amount'}
          </Text>
          <Text style={skeletonStyles.sectionTitle}>{amountDisplay}</Text>
          <Text style={skeletonStyles.label}>Paid with</Text>
          <Text style={skeletonStyles.muted} testID="paid-input-spent">
            {inputSpentDisplay}
          </Text>
          <Text style={skeletonStyles.label}>Change (&quot;Üstü&quot; leftover USDC)</Text>
          <Text style={skeletonStyles.muted} testID="paid-change">
            {changeDisplay}
          </Text>
          {executionResult?.signature ? (
            <>
              <Text style={skeletonStyles.label}>Transaction signature</Text>
              <Text selectable style={skeletonStyles.mono} testID="paid-signature">
                {executionResult.signature}
              </Text>
            </>
          ) : null}
          {solscanUrl ? (
            <Pressable
              onPress={() => {
                void Linking.openURL(solscanUrl)
              }}
              style={skeletonStyles.buttonSecondary}
              testID="paid-solscan-link"
            >
              <Text style={skeletonStyles.buttonSecondaryText}>View on Solscan</Text>
            </Pressable>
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

const localStyles = StyleSheet.create({
  cardFailed: {
    backgroundColor: '#fef2f2',
    borderColor: '#fca5a5',
  },
  cardUnknown: {
    backgroundColor: '#fffbeb',
    borderColor: '#fcd34d',
  },
  keepsUsdcText: {
    color: '#92400e',
    fontSize: 13,
    fontWeight: '600',
  },
  stepBlock: {
    borderColor: '#e5e7eb',
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
    padding: 10,
  },
})
