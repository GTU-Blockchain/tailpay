import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import React, { useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { QrCodeView } from '@/src/components/QrCodeView'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { buildSolanaPayUrl, BuiltSolanaPayUrl, USDC_MAINNET_MINT } from '@/src/solanaPay'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { formatWalletError, useWallet } from '@/src/wallet'

type FiatCurrency = 'USD' | 'EUR' | 'TRY'
const CURRENCIES: FiatCurrency[] = ['USD', 'EUR', 'TRY']

/** Fiat rates are cached for a few minutes (CLAUDE.md), matching the proxy's own cache. */
const FIAT_RATES_STALE_MS = 5 * 60 * 1000

export default function RequestMoneyScreen() {
  const router = useRouter()
  const { account, connect } = useWallet()
  const { setRequestSnapshot } = usePayFlow()

  const [currency, setCurrency] = useState<FiatCurrency>('USD')
  const [fiatAmount, setFiatAmount] = useState('0.10')
  const [builtQr, setBuiltQr] = useState<BuiltSolanaPayUrl | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  // No built-in fallback rates: a wrong rate would ask the payer for the wrong USDC amount.
  const ratesQuery = useQuery({
    queryFn: () => proxyClient.getFiatRates(['usd', 'eur', 'try']),
    queryKey: ['fiat-rates'],
    retry: 1,
    staleTime: FIAT_RATES_STALE_MS,
  })

  const rawRate = ratesQuery.data?.rates?.[currency.toLowerCase()]
  const rate = typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate > 0 ? rawRate : null
  const rateMissing = ratesQuery.isSuccess && rate === null

  const usdcAmount = useMemo(() => {
    if (rate === null) return null
    const parsed = Number(fiatAmount.replace(',', '.'))
    if (!Number.isFinite(parsed) || parsed <= 0) return null
    return (parsed / rate).toFixed(4).replace(/\.?0+$/, '')
  }, [fiatAmount, rate])

  // A QR is only valid for the wallet it was made for; hide it if the wallet changes or disconnects.
  const visibleQr = builtQr && account && builtQr.recipient === account.address ? builtQr : null

  async function handleConnect() {
    if (connecting) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connect()
    } catch (error) {
      setConnectError(formatWalletError(error))
    } finally {
      setConnecting(false)
    }
  }

  function handleGenerateQr() {
    if (!account || rate === null) return
    if (!usdcAmount) {
      setErrorMessage('Enter a valid positive amount.')
      return
    }
    setErrorMessage(null)
    const built = buildSolanaPayUrl({
      amount: usdcAmount,
      label: 'Tap & Swap Pay',
      message: `${fiatAmount} ${currency} request`,
      recipient: account.address,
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
    if (!visibleQr || !usdcAmount) return
    setRequestSnapshot({
      built: visibleQr,
      fiatAmount,
      fiatCurrency: currency,
      usdcAmount,
    })
    router.push('/request/paid')
  }

  function renderRateLine() {
    if (ratesQuery.isPending) {
      return (
        <Text style={skeletonStyles.muted} testID="request-rates-loading">
          Loading CoinGecko rates...
        </Text>
      )
    }
    if (ratesQuery.isError || rateMissing) {
      return (
        <View testID="request-rates-error">
          <Text style={skeletonStyles.errorText}>
            Could not load the {currency} rate from CoinGecko. A QR code needs a live rate.
          </Text>
          <Pressable
            disabled={ratesQuery.isFetching}
            onPress={() => {
              void ratesQuery.refetch()
            }}
            style={[skeletonStyles.buttonSecondary, ratesQuery.isFetching && skeletonStyles.buttonDisabled]}
            testID="request-rates-retry"
          >
            <Text style={skeletonStyles.buttonSecondaryText}>{ratesQuery.isFetching ? 'Retrying...' : 'Retry'}</Text>
          </Pressable>
        </View>
      )
    }
    return (
      <Text style={skeletonStyles.muted} testID="request-converted">
        Converted to USDC: {usdcAmount ? `${usdcAmount} USDC` : '—'} (1 USDC ≈ {rate} {currency})
      </Text>
    )
  }

  function renderAction() {
    if (!account) {
      return (
        <View testID="request-connect">
          <Text style={skeletonStyles.muted}>Connect your wallet to receive the payment in it.</Text>
          <Pressable
            disabled={connecting}
            onPress={() => {
              void handleConnect()
            }}
            style={[skeletonStyles.buttonPrimary, connecting && skeletonStyles.buttonDisabled]}
            testID="request-connect-wallet"
          >
            <Text style={skeletonStyles.buttonPrimaryText}>{connecting ? 'Connecting...' : 'Connect Wallet'}</Text>
          </Pressable>
          {connectError ? <Text style={skeletonStyles.errorText}>{connectError}</Text> : null}
        </View>
      )
    }
    const canGenerate = rate !== null
    return (
      <Pressable
        disabled={!canGenerate}
        onPress={handleGenerateQr}
        style={[skeletonStyles.buttonPrimary, !canGenerate && skeletonStyles.buttonDisabled]}
        testID="request-generate"
      >
        <Text style={skeletonStyles.buttonPrimaryText}>Generate Solana Pay QR</Text>
      </Pressable>
    )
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
                  onPress={() => {
                    setCurrency(code)
                    setBuiltQr(null)
                  }}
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
              setBuiltQr(null)
            }}
            placeholder="0.10"
            style={skeletonStyles.input}
            testID="request-amount-input"
            value={fiatAmount}
          />
          {renderRateLine()}
          {errorMessage ? <Text style={skeletonStyles.errorText}>{errorMessage}</Text> : null}

          {renderAction()}
        </View>

        {visibleQr ? (
          <View style={skeletonStyles.card} testID="request-qr">
            <Text style={skeletonStyles.sectionTitle}>Solana Pay QR</Text>
            <QrCodeView size={210} value={visibleQr.url} />
            <Text style={skeletonStyles.label}>Reference (fresh random)</Text>
            <Text selectable style={skeletonStyles.mono}>
              {visibleQr.references[0]}
            </Text>
            <Text style={skeletonStyles.label}>URL</Text>
            <Text selectable style={skeletonStyles.mono} testID="request-qr-url">
              {visibleQr.url}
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
