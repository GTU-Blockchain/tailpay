import { useRouter } from 'expo-router'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import {
  CONFIRM_STAGE_LABELS,
  ConfirmPaymentStage,
  executeConfirmPayment,
  PaymentFlowAbortedError,
  resolveUsdcPaymentRequest,
} from '@/src/payment'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { useSettings } from '@/src/state/settings-context'
import { formatWalletError, REQUIRED_WALLET_CHAIN, useWallet } from '@/src/wallet'

export default function PayConfirmScreen() {
  const router = useRouter()
  const { account, chain, connect, connected, signTransactions } = useWallet()
  const { simulateOnly } = useSettings()
  const { parsedRequest, selectedToken, setExecutionResult } = usePayFlow()

  const [connecting, setConnecting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [stage, setStage] = useState<ConfirmPaymentStage | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const inFlightRef = useRef(false)
  const latestWalletRef = useRef({ account, chain })

  useEffect(() => {
    latestWalletRef.current = { account, chain }
  }, [account, chain])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const requestResolution = useMemo(() => {
    if (!parsedRequest) {
      return null
    }
    try {
      return { ok: true as const, value: resolveUsdcPaymentRequest(parsedRequest) }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unsupported payment request.',
        ok: false as const,
      }
    }
  }, [parsedRequest])

  if (!parsedRequest || !selectedToken) {
    return (
      <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
        <View style={skeletonStyles.content}>
          <Text style={skeletonStyles.errorText}>Missing payment request or selected token.</Text>
          <Pressable onPress={() => router.replace('/pay')} style={skeletonStyles.buttonPrimary}>
            <Text style={skeletonStyles.buttonPrimaryText}>Start Over</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    )
  }

  const resolvedRequest = requestResolution?.ok ? requestResolution.value : null
  const requestError = requestResolution && !requestResolution.ok ? requestResolution.error : null
  const isWrongChain = connected && chain !== REQUIRED_WALLET_CHAIN
  const qrRecipient = parsedRequest.recipient
  const qrAmountDisplay = resolvedRequest
    ? resolvedRequest.amountDisplay
    : parsedRequest.amount
      ? `${parsedRequest.amount} (unsupported)`
      : 'Unsupported request'

  async function handleConnect() {
    if (connecting || inFlightRef.current) return
    setConnecting(true)
    setErrorMessage(null)
    try {
      await connect()
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(formatWalletError(error))
      }
    } finally {
      if (mountedRef.current) {
        setConnecting(false)
      }
    }
  }

  async function handleConfirm() {
    if (!parsedRequest || !selectedToken || inFlightRef.current) return
    inFlightRef.current = true
    setSubmitting(true)
    setStage('quoting')
    setErrorMessage(null)

    try {
      const result = await executeConfirmPayment({
        client: proxyClient,
        getCurrentWallet: () => latestWalletRef.current,
        isAborted: () => !mountedRef.current,
        onProgress: (nextStage) => {
          if (mountedRef.current) {
            setStage(nextStage)
          }
        },
        request: parsedRequest,
        selectedTokenMint: selectedToken.mint,
        simulateOnly,
        wallet: {
          account,
          chain,
          signTransactions,
        },
      })

      if (!mountedRef.current) return
      setExecutionResult(result)
      router.replace('/pay/paid')
    } catch (error) {
      if (error instanceof PaymentFlowAbortedError || !mountedRef.current) {
        return
      }
      setErrorMessage(error instanceof Error ? error.message : 'Payment failed')
    } finally {
      inFlightRef.current = false
      if (mountedRef.current) {
        setSubmitting(false)
        setStage(null)
      }
    }
  }

  const canConfirm = Boolean(connected && account && !isWrongChain && resolvedRequest && !submitting)
  const progressText = stage ? CONFIRM_STAGE_LABELS[stage] : null

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        {/* Product rule: Always display recipient and amount from the parsed QR before signing. */}
        <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]} testID="confirm-qr-verification">
          <Text style={skeletonStyles.sectionTitle}>Verify Payment Details from QR</Text>
          {parsedRequest.label ? <Text style={skeletonStyles.label}>Label: {parsedRequest.label}</Text> : null}
          <Text style={skeletonStyles.label}>Recipient (from QR):</Text>
          <Text style={skeletonStyles.mono} testID="confirm-qr-recipient">
            {qrRecipient}
          </Text>
          <Text style={skeletonStyles.label}>Amount (from QR):</Text>
          <Text style={skeletonStyles.title} testID="confirm-qr-amount">
            {qrAmountDisplay}
          </Text>
          {parsedRequest.message ? <Text style={skeletonStyles.muted}>Message: {parsedRequest.message}</Text> : null}
          {requestError ? (
            <Text style={skeletonStyles.errorText} testID="confirm-request-error">
              {requestError}
            </Text>
          ) : null}
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Selected Token: {selectedToken.symbol}</Text>
          <Text style={skeletonStyles.label}>
            Estimated cost: ${selectedToken.paymentCost !== null ? selectedToken.paymentCost.toFixed(4) : 'N/A'}
          </Text>
          {selectedToken.reasons.map((reason, idx) => (
            <Text key={idx} style={skeletonStyles.muted}>
              • {reason}
            </Text>
          ))}
        </View>

        <View style={skeletonStyles.card} testID="confirm-wallet-status">
          <Text style={skeletonStyles.sectionTitle}>Wallet</Text>
          {connected && account ? (
            <>
              <Text style={skeletonStyles.label}>Connected account ({chain}):</Text>
              <Text style={skeletonStyles.mono} testID="confirm-wallet-address">
                {account.address}
              </Text>
              {isWrongChain ? (
                <Text style={skeletonStyles.errorText} testID="confirm-chain-error">
                  Switch wallet network to {REQUIRED_WALLET_CHAIN} to continue (current: {chain}).
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <Text style={skeletonStyles.muted}>Connect your Solana wallet to sign this payment.</Text>
              <Pressable
                disabled={connecting}
                onPress={() => {
                  void handleConnect()
                }}
                style={[skeletonStyles.buttonPrimary, connecting && skeletonStyles.buttonDisabled]}
                testID="confirm-connect-wallet"
              >
                <Text style={skeletonStyles.buttonPrimaryText}>{connecting ? 'Connecting...' : 'Connect Wallet'}</Text>
              </Pressable>
            </>
          )}
        </View>

        <View style={skeletonStyles.card}>
          <View style={skeletonStyles.rowBetween}>
            <Text style={skeletonStyles.label}>Execution mode</Text>
            <View style={[skeletonStyles.badge, simulateOnly ? skeletonStyles.badgeGreen : skeletonStyles.badgeRed]}>
              <Text
                style={[
                  skeletonStyles.badgeText,
                  simulateOnly ? skeletonStyles.badgeTextGreen : skeletonStyles.badgeTextRed,
                ]}
              >
                {simulateOnly ? 'SIMULATE ONLY' : 'LIVE (DISABLED)'}
              </Text>
            </View>
          </View>
          <Text style={skeletonStyles.muted} testID="confirm-mode-notice">
            {simulateOnly
              ? 'Safe mode: your wallet will ask for a signature, but the app will not send the transaction — it will only simulate it.'
              : 'Live mainnet sending is disabled in this build; confirmation will stop before opening your wallet.'}
          </Text>
        </View>

        {progressText ? (
          <Text style={skeletonStyles.label} testID="confirm-progress">
            {progressText}
          </Text>
        ) : null}

        {errorMessage ? (
          <Text style={skeletonStyles.errorText} testID="confirm-error">
            {errorMessage}
          </Text>
        ) : null}

        {connected && account ? (
          <Pressable
            disabled={!canConfirm}
            onPress={() => {
              void handleConfirm()
            }}
            style={[skeletonStyles.buttonPrimary, !canConfirm && skeletonStyles.buttonDisabled]}
            testID="confirm-submit-button"
          >
            <Text style={skeletonStyles.buttonPrimaryText}>
              {progressText ?? (simulateOnly ? 'Sign & Simulate Payment' : 'Sign & Pay')}
            </Text>
          </Pressable>
        ) : null}

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}
