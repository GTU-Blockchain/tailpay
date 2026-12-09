import { useRouter } from 'expo-router'
import React, { useMemo } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CoinGeckoAttribution } from '@/src/components/CoinGeckoAttribution'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import {
  MOCK_WALLET_HOLDINGS,
  preselectCandidates,
  rankTokens,
  RiskLabel,
  TokenDataSource,
  TokenScore,
  toSelectedToken,
} from '@/src/engine'
import { usePayFlow } from '@/src/state/pay-flow-context'

/**
 * Holdings and market data on this screen are still mock fixtures. Switch to `'live'` only once
 * real wallet balances and CoinGecko prices are wired in; `'mock'` keeps mock prices out of
 * live payments (see `getLiveTokenMetadata`).
 */
const TOKEN_DATA_SOURCE: TokenDataSource = 'mock'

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

  const targetAmountUsd = useMemo(() => {
    const parsed = Number(parsedRequest?.amount ?? '0.10')
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0.1
  }, [parsedRequest?.amount])

  const preselectedCount = useMemo(() => preselectCandidates(MOCK_WALLET_HOLDINGS, 5).length, [])

  const rankedTokens = useMemo(
    () =>
      rankTokens({
        holdings: MOCK_WALLET_HOLDINGS,
        targetAmountUsd,
      }),
    [targetAmountUsd],
  )

  const recommended = useMemo(
    () => rankedTokens.find((token) => !token.locked && token.paymentCost !== null) ?? null,
    [rankedTokens],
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

  function handleSelectToken(token: TokenScore) {
    if (token.locked || token.paymentCost === null) {
      return
    }
    setSelectedToken(toSelectedToken(token, TOKEN_DATA_SOURCE))
    router.push('/pay/confirm')
  }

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
          <Text style={skeletonStyles.muted}>
            Preselected top {preselectedCount} quote candidates (Jupiter 1 req/s budget guard) · Mock data
          </Text>
        </View>

        {recommended ? (
          <View style={[skeletonStyles.card, skeletonStyles.cardHighlight]}>
            <Text style={skeletonStyles.label}>Recommended (Cheapest Way to Pay)</Text>
            <Text style={skeletonStyles.sectionTitle}>
              {recommended.symbol} · Est. ${recommended.paymentCost?.toFixed(4)}
            </Text>
            <Text style={skeletonStyles.muted}>{recommended.reasons.join(' · ')}</Text>
            <Pressable onPress={() => handleSelectToken(recommended)} style={skeletonStyles.buttonPrimary}>
              <Text style={skeletonStyles.buttonPrimaryText}>Pay with {recommended.symbol}</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={skeletonStyles.sectionTitle}>Wallet Tokens</Text>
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
                {token.paymentCost !== null ? `Est. payment cost: $${token.paymentCost.toFixed(4)}` : 'Not selectable'}
              </Text>
              {token.reasons.map((reason, idx) => (
                <Text key={idx} style={skeletonStyles.muted}>
                  • {reason}
                </Text>
              ))}
            </Pressable>
          )
        })}

        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}
