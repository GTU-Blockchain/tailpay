import { useNavigation, useRouter } from 'expo-router'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { getLiveTokenMetadata } from '@/src/engine'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import {
  assertWithinLiveUsdcCap,
  CONFIRM_STAGE_LABELS,
  ConfirmPaymentStage,
  executeConfirmPayment,
  executeTwoTxFallbackPayment,
  PaymentFlowAbortedError,
  resolveUsdcPaymentRequest,
  TokenPaymentQuote,
  TwoTxFallbackRequiredError,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
} from '@/src/payment'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { useSettings } from '@/src/state/settings-context'
import { formatWalletError, REQUIRED_WALLET_CHAIN, useWallet } from '@/src/wallet'

function shortenAddress(addr: string): string {
  if (addr.length <= 12) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export default function PayConfirmScreen() {
  const router = useRouter()
  const navigation = useNavigation()
  const { account, chain, connect, connected, signTransactions } = useWallet()
  const { simulateOnly } = useSettings()
  const { parsedRequest, selectedToken, setExecutionResult } = usePayFlow()

  const [connecting, setConnecting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [stage, setStage] = useState<ConfirmPaymentStage | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [twoTxFallbackState, setTwoTxFallbackState] = useState<{
    lastQuote?: TokenPaymentQuote
    reason: string
  } | null>(null)

  const mountedRef = useRef(true)
  const inFlightRef = useRef(false)
  const sendInFlightRef = useRef(false)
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

  // Prevent leaving the screen while a live transaction send/confirm is in flight.
  useEffect(() => {
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => sendInFlightRef.current)
    const navWithListener = navigation as unknown as {
      addListener?: (event: string, listener: (e: { preventDefault: () => void }) => void) => () => void
    }
    const unsubscribeBeforeRemove =
      typeof navWithListener?.addListener === 'function'
        ? navWithListener.addListener('beforeRemove', (event) => {
            if (sendInFlightRef.current) {
              event.preventDefault()
            }
          })
        : undefined

    return () => {
      backSub.remove()
      unsubscribeBeforeRemove?.()
    }
  }, [navigation])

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

  const liveCapResolution = useMemo(() => {
    if (simulateOnly || !requestResolution?.ok) {
      return null
    }
    try {
      return { ok: true as const, value: assertWithinLiveUsdcCap(requestResolution.value.transferAmountBaseUnits) }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Live payment cap exceeded.',
        ok: false as const,
      }
    }
  }, [requestResolution, simulateOnly])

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
  const liveCapError = liveCapResolution && !liveCapResolution.ok ? liveCapResolution.error : null
  const liveCapUsdc = liveCapResolution?.ok ? liveCapResolution.value.capUsdc : null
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
    setTwoTxFallbackState(null)

    try {
      const result = await executeConfirmPayment({
        client: proxyClient,
        getCurrentWallet: () => latestWalletRef.current,
        isAborted: () => !mountedRef.current,
        onProgress: (nextStage) => {
          if (nextStage === 'sending' || nextStage === 'confirming') {
            sendInFlightRef.current = true
          }
          if (mountedRef.current) {
            setStage(nextStage)
          }
        },
        onSubmitted: ({ signature, solscanUrl }) => {
          sendInFlightRef.current = true
          // Persist signature into root PayFlowContext immediately so status is never lost on unmount.
          setExecutionResult({
            changeIsEstimated: true,
            errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
            estimatedChangeUsdc: '0.00',
            inputSpentIsEstimated: true,
            signature,
            simulated: false,
            solscanUrl,
            status: 'unknown',
          })
        },
        request: parsedRequest,
        selectedTokenMint: selectedToken.mint,
        simulateOnly,
        tokenMetadata: getLiveTokenMetadata(selectedToken),
        wallet: {
          account,
          chain,
          signTransactions,
        },
      })

      sendInFlightRef.current = false
      setExecutionResult(result)
      if (!mountedRef.current) return
      router.replace('/pay/paid')
    } catch (error) {
      sendInFlightRef.current = false
      if (error instanceof PaymentFlowAbortedError || !mountedRef.current) {
        return
      }
      if (error instanceof TwoTxFallbackRequiredError) {
        setTwoTxFallbackState({
          lastQuote: error.lastQuote,
          reason: error.message,
        })
        return
      }
      setErrorMessage(error instanceof Error ? error.message : 'Payment failed')
    } finally {
      sendInFlightRef.current = false
      inFlightRef.current = false
      if (mountedRef.current) {
        setSubmitting(false)
        setStage(null)
      }
    }
  }

  async function handleConfirmTwoTxFallback() {
    if (!parsedRequest || !selectedToken || !twoTxFallbackState || inFlightRef.current) return
    inFlightRef.current = true
    setSubmitting(true)
    setStage('quoting')
    setErrorMessage(null)

    try {
      const result = await executeTwoTxFallbackPayment({
        client: proxyClient,
        getCurrentWallet: () => latestWalletRef.current,
        initialQuote: twoTxFallbackState.lastQuote,
        isAborted: () => !mountedRef.current,
        onProgress: (nextStage) => {
          if (nextStage === 'sending' || nextStage === 'confirming') {
            sendInFlightRef.current = true
          }
          if (mountedRef.current) {
            setStage(nextStage)
          }
        },
        onSubmitted: ({ signature, solscanUrl }) => {
          sendInFlightRef.current = true
          setExecutionResult({
            changeIsEstimated: true,
            errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
            estimatedChangeUsdc: '0.00',
            inputSpentIsEstimated: true,
            signature,
            simulated: false,
            solscanUrl,
            status: 'unknown',
          })
        },
        request: parsedRequest,
        selectedTokenMint: selectedToken.mint,
        simulateOnly,
        tokenMetadata: getLiveTokenMetadata(selectedToken),
        wallet: {
          account,
          chain,
          signTransactions,
        },
      })

      sendInFlightRef.current = false
      setExecutionResult(result)
      if (!mountedRef.current) return
      router.replace('/pay/paid')
    } catch (error) {
      sendInFlightRef.current = false
      if (error instanceof PaymentFlowAbortedError || !mountedRef.current) {
        return
      }
      setErrorMessage(error instanceof Error ? error.message : 'Two-transaction payment failed')
    } finally {
      sendInFlightRef.current = false
      inFlightRef.current = false
      if (mountedRef.current) {
        setSubmitting(false)
        setStage(null)
      }
    }
  }

  const canConfirm = Boolean(connected && account && !isWrongChain && resolvedRequest && !liveCapError && !submitting)
  const progressText = stage ? CONFIRM_STAGE_LABELS[stage] : null
  const liveButtonLabel = resolvedRequest
    ? `Send ${resolvedRequest.amountUsdc} USDC (Real Money) to ${shortenAddress(qrRecipient)}`
    : 'Send Real Money'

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

        <View
          style={[skeletonStyles.card, !simulateOnly && localStyles.liveWarningCard]}
          testID="confirm-execution-mode-card"
        >
          <View style={skeletonStyles.rowBetween}>
            <Text style={skeletonStyles.label}>Execution mode</Text>
            <View style={[skeletonStyles.badge, simulateOnly ? skeletonStyles.badgeGreen : skeletonStyles.badgeRed]}>
              <Text
                style={[
                  skeletonStyles.badgeText,
                  simulateOnly ? skeletonStyles.badgeTextGreen : skeletonStyles.badgeTextRed,
                ]}
              >
                {simulateOnly ? 'SIMULATE ONLY' : 'LIVE MAINNET — REAL FUNDS'}
              </Text>
            </View>
          </View>
          <Text style={simulateOnly ? skeletonStyles.muted : localStyles.liveWarningText} testID="confirm-mode-notice">
            {simulateOnly
              ? 'Safe mode: your wallet will ask for a signature, but the app will not send the transaction — it will only simulate it.'
              : `LIVE MODE: This will send real mainnet funds${liveCapUsdc ? ` (cap: ${liveCapUsdc} USDC)` : ''}. Verify recipient and amount carefully before signing.`}
          </Text>
          {liveCapError ? (
            <Text style={skeletonStyles.errorText} testID="confirm-cap-error">
              {liveCapError}
            </Text>
          ) : null}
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

        {twoTxFallbackState ? (
          <View style={[skeletonStyles.card, localStyles.twoTxWarningCard]} testID="confirm-two-tx-warning">
            <View style={skeletonStyles.rowBetween}>
              <Text style={skeletonStyles.sectionTitle}>Two Transactions Required</Text>
              <View style={[skeletonStyles.badge, skeletonStyles.badgeYellow]}>
                <Text style={[skeletonStyles.badgeText, skeletonStyles.badgeTextYellow]}>NOT ATOMIC</Text>
              </View>
            </View>
            <Text style={localStyles.twoTxWarningText}>
              This token cannot fit into a single atomic transaction even at the smallest route. Continuing requires two
              separate transactions signed together in one wallet prompt: (1) swap to your own USDC account, then (2)
              transfer exact USDC to the recipient.
            </Text>
            <Text style={localStyles.twoTxWarningText}>
              Not atomic: if the second transaction fails or expires, you keep the USDC in your wallet and the recipient
              is not paid.
            </Text>
            {connected && account ? (
              <Pressable
                disabled={!canConfirm}
                onPress={() => {
                  void handleConfirmTwoTxFallback()
                }}
                style={[
                  skeletonStyles.buttonPrimary,
                  !simulateOnly && localStyles.liveSubmitButton,
                  !canConfirm && skeletonStyles.buttonDisabled,
                ]}
                testID="confirm-two-tx-button"
              >
                <Text style={skeletonStyles.buttonPrimaryText}>
                  {progressText ??
                    (simulateOnly
                      ? 'Confirm & Simulate 2 Transactions (Not Atomic)'
                      : `Confirm & Send 2 Real Transactions (${resolvedRequest?.amountUsdc ?? ''} USDC to ${shortenAddress(qrRecipient)})`)}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {connected && account && !twoTxFallbackState ? (
          <Pressable
            disabled={!canConfirm}
            onPress={() => {
              void handleConfirm()
            }}
            style={[
              skeletonStyles.buttonPrimary,
              !simulateOnly && localStyles.liveSubmitButton,
              !canConfirm && skeletonStyles.buttonDisabled,
            ]}
            testID="confirm-submit-button"
          >
            <Text style={skeletonStyles.buttonPrimaryText}>
              {progressText ?? (simulateOnly ? 'Sign & Simulate Payment' : liveButtonLabel)}
            </Text>
          </Pressable>
        ) : null}

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}

const localStyles = StyleSheet.create({
  liveSubmitButton: {
    backgroundColor: '#b91c1c',
  },
  liveWarningCard: {
    backgroundColor: '#fef2f2',
    borderColor: '#dc2626',
    borderWidth: 2,
  },
  liveWarningText: {
    color: '#991b1b',
    fontSize: 13,
    fontWeight: '600',
  },
  twoTxWarningCard: {
    backgroundColor: '#fffbeb',
    borderColor: '#d97706',
    borderWidth: 2,
  },
  twoTxWarningText: {
    color: '#78350f',
    fontSize: 13,
  },
})
