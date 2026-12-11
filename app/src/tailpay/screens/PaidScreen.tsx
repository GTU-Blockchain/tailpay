import React, { useEffect } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { PrimaryButton, QuietButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { Footer, Hero, HeroAmount, Line, Lines, Screen, TopBar } from '../components/Layout'
import { SlotHousing, SlotThroatShadow, SlotUpperLip } from '../components/Slot'
import { formatBalance, formatUsd, formatUsdc, splitDecimalParts } from '../lib/format'
import { useBackToHome } from '../lib/useBackToHome'
import { lerp, useProgress } from '../lib/useProgress'
import type { ScreenProps } from '../navigation/types'
import { coinOf, useAppState } from '../state/AppState'

const START_Y = -234

function easeOutBackSoft(t: number) {
  'worklet'
  const c1 = 1.1
  const c3 = 2.1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

export function PaidScreen({ navigation, route }: ScreenProps<'Paid'>) {
  const { state } = useAppState()
  const r = state.lastReceipt
  const solscanUrl = state.payment.solscanUrl
  useBackToHome(navigation)
  const reduceMotion = useReducedMotion()
  const animate = route.params.animate && !reduceMotion

  // The card slides back out of the slot while its balance rolls down to the new value.
  const slide = useSharedValue(animate ? 0 : 1)
  useEffect(() => {
    if (animate) slide.value = withTiming(1, { duration: 540, easing: easeOutBackSoft })
  }, [animate, slide])
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: START_Y * (1 - slide.value) }] }))
  const shadowStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - slide.value * 1.35) }))
  const p = useProgress(animate, { delay: 160, duration: 740 })

  if (!r) return null
  const def = coinOf(state, r.coinId)
  const balStr = formatBalance(def, lerp(r.fromBalance, r.toBalance, p))
  const fiat = formatUsd(lerp(r.fromUsd, r.toUsd, p))
  const parts = splitDecimalParts(r.amountUsdc)
  const showChange = r.hasChange && r.changeUsdcStr !== '0.00 USDC'

  return (
    <Screen>
      <TopBar />
      <Hero label={'Paid to ' + r.merchant} tone="strong">
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 22 }}>
        <SlotHousing />
        <View style={styles.runway}>
          <SlotThroatShadow style={shadowStyle} />
          <Animated.View style={cardStyle}>
            <CoinCard
              coinId={r.coinId}
              height={196}
              name={def.name}
              fiat={fiat}
              figure={balStr}
              subline="New balance"
            />
          </Animated.View>
        </View>
        <SlotUpperLip />
      </View>

      <Lines>
        <Line label="Shop received" value={formatUsdc(r.amountUsdc)} />
        <Line label="Paid with" value={r.twoStep ? r.paidAmountStr + ' in two steps' : r.paidAmountStr} />
        {showChange ? <Line label="Change back" value={r.changeUsdcStr} /> : null}
        <Line label="Recipient" value={r.recipientShort} />
      </Lines>

      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Done" onPress={() => navigation.popToTop()} />
        {solscanUrl ? <QuietButton label="View on Solscan" onPress={() => Linking.openURL(solscanUrl)} /> : null}
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  runway: { marginTop: -6, overflow: 'hidden', paddingTop: 24, paddingHorizontal: 20, paddingBottom: 18, zIndex: 8 },
})
