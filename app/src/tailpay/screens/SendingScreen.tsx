import React, { useEffect, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { CoinCard } from '../components/CoinCard'
import { Credit, Footer, Hero, HeroAmount, Screen, TopBar } from '../components/Layout'
import { SlotHousing, SlotThroatShadow, SlotUpperLip } from '../components/Slot'
import { Txt } from '../components/Txt'
import { formatUsdc, splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { submitPayment, type SendPhase } from '../services/payments'
import { useAppState } from '../state/AppState'
import { usePayment } from '../state/usePayment'

const PHASE_Y: Record<SendPhase, { y: number; s: number }> = {
  wallet: { y: -96, s: 0.985 },
  confirming: { y: -182, s: 0.976 },
}

export function SendingScreen({ navigation, route }: ScreenProps<'Sending'>) {
  const { dispatch } = useAppState()
  const { request, selected } = usePayment()
  const preview = route.params?.previewPhase
  const [phase, setPhase] = useState<SendPhase>(preview ?? 'wallet')

  useEffect(() => {
    if (preview || !selected) return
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
  const confirming = phase === 'confirming'

  return (
    <Screen>
      <TopBar />
      <Hero label={request.label} tone="strong" sub={request.recipientShort}>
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
              figure={selected.payAmountStr}
              unit={selected.name}
              figureSize={30}
              subline={selected.risk}
            />
          </Animated.View>
        </View>
        <SlotUpperLip />
      </View>

      <View style={styles.status} accessibilityLiveRegion="polite">
        <Txt size={14} weight={500} muted align="center" style={{ marginBottom: 8 }}>
          {confirming ? 'Step 2 of 2' : 'Step 1 of 2'}
        </Txt>
        <Txt size={22} weight={700} ls={-0.022} lh={1.2} align="center">
          {confirming ? 'Confirming payment' : 'Approve in your wallet'}
        </Txt>
        <Txt size={15} muted lh={1.48} align="center" style={{ marginTop: 10 }}>
          {confirming
            ? `Sending ${formatUsdc(request.amount)} to ${request.label}. This usually takes a few seconds.`
            : `Confirm spending ${selected.payAmountStr} ${selected.name} in your wallet prompt.`}
        </Txt>
      </View>

      <Footer centered>
        <Credit>Stay on this screen until this finishes</Credit>
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  runway: { marginTop: -6, overflow: 'hidden', paddingHorizontal: 20, paddingBottom: 18, height: 138, zIndex: 8 },
  status: { marginTop: 28, paddingHorizontal: 24 },
})
