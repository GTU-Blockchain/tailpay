/** Request payment flow: amount keypad, QR code, received, and rate error. */
import React, { useEffect, useState } from 'react'
import { Linking, Pressable, Share, StyleSheet, useWindowDimensions, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { proxyClient } from '@/src/api/proxyClient'
import {
  BackButton,
  ButtonRow,
  PrimaryButton,
  QuietButton,
  SecondaryButton,
  SettingsButton,
} from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { Tab } from '../components/Controls'
import { BackspaceIcon } from '../components/Icons'
import {
  BodyCopy,
  Divider,
  Footer,
  Hero,
  HeroAmount,
  Line,
  Lines,
  Screen,
  SectionTitle,
  TopBar,
} from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { QrCode } from '../components/QrCode'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { RATES, type FiatCode } from '../data/mock'
import { formatFixed, formatUsd, shortAddress, shouldStackUsdc, splitDecimalParts } from '../lib/format'
import { buildSolanaPayUrl } from '../lib/solanaPay'
import type { ScreenProps } from '../navigation/types'
import {
  buildRequestUrl,
  fetchLiveRate,
  requestAmountMountState,
  useRequestWatch,
  type Rate,
} from '../services/liveRequest'
import { fetchRate, solscanTxUrl } from '../services/payments'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { requestUsdc, useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

const CURRENCIES: FiatCode[] = ['TRY', 'USD', 'EUR']
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del']

/** Applies one keypad press to the typed amount (max 7 whole digits, 2 decimals). */
export function applyKey(input: string, key: string, pristine: boolean): string {
  if (key === 'del') return input.length <= 1 ? '0' : input.slice(0, -1)
  if (key === '.') return input.includes('.') ? input : input + '.'
  if (input === '0' || pristine) return key
  const parts = input.split('.')
  if (parts.length === 2 && parts[1].length >= 2) return input
  if (parts.length === 1 && parts[0].length >= 7) return input
  return input + key
}

/** The rate for `currency`; null in live mode until CoinGecko's rate has loaded. */
function useRate(currency: FiatCode, onError: () => void, enabled = true): Rate | null {
  const [loaded, setLoaded] = useState<{ code: FiatCode; rate: Rate } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const load = LIVE_WALLET ? fetchLiveRate(proxyClient, currency) : fetchRate(currency)
    load.then((rate) => alive && setLoaded({ code: currency, rate })).catch(() => alive && onError())
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, enabled])
  if (loaded?.code === currency) return loaded.rate
  // Demo rates are fixed; a live rate is never guessed.
  return LIVE_WALLET ? null : RATES[currency]
}

/* ---------- Amount ---------- */

export function RequestAmountScreen({ navigation, route }: ScreenProps<'RequestAmount'>) {
  const t = useTheme()
  const { width, fontScale } = useWindowDimensions()
  const { state, dispatch } = useAppState()
  const mount = requestAmountMountState(route.params?.keepAmount)
  const [pristine, setPristine] = useState(mount.pristine)
  const cur = state.fiatCurrency
  const input = state.fiatInput
  const rate = useRate(cur, () => navigation.replace('RateUnavailable'))

  const raw = input.split('.')
  const dispWhole = formatFixed(Number(raw[0] || '0'), 0)
  const dispCents = raw.length > 1 ? (raw[1] + '00').slice(0, 2) : '00'
  const usdc = rate ? requestUsdc(input, rate.perUsdc) : 0
  const usdcText = rate ? `= ${formatFixed(usdc, 2)} USDC` : '= … USDC'
  // When the amount and its USDC value no longer fit on one line, the USDC value moves under it.
  const usdcBelow = shouldStackUsdc(dispWhole, usdcText, width - 40, fontScale)

  // Every fresh request starts from 0; retrying from RateUnavailable keeps what the seller typed.
  useEffect(() => {
    if (mount.resetInput) dispatch({ type: 'setFiat', input: '0' })
  }, [dispatch, mount.resetInput])

  const press = (key: string) => {
    dispatch({ type: 'setFiat', input: applyKey(input, key, pristine) })
    setPristine(false)
  }

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
        <SettingsButton onPress={() => navigation.navigate('Settings')} />
      </TopBar>
      <Hero label="Request payment">
        <HeroAmount
          whole={dispWhole}
          cents={dispCents}
          unit={cur}
          trailing={
            usdcBelow ? undefined : (
              <Txt size={16} weight={600} muted numberOfLines={1}>
                {usdcText}
              </Txt>
            )
          }
          trailingLabel={usdcBelow ? undefined : usdcText}
        />
        {usdcBelow ? (
          <Txt size={14} weight={600} muted numberOfLines={1} style={styles.usdcBelow}>
            {usdcText}
          </Txt>
        ) : null}
      </Hero>
      <View style={styles.currencyTabs} accessibilityRole="tablist" accessibilityLabel="Currency">
        {CURRENCIES.map((c) => (
          <Tab key={c} label={c} active={c === cur} onPress={() => dispatch({ type: 'setFiat', currency: c })} />
        ))}
      </View>
      <View style={styles.rateBlock}>
        <View style={styles.rateMeta}>
          <Txt size={14} muted>
            {rate?.rateText ?? 'Loading the rate…'}
          </Txt>
          <CoinGeckoCredit prefix="Price data by" />
        </View>
      </View>

      <View style={styles.keypad} accessibilityLabel="Amount keypad">
        {KEYS.map((k) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={k === 'del' ? 'Backspace' : k === '.' ? 'Decimal point' : k}
            onPress={() => press(k)}
            style={({ pressed }) => [
              styles.key,
              pressed ? { backgroundColor: t.surface, transform: [{ scale: 0.96 }] } : null,
            ]}
          >
            {k === 'del' ? (
              <BackspaceIcon color={t.ink} />
            ) : (
              <Txt size={26} weight={600} tabular>
                {k}
              </Txt>
            )}
          </Pressable>
        ))}
      </View>

      <Footer style={{ marginTop: 0 }}>
        <PrimaryButton
          label="Show QR"
          disabled={usdc <= 0}
          onPress={() => navigation.navigate('RequestCode', { usdc })}
        />
      </Footer>
    </Screen>
  )
}

/* ---------- Code ---------- */

export function RequestCodeScreen({ navigation, route }: ScreenProps<'RequestCode'>) {
  const t = useTheme()
  const toast = useToast()
  const { state, dispatch } = useAppState()
  const fixed = route.params?.usdc
  const rate = useRate(state.fiatCurrency, () => navigation.replace('RateUnavailable'), fixed == null)
  const usdc = fixed ?? ((rate ? requestUsdc(state.fiatInput, rate.perUsdc) : 0) || 4.9)
  const parts = splitDecimalParts(usdc)
  const fiat = splitDecimalParts(parseFloat(state.fiatInput) || 0)
  const fiatText = `${fiat.whole}.${fiat.cents} ${state.fiatCurrency}`
  // Live: one code with one fresh reference for as long as this screen is open.
  const [built] = useState(() => {
    if (!LIVE_WALLET || fixed == null) return null
    try {
      return buildRequestUrl(state.walletAddress, fixed, fiatText)
    } catch {
      return null
    }
  })
  const url = LIVE_WALLET ? (built?.url ?? '') : buildSolanaPayUrl(state.walletAddress, usdc)
  const [copied, setCopied] = useState(false)

  const watch = useRequestWatch(built, (paid) => {
    const got = Number(paid.receivedUsdc)
    const from = paid.sender ? shortAddress(paid.sender) : 'Unknown sender'
    const at = paid.blockTime ? paid.blockTime * 1000 : Date.now()
    dispatch({ type: 'receivePayment', usdc: got, from, signature: paid.signature, at })
    navigation.replace('RequestReceived', { usdc: got, from, signature: paid.signature })
  })
  const waitText = watch.short
    ? `${watch.short.receivedUsdc} USDC arrived, less than requested. Still waiting.`
    : watch.offline
      ? 'Can’t reach the network. Still checking…'
      : 'Waiting for payment'

  const copy = async () => {
    await Clipboard.setStringAsync(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const share = async () => {
    try {
      await Share.share({ message: url })
    } catch {
      toast('Couldn’t open sharing')
    }
  }

  // Mock: a real build would watch the wallet for an incoming transfer with this amount/reference.
  const simulateReceived = () => {
    const from = '9sTr4k…2mNp'
    dispatch({ type: 'receivePayment', usdc, from })
    navigation.replace('RequestReceived', { usdc, from })
  }

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label="Requesting" tone="strong" sub={fiatText}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={styles.qrStage}>
        <View style={[styles.qrPlate, { shadowOpacity: t.name === 'dark' ? 0 : 0.08 }]}>
          {url ? (
            <QrCode value={url} size={212} />
          ) : (
            <Txt size={14} muted align="center" style={{ width: 212 }}>
              Couldn{'’'}t make a code for this wallet. Go back and try again.
            </Txt>
          )}
        </View>
        <Txt size={14} weight={500} lh={1.4} align="center" style={{ marginTop: 18 }}>
          The payer can use any coin. You get USDC.
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={__DEV__ && !LIVE_WALLET ? 'Development build: simulates an incoming payment' : undefined}
          onPress={__DEV__ && !LIVE_WALLET ? simulateReceived : undefined}
          style={({ pressed }) => [styles.wait, pressed ? { backgroundColor: t.hairline } : null]}
        >
          <Txt size={14} weight={500} muted align="center" accessibilityLiveRegion="polite" testID="request-wait">
            {waitText}
          </Txt>
        </Pressable>
      </View>
      <Footer style={{ paddingTop: 16 }}>
        <ButtonRow>
          <PrimaryButton
            label={copied ? 'Link copied' : 'Copy link'}
            disabled={!url}
            onPress={copy}
            style={{ flex: 1, width: 'auto' }}
          />
          <SecondaryButton
            label="Share"
            disabled={!url}
            onPress={share}
            style={{ flex: 1, width: 'auto', height: 52 }}
          />
        </ButtonRow>
        <View style={{ marginTop: 12, alignItems: 'center' }}>
          <CoinGeckoCredit prefix="Price data by" />
        </View>
      </Footer>
    </Screen>
  )
}

/* ---------- Received ---------- */

function nowLabel() {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `Today, ${hh}:${mm}`
}

export function RequestReceivedScreen({ navigation, route }: ScreenProps<'RequestReceived'>) {
  const { state } = useAppState()
  const { usdc, from, signature } = route.params
  const parts = splitDecimalParts(usdc)
  const fiat = splitDecimalParts(parseFloat(state.fiatInput) || 0)
  const [time] = useState(nowLabel)
  const bal = state.balances.usdc ?? 0

  return (
    <Screen scroll>
      <TopBar />
      <Hero label={`You got ${usdc.toFixed(2)} USDC`} tone="strong">
        <HeroAmount sign="+" whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 24, marginHorizontal: 20, marginBottom: 6 }}>
        <CoinCard
          coinId="usdc"
          height={196}
          name="USDC"
          fiat={formatUsd(bal)}
          figure={bal.toFixed(2)}
          subline="New USDC balance"
        />
      </View>
      <Lines style={{ marginTop: 16 }}>
        <Line label="From" value={from} />
        <Line label="Time" value={time} />
        <Line label="Requested" value={`${fiat.whole}.${fiat.cents} ${state.fiatCurrency}`} />
        <Line label="Added to" value="USDC" />
      </Lines>
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Done" onPress={() => navigation.popToTop()} />
        {signature ? (
          <QuietButton label="View on Solscan" onPress={() => Linking.openURL(solscanTxUrl(signature))} />
        ) : null}
      </Footer>
    </Screen>
  )
}

/* ---------- Rate unavailable ---------- */

export function RateUnavailableScreen({ navigation }: ScreenProps<'RateUnavailable'>) {
  const { state, dispatch } = useAppState()
  const fiat = splitDecimalParts(parseFloat(state.fiatInput) || 0)
  // The typed amount is kept: a retry only reloads the rate.
  const retry = (currency: FiatCode) => {
    dispatch({ type: 'setFiat', currency })
    navigation.replace('RequestAmount', { keepAmount: true })
  }
  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label="Request payment">
        <HeroAmount whole={fiat.whole} cents={fiat.cents} unit={state.fiatCurrency} />
      </Hero>
      <View style={styles.currencyTabs}>
        {CURRENCIES.map((c) => (
          <Tab key={c} label={c} active={c === state.fiatCurrency} onPress={() => retry(c)} />
        ))}
      </View>
      <Divider />
      <View style={{ marginTop: 26, marginHorizontal: 20 }}>
        <SectionTitle>Couldn{'’'}t load the exchange rate</SectionTitle>
        <BodyCopy>A payment code needs a live exchange rate. Check your connection and try again.</BodyCopy>
      </View>
      <Footer centered style={{ paddingTop: 16 }}>
        <PrimaryButton label="Retry" onPress={() => retry(state.fiatCurrency)} />
        <CoinGeckoCredit prefix="Price data by" />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  currencyTabs: { marginTop: 10, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rateBlock: { marginTop: 10, paddingHorizontal: 20 },
  usdcBelow: { marginTop: 2 },
  rateMeta: { marginTop: 4, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  keypad: {
    marginTop: 'auto',
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
  },
  key: { width: '33.333%', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  qrStage: { marginTop: 22, alignItems: 'center', paddingHorizontal: 20 },
  qrPlate: {
    width: 236,
    height: 236,
    padding: 12,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#111316',
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  wait: {
    minHeight: 44,
    paddingHorizontal: 14,
    marginTop: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
