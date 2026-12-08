import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { MOCK_MARKET_SNAPSHOTS, MOCK_WALLET_HOLDINGS } from '@/src/engine'
import {
  buildAtomicPayTx,
  quoteForToken,
  refreshQuoteBeforeSign,
  sendAndConfirm,
  shrinkIfTooLarge,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { useSettings } from '@/src/state/settings-context'
import { useWallet } from '@/src/wallet'

const MOCK_TAKER_ADDRESS = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'

export default function PayConfirmScreen() {
  const router = useRouter()
  const { account } = useWallet()
  const { simulateOnly } = useSettings()
  const { parsedRequest, selectedToken, setExecutionResult } = usePayFlow()
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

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

  const qrRecipient = parsedRequest.recipient
  const qrAmountDisplay = parsedRequest.amount ? `${parsedRequest.amount} USDC` : '0.10 USDC (default)'

  async function handleConfirm() {
    if (!parsedRequest || !selectedToken) return
    setSubmitting(true)
    setErrorMessage(null)

    try {
      const amountNum = Number(parsedRequest.amount ?? '0.10')
      const requiredOutputBaseUnits = BigInt(Math.max(1, Math.round(amountNum * 1e6)))
      const holding = MOCK_WALLET_HOLDINGS.find((h) => h.mint === selectedToken.mint)
      const market = MOCK_MARKET_SNAPSHOTS[selectedToken.mint]
      const taker = account?.address ?? MOCK_TAKER_ADDRESS

      const quoteParams = {
        client: proxyClient,
        inputDecimals: holding?.decimals ?? 6,
        inputMint: selectedToken.mint,
        inputPriceUsd: market?.priceUsd ?? 1,
        outputMint: parsedRequest.splToken ?? USDC_MAINNET_MINT,
        requiredOutputBaseUnits,
        taker,
      }

      const initialQuote = await quoteForToken(quoteParams)
      const freshQuote = await refreshQuoteBeforeSign({ currentQuote: initialQuote, quoteParams })
      const builtTx = await buildAtomicPayTx({
        payer: taker,
        quote: freshQuote,
        request: parsedRequest,
        transferAmountBaseUnits: requiredOutputBaseUnits,
      })
      const fittedTx = await shrinkIfTooLarge({
        quoteParams,
        request: parsedRequest,
        transferAmountBaseUnits: requiredOutputBaseUnits,
        tx: builtTx,
      })

      // NOTE: Real MWA signing (`useWallet().signTransactions`) will be invoked right here before sendAndConfirm.
      const result = await sendAndConfirm({
        client: proxyClient,
        estimatedChangeBaseUnits: fittedTx.quote.estimatedChangeBaseUnits,
        signedTransactionBase64: fittedTx.serializedBase64,
        simulateOnly,
      })

      setExecutionResult(result)
      router.replace('/pay/paid')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Payment failed')
    } finally {
      setSubmitting(false)
    }
  }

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
                {simulateOnly ? 'SIMULATE ONLY' : 'LIVE (DISABLED IN SKELETON)'}
              </Text>
            </View>
          </View>
          <Text style={skeletonStyles.muted}>
            {simulateOnly
              ? 'Safe mode: only calls simulateTransaction via proxy /rpc. No mainnet transaction will be sent.'
              : 'Live sendTransaction is not enabled in the skeleton.'}
          </Text>
        </View>

        {errorMessage ? <Text style={skeletonStyles.errorText}>{errorMessage}</Text> : null}

        <Pressable
          disabled={submitting}
          onPress={handleConfirm}
          style={[skeletonStyles.buttonPrimary, submitting && skeletonStyles.buttonDisabled]}
        >
          <Text style={skeletonStyles.buttonPrimaryText}>
            {submitting ? 'Simulating...' : simulateOnly ? 'Simulate Atomic Payment' : 'Sign & Pay'}
          </Text>
        </Pressable>

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}
