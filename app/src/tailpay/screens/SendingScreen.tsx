import React, { useEffect, useRef, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useWallet } from '@/src/wallet'
import { CoinCard } from '../components/CoinCard'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { Credit, Footer, Hero, HeroAmount, Screen, TopBar } from '../components/Layout'
import { SlotHousing, SlotThroatShadow, SlotUpperLip } from '../components/Slot'
import { Txt } from '../components/Txt'
import { formatUsdc, splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { phaseForStage, routeForResult, runLivePayment, settleQuote } from '../services/livePayment'
import { spentText, submitPayment, type SendPhase } from '../services/payments'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { coinOf, useAppState } from '../state/AppState'
import { usePracticeMode } from '../state/practice'
import { usePayment } from '../state/usePayment'

const PHASE_Y: Record<SendPhase, { y: number; s: number }> = {
  preparing: { y: -40, s: 0.992 },
  wallet: { y: -96, s: 0.985 },
  confirming: { y: -182, s: 0.976 },
}

export function SendingScreen({ navigation, route }: ScreenProps<'Sending'>) {
  const { state, dispatch } = useAppState()
  const { request, selected } = usePayment()
  const [practice] = usePracticeMode()
  const { account, chain, signTransactions } = useWallet()
  const preview = route.params?.previewPhase
  const twoStep = route.params?.twoStep === true
  const [phase, setPhase] = useState<SendPhase>(preview ?? (LIVE_WALLET ? 'preparing' : 'wallet'))

  // The flow re-reads the wallet before signing to catch a disconnect or account switch.
  const walletRef = useRef({ account, chain })
  useEffect(() => {
    walletRef.current = { account, chain }
  }, [account, chain])

  useEffect(() => {
    if (preview || !selected || !LIVE_WALLET) return
    let alive = true
    const quote = selected
    dispatch({ type: 'paymentStarted' })
    runLivePayment({
      request,
      quote,
      twoStep: twoStep ? { lastQuote: state.payment.twoTx?.lastQuote } : null,
      wallet: { account, chain, signTransactions },
      getCurrentWallet: () => walletRef.current,
      isAborted: () => !alive,
      simulateOnly: practice,
      onProgress: (stage) => alive && setPhase(phaseForStage(stage)),
      // Kept in app state at once so the signature survives leaving this screen.
      onSubmitted: ({ signature, solscanUrl }) => dispatch({ type: 'paymentSubmitted', signature, solscanUrl }),
    }).then((outcome) => {
      if (!alive) return
      if (outcome.kind === 'aborted') return
      if (outcome.kind === 'twoTx') {
        dispatch({ type: 'twoTxRequired', coinId: quote.coinId, reason: outcome.reason, lastQuote: outcome.lastQuote })
        navigation.replace('Confirm')
        return
      }
      if (outcome.kind === 'failed') {
        dispatch({ type: 'paymentFailed', message: outcome.message })
        navigation.replace('Failed')
        return
      }
      const { result } = outcome
      dispatch({ type: 'paymentFinished', result })
      const next = routeForResult(result)
      if (next === 'Paid') {
        dispatch({
          type: 'completePayment',
          quote: settleQuote(quote, result, coinOf(state, quote.coinId), (leg) => coinOf(state, leg.coinId)),
          signature: result.signature ?? undefined,
          twoStep: Boolean(result.twoTxFallback) && !quote.split,
        })
        navigation.replace('Paid', { animate: true })
      } else navigation.replace(next)
    })
    return () => {
      alive = false
    }
    // Run once per mount; the request and coin are fixed for this payment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (preview || !selected || LIVE_WALLET) return
    const job = submitPayment(selected, request, setPhase)
    let alive = true
    job.promise.then((outcome) => {
      if (!alive) return
      if (outcome === 'paid') {
        dispatch({ type: 'completePayment', quote: selected })
        navigation.replace('Paid', { animate: true })
      } else if (outcome === 'failed') navigation.replace('Failed')
      else navigation.replace('Unknown')
    })
    return () => {
      alive = false
      job.cancel()
    }
    // Run once per mount; the quote is fixed for this payment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A payment in flight can't be backed out of.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => sub.remove()
  }, [])

  const cardStyle = useAnimatedStyle(() => {
    const p = PHASE_Y[phase]
    const cfg = { duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1) }
    return { transform: [{ translateY: withTiming(p.y, cfg) }, { scale: withTiming(p.s, cfg) }] }
  })

  if (!selected) return null
  const parts = splitDecimalParts(request.amount)
  const live = LIVE_WALLET && !preview
  const steps = live ? 3 : 2
  const step = phase === 'confirming' ? steps : phase === 'wallet' ? steps - 1 : 1
  const title =
    phase === 'preparing'
      ? 'Getting a fresh price'
      : phase === 'wallet'
        ? 'Approve in your wallet'
        : live && practice
          ? 'Checking the payment'
          : 'Confirming payment'
  const body =
    phase === 'preparing'
      ? `Quoting ${selected.name} again and checking the transaction before your wallet opens.`
      : phase === 'wallet'
        ? selected.split && !selected.topUp
          ? `Approve spending ${spentText(selected)} in your wallet, one transaction at a time: the swaps first, the payment last.`
          : twoStep
            ? 'Approve each step in your wallet: the swap first, then the payment once the swap lands.'
            : `Confirm spending ${spentText(selected)} in your wallet prompt.`
        : live && practice
          ? 'Practice mode: the signed payment is simulated, nothing is sent.'
          : `Sending ${formatUsdc(request.amount)} to ${request.label}. This usually takes a few seconds.`

  return (
    <Screen>
      <TopBar />
      <Hero label={request.label} tone="strong" sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 22 }}>
        <SlotHousing armed />
        <View style={styles.runway}>
          <SlotThroatShadow />
          <Animated.View style={cardStyle}>
            <CoinCard
              coinId={selected.coinId}
              height={204}
              name={selected.name}
              fiat={selected.payUsdStr}
              figure={selected.split ? undefined : selected.payAmountStr}
              unit={selected.name}
              figureSize={30}
              subline={selected.risk}
              riskLevel={selected.riskLevel}
            />
          </Animated.View>
        </View>
        <SlotUpperLip />
      </View>

      <View style={styles.status} accessibilityLiveRegion="polite">
        <Txt size={14} weight={500} muted align="center" style={{ marginBottom: 8 }}>
          {`Step ${step} of ${steps}`}
        </Txt>
        <Txt size={22} weight={700} ls={-0.022} lh={1.2} align="center">
          {title}
        </Txt>
        <Txt size={15} muted lh={1.48} align="center" style={{ marginTop: 10 }}>
          {body}
        </Txt>
      </View>

      <Footer centered>
        <Credit>Stay on this screen until this finishes</Credit>
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  runway: { marginTop: -6, overflow: 'hidden', paddingHorizontal: 20, paddingBottom: 18, height: 138, zIndex: 8 },
  status: { marginTop: 28, paddingHorizontal: 24 },
})
