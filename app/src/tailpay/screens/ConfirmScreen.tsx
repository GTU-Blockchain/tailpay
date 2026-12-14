import React, { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton, PrimaryButton, SecondaryButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { UpCue } from '../components/Icons'
import { Footer, Hero, HeroAmount, Screen, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { SplitBar, SplitCards } from '../components/SplitCards'
import { SlotHousing, SlotThroatShadow, SlotUpperLip } from '../components/Slot'
import { Txt } from '../components/Txt'
import { CONFIG } from '../data/mock'
import { formatBalance, formatUsdc, splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { exceedsLiveCap } from '../services/livePayment'
import type { Quote, SplitQuoteLeg } from '../services/payments'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { coinOf, useAppState } from '../state/AppState'
import { usePracticeMode } from '../state/practice'
import { usePayment } from '../state/usePayment'
import { useTheme } from '../theme/ThemeProvider'

/* Slot physics, unchanged from the prototype (px). */
const SLOT_REST_TO_MOUTH = 140
const COMMIT_THRESHOLD = -208
const SWALLOW_Y = -320

export function PracticeMark() {
  const t = useTheme()
  return (
    <View
      style={{
        marginLeft: 'auto',
        paddingVertical: 3,
        borderBottomWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: t.hairlineStrong,
      }}
    >
      <Txt size={14} weight={600} ls={-0.01} lh={1.2}>
        Practice mode
      </Txt>
    </View>
  )
}

export function ConfirmScreen({ navigation }: ScreenProps<'Confirm'>) {
  const [practice] = usePracticeMode()
  const { state } = useAppState()
  const { request, selected } = usePayment()
  const overLimit = LIVE_WALLET
    ? !practice && exceedsLiveCap(request)
    : CONFIG.enforcePaymentLimit && request.amount > CONFIG.paymentLimitUsdc

  useEffect(() => {
    if (overLimit) navigation.replace('OverLimit')
  }, [overLimit, navigation])

  if (!selected) return null
  const parts = splitDecimalParts(request.amount)
  // Live: only after the payment flow found the coin's swap too large for one transaction.
  const twoStep = LIVE_WALLET ? state.payment.twoTx?.coinId === selected.coinId : selected.twoStep

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
        {practice ? <PracticeMark /> : null}
      </TopBar>
      <Hero label={request.label} tone="strong" sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      {request.isDefaultAmount ? (
        <Txt size={13} muted lh={1.4} style={styles.defaultNote} testID="confirm-default-amount">
          The code has no amount, so this pays the default {formatUsdc(request.amount)}.
        </Txt>
      ) : null}
      {selected.split ? (
        <SplitBody quote={selected} legs={selected.split} navigation={navigation} />
      ) : twoStep ? (
        <TwoStepBody quote={selected} navigation={navigation} />
      ) : (
        <SlotBody key={selected.coinId} quote={selected} navigation={navigation} />
      )}
    </Screen>
  )
}

type Nav = ScreenProps<'Confirm'>['navigation']

function SlotBody({ quote, navigation }: { quote: Quote; navigation: Nav }) {
  const t = useTheme()
  const { state } = useAppState()
  const { request } = usePayment()
  const reduceMotion = useReducedMotion()
  const [practice] = usePracticeMode()
  const amountStr = formatUsdc(request.amount)

  const y = useSharedValue(0)
  const startY = useSharedValue(0)
  const committingSV = useSharedValue(0)
  const [committing, setCommitting] = useState(false)
  const [phase, setPhase] = useState(0)
  const [swallowed, setSwallowed] = useState(false)

  // Once the card is swallowed, move on after a short beat (cleared on unmount).
  useEffect(() => {
    if (!swallowed) return
    // Live practice still goes through Sending: the wallet signs and the payment is simulated.
    const next = practice && !LIVE_WALLET ? 'PracticeResult' : 'Sending'
    const id = setTimeout(() => navigation.replace(next), reduceMotion ? 80 : 160)
    return () => clearTimeout(id)
  }, [swallowed, practice, navigation, reduceMotion])

  const afterSwallow = () => setSwallowed(true)

  const commit = () => {
    if (committing) return
    setCommitting(true)
    committingSV.value = 1
    cancelAnimation(y)
    if (reduceMotion) {
      y.value = SWALLOW_Y
      afterSwallow()
      return
    }
    const dist = Math.abs(SWALLOW_Y - y.value)
    const duration = Math.max(220, Math.min(420, dist * 1.3))
    y.value = withTiming(SWALLOW_Y, { duration, easing: Easing.inOut(Easing.cubic) }, (done) => {
      if (done) runOnJS(afterSwallow)()
    })
  }

  // 0 idle · 1 entering the slot · 2 armed (release to pay) · 3 committing
  const phaseSV = useDerivedValue(() => {
    if (committingSV.value) return 3
    if (y.value <= COMMIT_THRESHOLD) return 2
    const enterDepth = Math.max(0, -y.value - SLOT_REST_TO_MOUTH)
    return enterDepth > 8 ? 1 : 0
  })
  useAnimatedReaction(
    () => phaseSV.value,
    (cur, prev) => {
      if (cur !== prev) runOnJS(setPhase)(cur)
    },
  )

  const pan = Gesture.Pan()
    .enabled(!committing)
    .onBegin(() => {
      cancelAnimation(y)
      startY.set(y.get())
    })
    .onUpdate((e) => {
      const rawY = startY.get() + e.translationY
      let mapped =
        rawY > 0
          ? rawY * 0.18
          : rawY >= -SLOT_REST_TO_MOUTH
            ? rawY
            : -SLOT_REST_TO_MOUTH + (rawY + SLOT_REST_TO_MOUTH) * 0.72
      mapped = Math.max(SWALLOW_Y, Math.min(28, mapped))
      y.set(mapped)
    })
    .onEnd((e) => {
      if (y.get() <= COMMIT_THRESHOLD || (y.get() < -165 && e.velocityY < -480)) {
        runOnJS(commit)()
      } else {
        y.set(withSpring(0, { stiffness: 310, damping: 23, mass: 1, velocity: e.velocityY * 0.25 }))
      }
    })
    .onFinalize((_e, success) => {
      if (!success && !committingSV.get()) y.set(withSpring(0, { stiffness: 310, damping: 23, mass: 1 }))
    })

  const cardStyle = useAnimatedStyle(() => {
    const enterDepth = Math.max(0, -y.value - SLOT_REST_TO_MOUTH)
    const enterRatio = Math.min(1, enterDepth / 90)
    const liftRatio = Math.min(1, Math.max(0, -y.value) / SLOT_REST_TO_MOUTH)
    return { transform: [{ translateY: y.value }, { scale: 1 + liftRatio * 0.015 - enterRatio * 0.022 }] }
  })
  const shadowStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, -y.value - SLOT_REST_TO_MOUTH) / 90),
  }))
  const cueStyle = useAnimatedStyle(() => ({
    opacity: committingSV.value ? 0 : Math.max(0, 1 - Math.max(0, -y.value) / 64),
  }))
  const releaseStyle = useAnimatedStyle(() => {
    const enterDepth = Math.max(0, -y.value - SLOT_REST_TO_MOUTH)
    const ph = phaseSV.value
    return { opacity: ph >= 2 ? 1 : ph === 1 ? Math.min(1, (enterDepth - 8) / 40) : 0 }
  })
  const housingStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: withTiming(y.value <= COMMIT_THRESHOLD ? 1.012 : 1, { duration: 180 }) }],
  }))

  const def = coinOf(state, quote.coinId)
  const remaining = Math.max(0, Number(((state.balances[quote.coinId] ?? 0) - quote.payAmount).toFixed(def.decimals)))
  const releaseText =
    phase === 3
      ? practice
        ? 'Running practice payment…'
        : 'Paying ' + request.label + '…'
      : phase === 2
        ? practice
          ? 'Release to try payment'
          : 'Release to pay ' + amountStr
        : phase === 1
          ? 'Keep pushing to pay'
          : ''

  const payLabel = committing
    ? practice
      ? 'Trying payment…'
      : 'Paying ' + request.label + '…'
    : practice
      ? 'Practice ' + amountStr
      : 'Pay ' + amountStr

  return (
    <>
      <View style={styles.assembly}>
        <SlotHousing style={housingStyle} />
        <View style={styles.runway}>
          <SlotThroatShadow style={shadowStyle} />
          <Animated.View style={[styles.pushCue, cueStyle]} pointerEvents="none">
            <UpCue color={t.muted} />
            <Txt size={14} weight={500} muted align="center">
              Push card up into slot
            </Txt>
          </Animated.View>

          <View style={styles.cardWrap}>
            <GestureDetector gesture={pan}>
              <Animated.View
                style={cardStyle}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={`Push ${quote.name} card up into slot to pay ${amountStr}`}
                accessibilityActions={[{ name: 'activate' }, { name: 'increment' }]}
                onAccessibilityAction={() => commit()}
              >
                <CoinCard
                  coinId={quote.coinId}
                  height={204}
                  name={quote.name}
                  fiat={quote.payUsdStr}
                  figure={quote.payAmountStr}
                  unit={quote.name}
                  figureSize={30}
                  subline={quote.risk}
                  sublineStrong={quote.riskHigh}
                  riskLevel={quote.riskLevel}
                  flatShadow={phase >= 1}
                />
              </Animated.View>
            </GestureDetector>
          </View>

          <Animated.View style={cueStyle}>
            <Txt
              size={14}
              weight={practice ? 600 : 400}
              color={practice ? t.ink : t.muted}
              lh={1.35}
              align="center"
              style={{ marginTop: 22 }}
            >
              {practice
                ? 'Practice mode, nothing will be sent'
                : formatBalance(def, remaining) + ' ' + quote.name + ' left after payment'}
            </Txt>
          </Animated.View>

          <Animated.View style={[styles.releaseCue, releaseStyle]} pointerEvents="none">
            <Txt
              size={15}
              weight={600}
              align="center"
              color={phase >= 2 ? t.ink : t.muted}
              accessibilityLiveRegion="polite"
            >
              {releaseText}
            </Txt>
          </Animated.View>
        </View>
        <SlotUpperLip />
      </View>

      <Footer centered>
        <PrimaryButton label={payLabel} disabled={committing} onPress={commit} />
        <CoinGeckoCredit />
      </Footer>
    </>
  )
}

/** A split is two or three transactions, so it is confirmed with a warning and a button, not the slot. */
function SplitBody({ quote, legs, navigation }: { quote: Quote; legs: SplitQuoteLeg[]; navigation: Nav }) {
  const insets = useSafeAreaInsets()
  const [practice] = usePracticeMode()
  const { request } = usePayment()
  const [busy, setBusy] = useState(false)
  const last = legs[legs.length - 1]
  const notLast = legs
    .slice(0, -1)
    .map((l) => l.name)
    .join(' and ')

  const pay = () => {
    if (busy) return
    setBusy(true)
    navigation.replace(practice && !LIVE_WALLET ? 'PracticeResult' : 'Sending')
  }

  return (
    <ScrollView contentContainerStyle={[styles.splitBody, { paddingBottom: 20 + insets.bottom }]}>
      <SplitBar legs={legs} />
      <SplitCards legs={legs} height={legs.length > 2 ? 96 : 112} />
      {quote.topUp ? (
        <View testID="topup-note">
          <Txt size={20} weight={700} ls={-0.02} lh={1.2}>
            One transaction
          </Txt>
          <Txt size={15} lh={1.48} style={{ marginTop: 8 }}>
            {`Uses ${legs[0].payAmountStr} of your USDC, swaps ${last.name} for the rest and pays ${request.label} ${formatUsdc(request.amount)}.`}
          </Txt>
          <Txt size={15} muted lh={1.48} style={{ marginTop: 8 }}>
            All or nothing: if the swap comes up short, nothing is paid and nothing leaves your wallet.
          </Txt>
        </View>
      ) : (
        <View testID="split-warning">
          <Txt size={20} weight={700} ls={-0.02} lh={1.2}>
            {legs.length > 2 ? 'Three transactions, three approvals' : 'Two transactions, two approvals'}
          </Txt>
          {legs.slice(0, -1).map((l, i) => (
            <Txt key={l.coinId} size={15} lh={1.48} style={i === 0 ? { marginTop: 8 } : undefined}>
              {`${i + 1}. Swap ${l.name} to USDC.`}
            </Txt>
          ))}
          <Txt size={15} lh={1.48}>
            {`${legs.length}. Swap ${last.name} and pay ${request.label} ${formatUsdc(request.amount)}.`}
          </Txt>
          <Txt size={15} muted lh={1.48} style={{ marginTop: 8 }}>
            Your wallet asks once per transaction: the swaps go first, the payment last, each after the one before it
            lands.
          </Txt>
          <Txt size={15} muted lh={1.48} style={{ marginTop: 8 }}>
            If a later step fails or you don{'’'}t approve it, {request.label} isn{'’'}t paid. You keep the USDC from{' '}
            {notLast} and any coin not swapped yet.
          </Txt>
        </View>
      )}
      <View style={styles.twoStepActions}>
        <PrimaryButton
          label={
            (practice ? 'Practice ' : 'Pay ') +
            formatUsdc(request.amount) +
            (quote.topUp ? '' : legs.length > 2 ? ' with all three' : ' with both')
          }
          disabled={busy}
          onPress={pay}
        />
        <View style={{ marginTop: 6, alignItems: 'center', gap: 6 }}>
          <Txt size={14} muted align="center">
            {practice ? 'Practice mode, nothing will be sent' : `Spends ${quote.payAmountStr}`}
          </Txt>
          <CoinGeckoCredit />
        </View>
      </View>
    </ScrollView>
  )
}

function TwoStepBody({ quote, navigation }: { quote: Quote; navigation: Nav }) {
  const insets = useSafeAreaInsets()
  const { dispatch } = useAppState()
  const [practice] = usePracticeMode()
  const { request, quotes } = usePayment()
  const reduceMotion = useReducedMotion()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // The locked card only nudges a little: it can't be pushed into the slot.
  const nudge = useSharedValue(0)
  const nudgeGesture = Gesture.Pan()
    .onUpdate((e) => {
      nudge.value = Math.max(-10, Math.min(6, e.translationY * 0.12))
    })
    .onFinalize(() => {
      nudge.value = withTiming(0, { duration: 200, easing: Easing.bezier(0.22, 1, 0.36, 1) })
    })
  const nudgeStyle = useAnimatedStyle(() => ({ transform: [{ translateY: nudge.value }] }))

  const chooseOther = () => {
    const alt = quotes.find((q) => !q.twoStep && q.coinId !== quote.coinId)
    if (alt) dispatch({ type: 'selectCoin', coinId: alt.coinId })
    navigation.goBack()
  }

  const payTwoSteps = () => {
    if (busy) return
    setBusy(true)
    if (LIVE_WALLET) {
      navigation.replace('Sending', { twoStep: true })
      return
    }
    const stepMs = reduceMotion ? 100 : 700
    setStatus(`Step 1 of 2: Swapping ${quote.payAmountStr} ${quote.name} to USDC…`)
    timers.current.push(
      setTimeout(() => {
        setStatus(`Step 2 of 2: Paying ${request.label} ${formatUsdc(request.amount)}…`)
        timers.current.push(
          setTimeout(() => {
            if (practice) {
              navigation.replace('PracticeResult')
            } else {
              dispatch({ type: 'completePayment', quote })
              navigation.replace('Paid', { animate: true })
            }
          }, stepMs),
        )
      }, stepMs),
    )
  }

  return (
    <View style={{ flex: 1, marginTop: 22 }}>
      <SlotHousing locked />
      <View style={[styles.twoStepBody, { paddingBottom: 20 + insets.bottom }]}>
        <GestureDetector gesture={nudgeGesture}>
          <Animated.View
            style={nudgeStyle}
            accessible
            accessibilityLabel={`${quote.name} card, pushing disabled, needs two steps`}
          >
            <CoinCard
              coinId={quote.coinId}
              height={148}
              name={quote.name}
              fiat={quote.payUsdStr}
              figure={quote.payAmountStr}
              unit={quote.name}
              figureSize={28}
              subline={quote.risk}
              sublineStrong
              riskLevel={quote.riskLevel}
              art={{ size: 108, right: -18, bottom: -22 }}
              padding={{ top: 14, h: 18, bottom: 16 }}
            />
          </Animated.View>
        </GestureDetector>

        <View style={styles.twoStepPanel}>
          <Txt size={20} weight={700} ls={-0.02} lh={1.2}>
            This coin needs two steps
          </Txt>
          <Txt size={14} muted lh={1.48} style={{ marginTop: 8 }}>
            First we swap your {quote.name} to USDC, then we pay {request.label}. Your wallet asks twice: once for the
            swap, then once for the payment after the swap lands. If the second step fails or you don{'’'}t approve it,
            the recipient isn{'’'}t paid, but you keep the USDC.
          </Txt>
          <Txt size={14} muted lh={1.48} style={{ marginTop: 8 }} testID="two-step-reason">
            Why: this coin{'’'}s swap route is too large to fit in one transaction with the payment. Its risk rating is
            not the reason.
          </Txt>
          <Txt size={14} weight={600} style={{ marginTop: 10, minHeight: 20 }} accessibilityLiveRegion="polite">
            {status}
          </Txt>
          <View style={styles.twoStepActions}>
            <PrimaryButton label="Choose another coin" disabled={busy} onPress={chooseOther} />
            <SecondaryButton label="Pay in two steps" disabled={busy} onPress={payTwoSteps} />
          </View>
        </View>
        <View style={{ marginTop: 12, alignItems: 'center' }}>
          <CoinGeckoCredit />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  assembly: { marginTop: 22, flex: 1, minHeight: 0 },
  defaultNote: { marginTop: 8, marginHorizontal: 20 },
  runway: { marginTop: -6, flex: 1, overflow: 'hidden', zIndex: 8, paddingHorizontal: 20 },
  pushCue: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: 46,
    alignItems: 'center',
    gap: 6,
    zIndex: 2,
  },
  cardWrap: { marginTop: 140, zIndex: 6 },
  releaseCue: { position: 'absolute', left: 20, right: 20, bottom: 24, zIndex: 3 },
  splitBody: { flexGrow: 1, paddingTop: 22, paddingHorizontal: 20, gap: 18 },
  twoStepBody: { flex: 1, paddingTop: 16, paddingHorizontal: 20 },
  twoStepPanel: { marginTop: 20, flex: 1 },
  twoStepActions: { marginTop: 'auto', gap: 8 },
})
