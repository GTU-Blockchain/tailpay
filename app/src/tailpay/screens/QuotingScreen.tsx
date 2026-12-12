import React, { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useQueryClient } from '@tanstack/react-query'
import { proxyClient } from '@/src/api/proxyClient'
import { useWallet } from '@/src/wallet'
import { BackButton, PrimaryButton, SecondaryButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { Tab } from '../components/Controls'
import { BodyCopy, Footer, Hero, HeroAmount, Screen, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { Txt } from '../components/Txt'
import { splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { fetchLiveQuotes } from '../services/liveQuotes'
import { buildQuotes, streamQuotes, type Quote } from '../services/payments'
import { LIVE_WALLET, LIVE_WALLET_QUERY } from '../services/useLiveWallet'
import { useAppState } from '../state/AppState'
import { DEMO_REQUEST } from '../state/usePayment'
import { useTheme } from '../theme/ThemeProvider'
import { fanGeom } from './ChooseScreen'
import { userFacingError } from '../lib/errors'

export function QuotingScreen({ navigation, route }: ScreenProps<'Quoting'>) {
  const t = useTheme()
  const { width } = useWindowDimensions()
  const { state, dispatch } = useAppState()
  const request = state.request ?? DEMO_REQUEST
  const preview = route.params?.previewCount
  const { account } = useWallet()
  const queryClient = useQueryClient()
  const owner = account?.address
  const live = LIVE_WALLET && preview == null

  // Live: the coins being quoted, known before their quotes arrive.
  const [candidates, setCandidates] = useState<Quote[] | null>(null)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const liveError = live && !owner ? 'Connect your wallet to pay.' : fetchError

  // Demo: final order is cheapest first; cards *arrive* with the default pick in front.
  const demoQuotes = useMemo(
    () => (live ? [] : buildQuotes(request, state.balances, state.coins)),
    [live, request, state.balances, state.coins],
  )
  const quotes = useMemo(() => (live ? (candidates ?? []) : demoQuotes), [live, candidates, demoQuotes])
  const arrival = useMemo(() => {
    const front = quotes.find((q) => q.recommended) ?? quotes[0]
    return front ? [front, ...quotes.filter((q) => q !== front)] : []
  }, [quotes])
  const total = Math.max(1, quotes.length)
  const [count, setCount] = useState(preview ?? 0)
  const leaving = useRef(false)

  useEffect(() => {
    if (!live || !owner) return
    let cancelled = false
    fetchLiveQuotes(proxyClient, owner, request, state.coins, {
      onCandidates: (list) => {
        if (cancelled) return
        // A new set of coins (e.g. a split after the single coins) starts its count again.
        setCount(0)
        setCandidates(
          list.map((c) => ({
            coinId: c.coinId,
            name: c.name,
            payAmount: 0,
            payAmountStr: '',
            payUsd: 0,
            payUsdStr: '',
            swapCost: '',
            changeUsdc: 0,
            changeUsdcStr: '',
            risk: 'Quote ready',
            riskHigh: false,
            contextLine: '',
            listRisk: '',
            twoStep: false,
          })),
        )
      },
      onProgress: (arrived) => !cancelled && setCount(arrived),
    })
      .then((final) => {
        if (cancelled || leaving.current) return
        leaving.current = true
        if (!final.length) {
          navigation.replace('NoCoin')
          return
        }
        // A coin that arrived after Home loaded: reload the wallet so its balance and art show.
        if (final.some((q) => !state.coins[q.coinId])) {
          void queryClient.invalidateQueries({ queryKey: [LIVE_WALLET_QUERY, owner] })
        }
        dispatch({ type: 'setQuotes', quotes: final })
        navigation.replace('Choose')
      })
      .catch((error: unknown) => {
        if (!cancelled) setFetchError(userFacingError(error, 'Could not get prices.'))
      })
    return () => {
      cancelled = true
    }
    // One run per request and per "Try again"; the wallet's coins are read inside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, owner, attempt])

  useEffect(() => {
    if (preview != null || live) return
    return streamQuotes(
      request,
      state.balances,
      state.coins,
      (n) => setCount(n),
      (final) => {
        if (leaving.current) return
        leaving.current = true
        if (!final.length) {
          navigation.replace('NoCoin')
          return
        }
        dispatch({ type: 'setQuotes', quotes: final })
        if (arrival[0]) dispatch({ type: 'selectCoin', coinId: arrival[0].coinId })
        navigation.replace('Choose')
      },
    )
    // Quotes are fetched once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview])

  const retry = () => {
    setFetchError(null)
    setCandidates(null)
    setCount(0)
    setAttempt((n) => n + 1)
  }

  const continueNow = () => {
    if (live || leaving.current || !arrival[0]) return
    leaving.current = true
    dispatch({ type: 'setQuotes', quotes })
    dispatch({ type: 'selectCoin', coinId: arrival[0].coinId })
    navigation.replace('Choose')
    navigation.navigate('Confirm')
  }

  const barStyle = useAnimatedStyle(() => ({
    width: withTiming(((width - 40) * count) / total, {
      duration: 260,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    }),
  }))

  const parts = splitDecimalParts(request.amount)
  const done = count >= total
  const cardW = width - 56
  const slots: { idx: number; quote?: Quote }[] = [
    { idx: -1, quote: arrival[2] },
    { idx: 0, quote: arrival[0] },
    { idx: 1, quote: arrival[1] },
  ]

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label={request.label + ' gets'}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={styles.context} accessibilityLiveRegion="polite">
        <Txt size={16} weight={600} ls={-0.01} lh={1.3}>
          {liveError
            ? 'Could not get prices'
            : live && !candidates
              ? 'Reading your wallet'
              : done
                ? `All ${total} prices ready`
                : `Checking prices, ${count} of ${total}`}
        </Txt>
        {liveError ? (
          <BodyCopy style={{ marginTop: 2 }}>{liveError}</BodyCopy>
        ) : (
          <Txt size={14} muted lh={1.3} style={{ marginTop: 2 }}>
            {live && !candidates
              ? 'Finding coins that can cover this payment'
              : done
                ? 'Cheapest coin to swap is first'
                : 'Cards appear as quotes arrive'}
          </Txt>
        )}
      </View>
      <View style={[styles.progress, { backgroundColor: t.hairline }]}>
        <Animated.View style={[{ height: '100%', backgroundColor: t.ink, borderRadius: 1 }, barStyle]} />
      </View>

      <View style={styles.stage}>
        {slots.map((s) => {
          if (!s.quote) return null
          const arrived = arrival.indexOf(s.quote) < count
          const g = fanGeom(s.idx, 0, cardW)
          const tx = arrived ? g.tx : g.tx * (234 / 246)
          const transform = [
            { translateX: tx },
            { translateY: Math.abs(s.idx) * 20 },
            { rotate: s.idx * 7.5 + 'deg' },
            { scale: g.sc },
          ]
          if (arrived) {
            const q = s.quote
            return (
              <View
                key={'c' + s.idx}
                style={[
                  styles.slot,
                  { width: cardW, zIndex: s.idx === 0 ? 20 : 14, elevation: s.idx === 0 ? 8 : 5, transform },
                ]}
              >
                <CoinCard
                  coinId={q.coinId}
                  width={cardW}
                  height={196}
                  name={q.name}
                  fiat={q.payUsdStr || undefined}
                  // A split's amount already names each coin.
                  figure={q.split ? undefined : q.payAmountStr || undefined}
                  unit={q.name}
                  figureSize={29}
                  subline={q.risk}
                  riskLevel={q.riskLevel}
                  art={{ size: 128, right: -28, bottom: -30 }}
                  contentStyle={s.idx !== 0 ? { opacity: 0 } : null}
                />
              </View>
            )
          }
          return (
            <View
              key={'g' + s.idx}
              style={[
                styles.slot,
                styles.ghost,
                {
                  width: cardW,
                  zIndex: s.idx === 0 ? 18 : 12,
                  transform,
                  backgroundColor: t.surfacePanel,
                  borderColor: t.hairlineStrong,
                },
              ]}
            >
              <Txt size={19} weight={700} muted>
                {s.quote.name}
              </Txt>
              <Txt size={14} weight={500} muted>
                Checking price{'…'}
              </Txt>
            </View>
          )
        })}
      </View>

      <View style={styles.tabs}>
        {quotes.map((q) => (
          <Tab
            key={q.coinId}
            label={q.name}
            active={q === arrival[0] && count >= 1}
            pending={arrival.indexOf(q) >= count}
          />
        ))}
      </View>

      <Footer centered>
        {liveError ? (
          <SecondaryButton label="Try again" onPress={retry} />
        ) : (
          <PrimaryButton
            label={live || count === 0 || !arrival[0] ? 'Checking prices…' : 'Continue with ' + arrival[0].name}
            disabled={live || count === 0}
            onPress={continueNow}
          />
        )}
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  context: { marginTop: 28, paddingHorizontal: 20 },
  progress: { marginTop: 12, marginHorizontal: 20, height: 2, borderRadius: 1, overflow: 'hidden' },
  stage: { marginTop: 12, height: 242, paddingTop: 8, alignItems: 'center' },
  slot: { position: 'absolute', top: 8, height: 196 },
  ghost: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    paddingTop: 16,
    paddingHorizontal: 18,
    paddingBottom: 18,
    justifyContent: 'space-between',
  },
  tabs: {
    marginTop: 10,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
})
