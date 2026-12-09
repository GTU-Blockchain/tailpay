import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import React, { useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { proxyClient } from '@/src/api/proxyClient'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import {
  fetchJupiterCosts,
  fetchLiveWalletData,
  LiveWalletData,
  MOCK_MARKET_SNAPSHOTS,
  MOCK_WALLET_HOLDINGS,
  preselectCandidates,
  rankTokens,
  RiskLabel,
  selectQuoteCandidates,
  TokenDataSource,
  TokenScore,
  toSelectedToken,
} from '@/src/engine'
import { resolveUsdcPaymentRequest } from '@/src/payment'
import { usePayFlow } from '@/src/state/pay-flow-context'
import { formatWalletError, useWallet } from '@/src/wallet'

const MOCK_WALLET_DATA: LiveWalletData = {
  holdings: MOCK_WALLET_HOLDINGS,
  marketByMint: MOCK_MARKET_SNAPSHOTS,
}

function badgeStyleForRisk(risk: RiskLabel) {
  switch (risk) {
    case 'green':
      return { container: skeletonStyles.badgeGreen, text: skeletonStyles.badgeTextGreen }
    case 'yellow':
      return { container: skeletonStyles.badgeYellow, text: skeletonStyles.badgeTextYellow }
    case 'red':
      return { container: skeletonStyles.badgeRed, text: skeletonStyles.badgeTextRed }
  }
}

export default function PayTokenListScreen() {
  const router = useRouter()
  const { parsedRequest, setSelectedToken } = usePayFlow()
  const { account, connect, connected } = useWallet()
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [quoteProgress, setQuoteProgress] = useState<{ done: number; total: number } | null>(null)

  // Mock fixtures are used only when EXPO_PUBLIC_USE_MOCKS=true; such tokens never feed a live payment.
  const useMocks = proxyClient.useMocks
  const dataSource: TokenDataSource = useMocks ? 'mock' : 'live'
  const owner = account?.address

  // Balances are never cached (CLAUDE.md): refetch every time the screen opens.
  const walletQuery = useQuery({
    enabled: !useMocks && Boolean(owner),
    gcTime: 0,
    queryFn: () => fetchLiveWalletData(proxyClient, owner as string),
    queryKey: ['live-wallet-data', owner],
    retry: 1,
    staleTime: 0,
  })

  const walletData: LiveWalletData | null = useMocks ? MOCK_WALLET_DATA : (walletQuery.data ?? null)

  // Exact USDC amount from the QR; unsupported requests (e.g. native SOL) are rejected on confirm.
  const resolvedRequest = useMemo(() => {
    if (!parsedRequest) return null
    try {
      return resolveUsdcPaymentRequest(parsedRequest)
    } catch {
      return null
    }
  }, [parsedRequest])

  const targetAmountUsd = useMemo(() => {
    const parsed = Number(resolvedRequest?.amountUsdc ?? parsedRequest?.amount ?? '0.10')
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0.1
  }, [resolvedRequest, parsedRequest?.amount])

  const quoteMints = useMemo(
    () =>
      walletData
        ? selectQuoteCandidates(walletData.holdings, walletData.marketByMint, targetAmountUsd).map((h) => h.mint)
        : [],
    [walletData, targetAmountUsd],
  )

  // Real Jupiter quotes for the top candidates (live data only). Quotes are never cached.
  const quotesEnabled = !useMocks && Boolean(owner) && Boolean(resolvedRequest) && Boolean(walletQuery.data)
  const costsQuery = useQuery({
    enabled: quotesEnabled && quoteMints.length > 0,
    gcTime: 0,
    queryFn: () =>
      fetchJupiterCosts({
        client: proxyClient,
        holdings: walletQuery.data!.holdings,
        marketByMint: walletQuery.data!.marketByMint,
        onProgress: (done, total) => setQuoteProgress({ done, total }),
        requiredOutputBaseUnits: resolvedRequest!.transferAmountBaseUnits,
        targetAmountUsd,
        taker: owner as string,
      }),
    queryKey: ['jupiter-costs', owner, resolvedRequest?.transferAmountBaseUnits.toString(), quoteMints.join(',')],
    retry: false,
    staleTime: 0,
  })
  const quotesLoading = quotesEnabled && quoteMints.length > 0 && costsQuery.isPending

  const preselectedCount = useMemo(
    () => (walletData ? preselectCandidates(walletData.holdings, 5, walletData.marketByMint).length : 0),
    [walletData],
  )

  const rankedTokens = useMemo(
    () =>
      walletData
        ? rankTokens({
            holdings: walletData.holdings,
            jupiterCostByMint: costsQuery.data,
            marketByMint: walletData.marketByMint,
            targetAmountUsd,
          })
        : [],
    [walletData, costsQuery.data, targetAmountUsd],
  )

  // "Cheapest way to pay" comes only from real Jupiter quotes. Without quotes (mock mode, invalid
  // request, or quoting failed) it falls back to the estimate and is labeled as such.
  const recommendFrom = quotesEnabled && !costsQuery.isError ? 'jupiter' : 'estimate'
  const recommended = useMemo(
    () => rankedTokens.find((token) => !token.locked && token.costSource === recommendFrom) ?? null,
    [rankedTokens, recommendFrom],
  )

  if (!parsedRequest) {
    return (
      <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
        <View style={skeletonStyles.content}>
          <Text style={skeletonStyles.errorText}>No parsed payment request found.</Text>
          <Pressable onPress={() => router.replace('/pay')} style={skeletonStyles.buttonPrimary}>
            <Text style={skeletonStyles.buttonPrimaryText}>Back to Pay</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    )
  }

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

  function handleSelectToken(token: TokenScore) {
    if (token.locked || token.paymentCost === null) {
      return
    }
    setSelectedToken(toSelectedToken(token, dataSource))
    router.push('/pay/confirm')
  }

  function renderWalletState() {
    if (!useMocks && !connected) {
      return (
        <View style={skeletonStyles.card} testID="tokens-connect">
          <Text style={skeletonStyles.muted}>Connect your wallet to see which of your tokens can pay.</Text>
          <Pressable
            disabled={connecting}
            onPress={() => {
              void handleConnect()
            }}
            style={[skeletonStyles.buttonPrimary, connecting && skeletonStyles.buttonDisabled]}
            testID="tokens-connect-wallet"
          >
            <Text style={skeletonStyles.buttonPrimaryText}>{connecting ? 'Connecting...' : 'Connect Wallet'}</Text>
          </Pressable>
          {connectError ? <Text style={skeletonStyles.errorText}>{connectError}</Text> : null}
        </View>
      )
    }

    if (!useMocks && walletQuery.isPending) {
      return (
        <View style={skeletonStyles.card} testID="tokens-loading">
          <Text style={skeletonStyles.muted}>Loading wallet balances and CoinGecko prices...</Text>
        </View>
      )
    }

    if (!useMocks && walletQuery.isError) {
      return (
        <View style={skeletonStyles.card} testID="tokens-error">
          <Text style={skeletonStyles.errorText}>
            Could not load your tokens:{' '}
            {walletQuery.error instanceof Error ? walletQuery.error.message : 'Unknown error'}
          </Text>
          <Pressable
            onPress={() => {
              void walletQuery.refetch()
            }}
            style={skeletonStyles.buttonSecondary}
            testID="tokens-retry"
          >
            <Text style={skeletonStyles.buttonSecondaryText}>Try Again</Text>
          </Pressable>
        </View>
      )
    }

    return null
  }

  const walletState = renderWalletState()

  return (
    <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
      <ScrollView contentContainerStyle={skeletonStyles.content}>
        <View style={skeletonStyles.card}>
          <Text style={skeletonStyles.label}>Paying {parsedRequest.label ?? 'Recipient'}</Text>
          <Text numberOfLines={1} style={skeletonStyles.mono}>
            {parsedRequest.recipient}
          </Text>
          <Text style={skeletonStyles.sectionTitle}>
            Amount: {parsedRequest.amount ? `${parsedRequest.amount} USDC` : 'Open amount ($0.10 default)'}
          </Text>
          <Text style={skeletonStyles.muted} testID="tokens-data-source">
            Preselected top {preselectedCount} quote candidates (Jupiter 1 req/s budget guard) ·{' '}
            {useMocks ? 'Mock data' : 'Live wallet data'}
          </Text>
        </View>

        {walletState ?? (
          <>
            {quotesLoading ? (
              <View style={skeletonStyles.card} testID="tokens-quotes-loading">
                <Text style={skeletonStyles.muted}>
                  Getting Jupiter quotes
                  {quoteProgress ? ` (${quoteProgress.done}/${quoteProgress.total})` : ''}... Costs below are estimates
                  until quotes arrive.
                </Text>
              </View>
            ) : null}
            {costsQuery.isError ? (
              <Text style={skeletonStyles.errorText} testID="tokens-quotes-error">
                Could not get Jupiter quotes; showing estimated costs.
              </Text>
            ) : null}
            {recommended ? (
              <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]}>
                <Text style={skeletonStyles.label}>
                  {recommended.costSource === 'jupiter'
                    ? 'Recommended (Cheapest Way to Pay)'
                    : 'Suggested (estimated cost, not quoted)'}
                </Text>
                <Text style={skeletonStyles.sectionTitle}>
                  {recommended.symbol} · Est. ${recommended.paymentCost?.toFixed(4)}
                </Text>
                <Text style={skeletonStyles.muted}>{recommended.reasons.join(' · ')}</Text>
                <Pressable
                  onPress={() => handleSelectToken(recommended)}
                  style={skeletonStyles.buttonPrimary}
                  testID="tokens-pay-recommended"
                >
                  <Text style={skeletonStyles.buttonPrimaryText}>Pay with {recommended.symbol}</Text>
                </Pressable>
              </View>
            ) : null}

            <Text style={skeletonStyles.sectionTitle}>Wallet Tokens</Text>
            {rankedTokens.length === 0 ? (
              <Text style={skeletonStyles.muted} testID="tokens-empty">
                No tokens found in this wallet.
              </Text>
            ) : null}
            {rankedTokens.map((token) => {
              const riskStyle = badgeStyleForRisk(token.riskLabel)
              const disabled = token.locked || token.paymentCost === null
              return (
                <Pressable
                  disabled={disabled}
                  key={token.mint}
                  onPress={() => handleSelectToken(token)}
                  style={[skeletonStyles.card, disabled && skeletonStyles.cardLocked]}
                >
                  <View style={skeletonStyles.rowBetween}>
                    <Text style={skeletonStyles.sectionTitle}>{token.symbol}</Text>
                    <View style={[skeletonStyles.badge, riskStyle.container]}>
                      <Text style={[skeletonStyles.badgeText, riskStyle.text]}>
                        {token.locked ? 'LOCKED' : token.riskLabel.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <Text style={skeletonStyles.label}>
                    {token.paymentCost === null
                      ? 'Not selectable'
                      : token.costSource === 'jupiter'
                        ? `Payment cost: $${token.paymentCost.toFixed(4)} (Jupiter quote)`
                        : `Est. payment cost: $${token.paymentCost.toFixed(4)}`}
                  </Text>
                  {token.reasons.map((reason, idx) => (
                    <Text key={idx} style={skeletonStyles.muted}>
                      • {reason}
                    </Text>
                  ))}
                </Pressable>
              )
            })}
          </>
        )}

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}
