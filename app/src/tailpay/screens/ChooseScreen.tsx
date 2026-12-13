import React, { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated'
import { BackButton, PrimaryButton, TextLink } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { Tab } from '../components/Controls'
import { Footer, Hero, HeroAmount, Screen, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { RiskBadge } from '../components/RiskBadge'
import { SplitBar, SplitCards } from '../components/SplitCards'
import { Txt } from '../components/Txt'
import { formatBalance, splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import type { Quote, SplitQuoteLeg } from '../services/payments'
import { coinOf, useAppState } from '../state/AppState'
import { usePayment } from '../state/usePayment'

/** Prototype geometry was tuned for a 294px card; everything scales from that. */
const REF_CARD_W = 294
const FAN_SPRING = { stiffness: 260, damping: 25, mass: 1 }

export function fanGeom(idx: number, pos: number, cardW: number) {
  'worklet'
  const k = cardW / REF_CARD_W
  const d = idx - pos
  const absD = Math.abs(d)
  let tx = d * 246 * k
  if (absD > 1) tx = Math.sign(d) * (246 + (absD - 1) * 34) * k
  const ty = Math.min(44, absD * 22)
  const rot = Math.max(-15, Math.min(15, d * 7.5))
  const sc = Math.max(0.84, 1 - absD * 0.08)
  const op = absD > 2.3 ? 0 : Math.max(0.65, 1 - Math.max(0, absD - 1.2) * 0.35)
  const z = 20 - Math.round(absD * 5)
  const textOp = Math.max(0, Math.min(1, 1 - absD * 1.45))
  return { tx, ty, rot, sc, op, z, textOp }
}

export function ChooseScreen({ navigation }: ScreenProps<'Choose'>) {
  const { state, dispatch } = useAppState()
  const { request, quotes, selected } = usePayment()
  const reduceMotion = useReducedMotion()
  const [stageW, setStageW] = useState(0)

  const idx = Math.max(
    0,
    quotes.findIndex((q) => q.coinId === selected?.coinId),
  )
  const pos = useSharedValue(idx)
  const startPos = useSharedValue(0)
  const target = useSharedValue(idx)

  // Keep the fan in sync when the selection changes elsewhere (tabs, All coins sheet).
  useEffect(() => {
    if (target.get() === idx) return
    target.set(idx)
    pos.set(reduceMotion ? idx : withSpring(idx, FAN_SPRING))
  }, [idx, pos, reduceMotion, target])

  if (!selected) return null
  if (selected.split) return <SplitChoose quote={selected} legs={selected.split} navigation={navigation} />

  const selectIndex = (i: number) => {
    const clamped = Math.max(0, Math.min(quotes.length - 1, i))
    const q = quotes[clamped]
    if (q && q.coinId !== state.selectedCoin) dispatch({ type: 'selectCoin', coinId: q.coinId })
  }

  const onSnap = (i: number) => {
    target.set(i)
    selectIndex(i)
  }

  const onCardTap = (i: number) => {
    if (i === target.get()) navigation.navigate('Confirm')
    else selectIndex(i)
  }

  const last = quotes.length - 1
  const pan = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-14, 14])
    .onBegin(() => {
      cancelAnimation(pos)
      startPos.set(pos.get())
    })
    .onUpdate((e) => {
      let raw = startPos.get() - e.translationX / 220
      if (raw < 0) raw *= 0.32
      if (raw > last) raw = last + (raw - last) * 0.32
      pos.set(raw)
    })
    .onEnd((e) => {
      const vx = e.velocityX / 1000
      const snap = Math.max(0, Math.min(last, Math.round(pos.get() - vx * 0.16)))
      pos.set(withSpring(snap, { ...FAN_SPRING, velocity: -vx * 2.2 }))
      runOnJS(onSnap)(snap)
    })
    .onFinalize((_e, success) => {
      // A touch that never became a pan: settle back onto the current card.
      if (!success) pos.set(withSpring(Math.round(pos.get()), FAN_SPRING))
    })

  const parts = splitDecimalParts(request.amount)
  const cardW = Math.max(0, stageW - 56)

  const tabs = quotes.map((q, i) => (
    <Tab key={q.coinId} label={q.name} active={i === idx} onPress={() => selectIndex(i)} />
  ))

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label={request.label + ' gets'} sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>

      <View style={styles.context}>
        <View style={{ flexShrink: 1 }}>
          <Txt size={16} weight={600} ls={-0.01} lh={1.3}>
            {selected.contextLine}
          </Txt>
          <Txt size={14} muted lh={1.3} style={{ marginTop: 2 }}>
            You have {formatBalance(coinOf(state, selected.coinId), state.balances[selected.coinId] ?? 0)}{' '}
            {selected.name}
          </Txt>
        </View>
        <TextLink label="All coins" onPress={() => navigation.navigate('AllCoins')} />
      </View>

      <GestureDetector gesture={pan}>
        <View
          style={styles.stage}
          onLayout={(e: LayoutChangeEvent) => setStageW(e.nativeEvent.layout.width)}
          accessibilityRole="adjustable"
          accessibilityLabel={`${selected.name}, ${selected.payAmountStr} ${selected.name}, ${selected.payUsdStr}, ${selected.risk}`}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'increment') selectIndex(idx + 1)
            else if (e.nativeEvent.actionName === 'decrement') selectIndex(idx - 1)
            else navigation.navigate('Confirm')
          }}
        >
          {cardW > 0
            ? quotes.map((q, i) => (
                <FanCard key={q.coinId} quote={q} index={i} pos={pos} cardW={cardW} onTap={onCardTap} />
              ))
            : null}
        </View>
      </GestureDetector>

      {quotes.length > 5 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.tabs, styles.tabsScroll]}
          accessibilityRole="tablist"
          accessibilityLabel="Coins ordered cheapest first"
        >
          {tabs}
        </ScrollView>
      ) : (
        <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="Coins ordered cheapest first">
          {tabs}
        </View>
      )}

      {/* Why this coin is rated the way it is: always on screen; the choice stays with the user. */}
      {selected.reasons?.length ? (
        <View style={styles.reasons} testID="choose-reasons">
          <View style={styles.reasonsTitle}>
            <Txt size={16} weight={700} ls={-0.01} lh={1.3}>
              Why this rating
            </Txt>
            {selected.riskLevel ? <RiskBadge level={selected.riskLevel} /> : null}
          </View>
          {selected.reasons.map((reason, i) => (
            <Txt key={i} size={15} lh={1.4}>
              {'· ' + reason}
            </Txt>
          ))}
        </View>
      ) : null}

      <Footer centered style={{ paddingTop: 18 }}>
        <PrimaryButton label={'Continue with ' + selected.name} onPress={() => navigation.navigate('Confirm')} />
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

/** No single coin can pay: two or three coins together, with the share of each. */
function SplitChoose({
  quote,
  legs,
  navigation,
}: {
  quote: Quote
  legs: SplitQuoteLeg[]
  navigation: ScreenProps<'Choose'>['navigation']
}) {
  const { request } = usePayment()
  const parts = splitDecimalParts(request.amount)
  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <ScrollView
        style={styles.splitScroll}
        contentContainerStyle={styles.splitScrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Hero label={request.label + ' gets'} sub={request.recipientShort} subFull={request.recipient}>
          <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
        </Hero>
        <View style={styles.split} testID="choose-split">
          <View>
            <Txt size={20} weight={700} ls={-0.02} lh={1.22}>
              {quote.topUp ? `Your USDC and ${legs[1].name}` : `Pay with ${legs.length} coins`}
            </Txt>
            <Txt size={15} muted lh={1.45} style={{ marginTop: 4 }}>
              {quote.topUp
                ? `Your USDC isn’t enough on its own, and no single coin can make this payment. ${legs[1].name} pays the rest, in the same transaction.`
                : legs.length > 2
                  ? 'No single coin or pair of coins can make this payment. These three can, at the lowest cost we found.'
                  : 'No single coin can make this payment. These two can, at the lowest cost we found.'}
            </Txt>
          </View>
          <SplitBar legs={legs} />
          <SplitCards legs={legs} height={legs.length > 2 ? 96 : 104} />
        </View>
        <View style={styles.reasons} testID="choose-reasons">
          <View style={styles.reasonsTitle}>
            <Txt size={16} weight={700} ls={-0.01} lh={1.3}>
              Why these coins
            </Txt>
          </View>
          {/* A split's first reason repeats the line above; a top-up's first reason is new. */}
          {quote.reasons?.slice(quote.topUp ? 0 : 1).map((reason, i) => (
            <Txt key={i} size={15} lh={1.4}>
              {'· ' + reason}
            </Txt>
          ))}
        </View>
      </ScrollView>
      <Footer centered style={{ paddingTop: 16 }}>
        <PrimaryButton
          label={
            quote.topUp
              ? `Continue with USDC and ${legs[1].name}`
              : legs.length > 2
                ? 'Continue with all three'
                : 'Continue with both coins'
          }
          onPress={() => navigation.navigate('Confirm')}
        />
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

function FanCard({
  quote,
  index,
  pos,
  cardW,
  onTap,
}: {
  quote: Quote
  index: number
  pos: SharedValue<number>
  cardW: number
  onTap: (i: number) => void
}) {
  const cardStyle = useAnimatedStyle(() => {
    const g = fanGeom(index, pos.value, cardW)
    return {
      zIndex: g.z,
      elevation: Math.max(1, g.z / 2.5),
      opacity: g.op,
      transform: [{ translateX: g.tx }, { translateY: g.ty }, { rotate: g.rot + 'deg' }, { scale: g.sc }],
    }
  })
  const textStyle = useAnimatedStyle(() => ({ opacity: fanGeom(index, pos.value, cardW).textOp }))

  const tap = Gesture.Tap()
    .maxDistance(8)
    .onEnd((_e, success) => {
      if (success) runOnJS(onTap)(index)
    })

  return (
    <GestureDetector gesture={tap}>
      <Animated.View style={[styles.fanCard, { width: cardW, height: 196 }, cardStyle]}>
        <CoinCard
          coinId={quote.coinId}
          width={cardW}
          height={196}
          name={quote.name}
          fiat={quote.payUsdStr}
          figure={quote.payAmountStr}
          unit={quote.name}
          figureSize={29}
          subline={quote.risk}
          sublineStrong={quote.riskHigh}
          riskLevel={quote.riskLevel}
          art={{ size: 128, right: -28, bottom: -30 }}
          contentStyle={textStyle}
        />
      </Animated.View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  tabsScroll: { gap: 18, justifyContent: 'flex-start' },
  reasons: { marginTop: 14, paddingHorizontal: 20, gap: 3 },
  // The rating badge sits at the far right of its title.
  reasonsTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 4,
  },
  context: {
    marginTop: 28,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  stage: {
    marginTop: 18,
    height: 242,
    paddingTop: 8,
    alignItems: 'center',
    overflow: 'visible',
  },
  split: { marginTop: 16, paddingHorizontal: 20, gap: 12 },
  splitScroll: { flex: 1 },
  splitScrollContent: { paddingBottom: 12 },
  fanCard: { position: 'absolute', top: 8 },
  tabs: {
    marginTop: 10,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
})
