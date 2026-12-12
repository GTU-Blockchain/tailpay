import React, { useCallback, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { BlurTargetView } from 'expo-blur'
import { ACTION_COLORS, ActionCard, BackButton, SecondaryButton, SettingsButton, TextLink } from '../components/Buttons'
import { useTailpayExit } from '../state/exit'
import { CoinRow } from '../components/Controls'
import { PayArrowIcon, QrIcon, RightChevron } from '../components/Icons'
import { BodyCopy, Footer, Hero, HeroAmount, Screen, SectionTitle, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { LogoMark } from '../components/LogoMark'
import { PayChooser } from '../components/PayChooser'
import { Txt } from '../components/Txt'
import type { CoinId } from '../data/coins'
import { formatBalance, formatUsd, splitDecimalParts } from '../lib/format'
import { lerp, useProgress } from '../lib/useProgress'
import type { ScreenProps } from '../navigation/types'
import { useLiveWallet } from '../services/useLiveWallet'
import { coinOf, isWalletEmpty, totalUsd, useAppState, type HomeRoll } from '../state/AppState'
import { homeLedger } from '../state/homeLedger'
import { useTheme } from '../theme/ThemeProvider'
import { EmptyWalletView } from './EmptyWalletScreen'

export function HomeScreen({ navigation }: ScreenProps<'Home'>) {
  const t = useTheme()
  const { state, dispatch } = useAppState()
  const [roll, setRoll] = useState<HomeRoll | null>(null)
  const [expanded, setExpanded] = useState(false)
  // The "Pay" sheet (paste a link or scan a QR); the home screen behind it is blurred.
  const [choosing, setChoosing] = useState(false)
  const closeChooser = useCallback(() => setChoosing(false), [])
  const blurTarget = useRef<ComponentRef<typeof View>>(null)
  const onExit = useTailpayExit()
  const { reload } = useLiveWallet()

  // Pick up a pending balance roll (after a payment or a received payment) when Home regains focus.
  useFocusEffect(
    useCallback(() => {
      if (state.pendingHomeRoll) {
        setRoll(state.pendingHomeRoll)
        dispatch({ type: 'clearHomeRoll' })
      }
    }, [state.pendingHomeRoll, dispatch]),
  )
  const p = useProgress(roll != null, { delay: 80, duration: 740, key: roll })

  // Connected wallet still loading, or it failed before anything loaded: no balances to show yet.
  if (state.walletSource === 'live' && state.walletStatus !== 'ready' && state.ledgerOrder.length === 0) {
    const failed = state.walletStatus === 'error'
    return (
      <Screen scroll>
        <TopBar>
          {onExit ? <BackButton label="Close" onPress={onExit} /> : <LogoMark />}
          <SettingsButton onPress={() => navigation.navigate('Settings')} />
        </TopBar>
        <Hero label="Total balance" caps>
          <HeroAmount prefix="$" whole="0" cents="00" />
        </Hero>
        <View style={[styles.status, { borderTopColor: t.hairline }]}>
          <SectionTitle>{failed ? 'Could not load your coins' : 'Loading your coins…'}</SectionTitle>
          <BodyCopy>{failed ? state.walletError : 'Reading your wallet and CoinGecko prices.'}</BodyCopy>
          {failed ? <SecondaryButton label="Try again" onPress={reload} style={{ marginTop: 16 }} /> : null}
        </View>
      </Screen>
    )
  }

  if (isWalletEmpty(state)) {
    return (
      <EmptyWalletView
        onSettings={() => navigation.navigate('Settings')}
        onRequest={() => navigation.navigate('RequestAmount')}
      />
    )
  }

  const balances = { ...state.balances }
  const usds = { ...state.usds }
  let total = totalUsd(state)
  if (roll && p < 1) {
    if (roll.coinId && roll.fromBalance != null && roll.toBalance != null) {
      balances[roll.coinId] = lerp(roll.fromBalance, roll.toBalance, p)
      usds[roll.coinId] = lerp(roll.fromUsd!, roll.toUsd!, p)
    }
    if (roll.usdcChanged && roll.fromUsdc != null && roll.toUsdc != null) {
      balances.usdc = lerp(roll.fromUsdc, roll.toUsdc, p)
      usds.usdc = balances.usdc
    }
    total = lerp(roll.fromTotal, roll.toTotal, p)
  }
  const parts = splitDecimalParts(total)
  const order = state.ledgerOrder.filter((k) => state.balances[k] > 0 || k === 'sol' || k === roll?.coinId)
  const ledger = homeLedger(order, state.coins, state.balances, expanded, roll?.coinId)

  const openCoin = (coinId: CoinId) => navigation.navigate('CoinDetail', { coinId })
  const coinRow = (coinId: CoinId) => {
    const def = coinOf(state, coinId)
    const qty = formatBalance(def, balances[coinId])
    const val = def.priceUsd === null && balances[coinId] > 0 ? 'No price' : formatUsd(usds[coinId])
    return (
      <CoinRow
        key={coinId}
        coinId={coinId}
        title={def.name}
        // Notes such as "Kept for network fees" stay on the coin's own page.
        subtitle={def.fullName}
        // Amount held on the right, its dollar value under it.
        right={qty}
        rightSub={val}
        muted={!def.spendable}
        onPress={() => openCoin(coinId)}
        accessibilityLabel={[def.name, def.fullName, qty, val].filter(Boolean).join(', ')}
      />
    )
  }
  const canFold = expanded || ledger.hiddenCount > 0

  // Only the balance and coins scroll: Scan to pay and Request stay on screen with any number of coins.
  return (
    <View style={styles.scroll}>
      <BlurTargetView ref={blurTarget} style={styles.scroll}>
        <Screen>
          <TopBar>
            {onExit ? <BackButton label="Close" onPress={onExit} /> : <LogoMark />}
            <SettingsButton onPress={() => navigation.navigate('Settings')} />
          </TopBar>
          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} bounces={false}>
            <Hero label="Total balance" caps>
              <HeroAmount prefix="$" whole={parts.whole} cents={parts.cents} />
            </Hero>

            <View style={styles.ledger}>
              <Txt
                size={15}
                weight={600}
                ls={-0.01}
                style={[styles.ledgerTitle, { borderBottomColor: t.hairline }]}
                accessibilityRole="header"
              >
                Wallet Tokens ({order.length})
              </Txt>
              {ledger.shown.map(coinRow)}
              {canFold && ledger.shown.length + ledger.hiddenCount > 0 ? (
                <TextLink
                  label={expanded ? 'Show fewer' : `Show ${ledger.hiddenCount} more`}
                  onPress={() => setExpanded(!expanded)}
                  style={styles.more}
                />
              ) : null}
              {ledger.locked.map(coinRow)}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'Last Activities, ' + state.lastPaymentText}
              onPress={() => navigation.navigate('Activity')}
              style={({ pressed }) => [styles.lastPay, { borderTopColor: t.hairline, opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={{ flexShrink: 1 }}>
                <Txt size={15} weight={600} ls={-0.01} lh={1.3}>
                  Last Activities
                </Txt>
                <Txt size={13} muted lh={1.35} numberOfLines={1} style={{ marginTop: 2 }}>
                  {state.lastPaymentText}
                </Txt>
              </View>
              <View style={{ opacity: 0.65 }}>
                <RightChevron color={t.muted} />
              </View>
            </Pressable>
          </ScrollView>

          <Footer style={{ paddingTop: 16 }}>
            <View style={styles.actions}>
              <ActionCard
                title="Pay"
                subtitle="Scan QR or paste link"
                icon={<PayArrowIcon color="#FFFFFF" size={17} />}
                color={ACTION_COLORS.pay}
                onPress={() => setChoosing(true)}
              />
              <ActionCard
                title="Request"
                subtitle="Get paid in USDC"
                icon={<QrIcon color="#FFFFFF" size={17} />}
                color={ACTION_COLORS.request}
                onPress={() => navigation.navigate('RequestAmount')}
              />
            </View>
            <CoinGeckoCredit />
          </Footer>
        </Screen>
      </BlurTargetView>
      {choosing ? (
        <PayChooser
          blurTarget={blurTarget}
          onClose={closeChooser}
          onPaste={() => {
            setChoosing(false)
            navigation.navigate('Paste')
          }}
          onScan={() => {
            setChoosing(false)
            navigation.navigate('Scan')
          }}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  ledger: { marginTop: 40, paddingHorizontal: 20, gap: 12 },
  ledgerTitle: { paddingBottom: 10, marginBottom: 4, borderBottomWidth: 1 },
  more: { alignSelf: 'flex-start', marginTop: 6, marginBottom: 4, marginLeft: 52 },
  status: { marginTop: 32, marginHorizontal: 20, paddingTop: 24, borderTopWidth: 1 },
  lastPay: {
    marginTop: 16,
    marginBottom: 8,
    marginHorizontal: 20,
    paddingVertical: 12,
    minHeight: 44,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actions: { flexDirection: 'row', gap: 10 },
})
