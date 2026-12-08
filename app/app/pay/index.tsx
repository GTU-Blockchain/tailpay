import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { buildSolanaPayUrl, parseSolanaPayUrl, USDC_MAINNET_MINT } from '@/src/solanaPay'
import { usePayFlow } from '@/src/state/pay-flow-context'

const SAMPLE_MERCHANT_ADDRESS = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

export default function PayScanOrPasteScreen() {
  const router = useRouter()
  const { setParsedRequest, setSelectedToken } = usePayFlow()
  const [urlInput, setUrlInput] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [scanNotice, setScanNotice] = useState(false)

  function handleFillSample() {
    const sample = buildSolanaPayUrl({
      amount: '0.10',
      label: 'Coffee Stand',
      message: 'Espresso',
      recipient: SAMPLE_MERCHANT_ADDRESS,
      splToken: USDC_MAINNET_MINT,
    })
    setUrlInput(sample.url)
    setErrorMessage(null)
  }

  function handleContinue() {
    const parsed = parseSolanaPayUrl(urlInput)
    if (!parsed.ok) {
      if (parsed.type === 'unsupported') {
        setErrorMessage(`Unsupported link: ${parsed.reason}`)
      } else {
        setErrorMessage(`${parsed.code}: ${parsed.message}`)
      }
      return
    }
    setErrorMessage(null)
    setSelectedToken(null)
    setParsedRequest(parsed.request)
    router.push('/pay/tokens')
  }

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Scan QR</Text>
          <Text style={skeletonStyles.muted}>Camera QR scanner will be wired in a dedicated PR.</Text>
          <Pressable onPress={() => setScanNotice(true)} style={skeletonStyles.buttonSecondary}>
            <Text style={skeletonStyles.buttonSecondaryText}>Scan QR (coming soon)</Text>
          </Pressable>
          {scanNotice ? (
            <Text style={skeletonStyles.muted}>Camera scanner not added yet — paste a Solana Pay URL below.</Text>
          ) : null}
        </View>

        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Paste Solana Pay URL</Text>
          <Text style={skeletonStyles.muted}>
            Supports spec-compliant transfer requests (`solana:&lt;recipient&gt;?amount=...&amp;spl-token=...`).
          </Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            onChangeText={(text) => {
              setUrlInput(text)
              setErrorMessage(null)
            }}
            placeholder="solana:<recipient>?amount=0.10&spl-token=..."
            style={[skeletonStyles.input, { minHeight: 84, textAlignVertical: 'top' }]}
            testID="solana-pay-url-input"
            value={urlInput}
          />
          {errorMessage ? (
            <Text style={skeletonStyles.errorText} testID="solana-pay-parse-error">
              {errorMessage}
            </Text>
          ) : null}
          <Pressable onPress={handleFillSample} style={skeletonStyles.buttonSecondary}>
            <Text style={skeletonStyles.buttonSecondaryText}>Fill Sample Solana Pay URL ($0.10 USDC)</Text>
          </Pressable>
          <Pressable onPress={handleContinue} style={skeletonStyles.buttonPrimary}>
            <Text style={skeletonStyles.buttonPrimaryText}>Continue to Token List</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
