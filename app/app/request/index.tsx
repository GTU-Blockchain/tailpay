import { useRouter } from 'expo-router'
import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { QrCodeView } from '@/src/components/QrCodeView'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { buildSolanaPayUrl, BuiltSolanaPayUrl, USDC_MAINNET_MINT } from '@/src/solanaPay'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { useWallet } from '@/src/wallet'

type FiatCurrency = 'USD' | 'EUR' | 'TRY'
const CURRENCIES: FiatCurrency[] = ['USD', 'EUR', 'TRY']
const FALLBACK_RECIPIENT = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'

export default function RequestMoneyScreen() {
  const router = useRouter()
  const { account } = useWallet()
  const { setRequestSnapshot } = usePayFlow()

  const [currency, setCurrency] = useState<FiatCurrency>('USD')
  const [fiatAmount, setFiatAmount] = useState('0.10')
  const [rates, setRates] = useState<Record<string, number>>({ eur: 0.92, try: 35.5, usd: 1 })
  const [builtQr, setBuiltQr] = useState<BuiltSolanaPayUrl | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    proxyClient
      .getFiatRates(['usd', 'eur', 'try'])
      .then((res) => {
        if (active && res.rates) {
          setRates(res.rates)
        }
      })
      .catch(() => {
        // Keep fallback rates if offline.
      })
    return () => {
      active = false
    }
  }, [])

  const usdcAmount = useMemo(() => {
    const parsed = Number(fiatAmount.replace(',', '.'))
    const rate = rates[currency.toLowerCase()] ?? 1
    if (!Number.isFinite(parsed) || parsed <= 0 || rate <= 0) {
      return null
    }
    return (parsed / rate).toFixed(4).replace(/\.?0+$/, '')
  }, [currency, fiatAmount, rates])

  function handleGenerateQr() {
    if (!usdcAmount) {
      setErrorMessage('Enter a valid positive amount.')
      return
    }
    setErrorMessage(null)
    const recipient = account?.address ?? FALLBACK_RECIPIENT
    const built = buildSolanaPayUrl({
      amount: usdcAmount,
      label: 'Tap & Swap Pay',
      message: `${fiatAmount} ${currency} request`,
      recipient,
      splToken: USDC_MAINNET_MINT,
    })
    setBuiltQr(built)
    setRequestSnapshot({
      built,
      fiatAmount,
      fiatCurrency: currency,
      usdcAmount,
    })
  }

  function handleSimulatePaid() {
    if (!builtQr || !usdcAmount) return
    setRequestSnapshot({
      built: builtQr,
      fiatAmount,
      fiatCurrency: currency,
      usdcAmount,
    })
    router.push('/request/paid')
  }

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.sectionTitle}>Request Amount</Text>
          <View style={skeletonStyles.rowBetween}>
            {CURRENCIES.map((code) => {
              const selected = currency === code
              return (
                <Pressable
                  key={code}
                  onPress={() => setCurrency(code)}
                  style={[selected ? skeletonStyles.buttonPrimary : skeletonStyles.buttonSecondary, { flex: 1 }]}
                >
                  <Text style={selected ? skeletonStyles.buttonPrimaryText : skeletonStyles.buttonSecondaryText}>
                    {code}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <Text style={skeletonStyles.label}>Amount ({currency})</Text>
          <TextInput
            keyboardType="decimal-pad"
            onChangeText={(text) => {
              setFiatAmount(text)
              setErrorMessage(null)
            }}
            placeholder="0.10"
            style={skeletonStyles.input}
            testID="request-amount-input"
            value={fiatAmount}
          />
          <Text style={skeletonStyles.muted}>
            Converted to USDC: {usdcAmount ? `${usdcAmount} USDC` : '—'} (1 USDC ≈{' '}
            {rates[currency.toLowerCase()] ?? '—'} {currency})
          </Text>
          {errorMessage ? <Text style={skeletonStyles.errorText}>{errorMessage}</Text> : null}

          <Pressable onPress={handleGenerateQr} style={skeletonStyles.buttonPrimary}>
            <Text style={skeletonStyles.buttonPrimaryText}>Generate Solana Pay QR</Text>
          </Pressable>
        </View>

        {builtQr ? (
          <View style={skeletonStyles.card}>
            <Text style={skeletonStyles.sectionTitle}>Solana Pay QR</Text>
            <QrCodeView size={210} value={builtQr.url} />
            <Text style={skeletonStyles.label}>Reference (fresh random)</Text>
            <Text selectable style={skeletonStyles.mono}>
              {builtQr.references[0]}
            </Text>
            <Text style={skeletonStyles.label}>URL</Text>
            <Text selectable style={skeletonStyles.mono}>
              {builtQr.url}
            </Text>
            <Text style={skeletonStyles.muted}>Waiting for findReference confirmation (mock mode)...</Text>
            <Pressable onPress={handleSimulatePaid} style={skeletonStyles.buttonSecondary}>
              <Text style={skeletonStyles.buttonSecondaryText}>Simulate Payment Received</Text>
            </Pressable>
          </View>
        ) : null}

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}
