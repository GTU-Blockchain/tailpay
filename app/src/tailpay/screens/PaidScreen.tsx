import React, { useEffect } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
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

/**
 * The card comes back out of the slot slowly and settles without bouncing: 0.9 s, easing out.
 * The balance rolls down over the same time, so the two finish together.
 */
const SLIDE_MS = 900
const SLIDE_EASING = Easing.bezier(0.22, 1, 0.36, 1)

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
    if (animate) slide.value = withTiming(1, { duration: SLIDE_MS, easing: SLIDE_EASING })
  }, [animate, slide])
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: START_Y * (1 - slide.value) }] }))
  const shadowStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - slide.value * 1.35) }))
  const p = useProgress(animate, { delay: 120, duration: SLIDE_MS - 120 })

  if (!r) return null
  const def = coinOf(state, r.coinId)
  const balStr = formatBalance(def, lerp(r.fromBalance, r.toBalance, p))
  const fiat = formatUsd(lerp(r.fromUsd, r.toUsd, p))
  const parts = splitDecimalParts(r.amountUsdc)
  const showChange = r.hasChange && r.changeUsdcStr !== '0.00 USDC'
  const splitHeight = r.split && r.split.length > 2 ? 104 : 116

  return (
    <Screen scroll>
      <TopBar />
      <Hero label={'Paid to ' + r.merchant} tone="strong">
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      {r.split?.length ? (
        <View style={styles.splitCards} testID="paid-split-cards">
          {r.split.map((leg) => {
            const legDef = coinOf(state, leg.coinId)
            return (
              <CoinCard
                key={leg.coinId}
                coinId={leg.coinId}
                height={splitHeight}
                name={legDef.name}
                fiat={formatUsd(lerp(leg.fromUsd, leg.toUsd, p))}
                figure={formatBalance(legDef, lerp(leg.fromBalance, leg.toBalance, p))}
                figureSize={24}
                subline="New balance"
                art={splitHeight < 110 ? { size: 72, right: -12, bottom: -18 } : { size: 96, right: -18, bottom: -22 }}
                padding={{ top: 12, h: 16, bottom: 12 }}
              />
            )
          })}
        </View>
      ) : (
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
      )}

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
  splitCards: { marginTop: 22, paddingHorizontal: 20, marginBottom: 14, gap: 12 },
})
