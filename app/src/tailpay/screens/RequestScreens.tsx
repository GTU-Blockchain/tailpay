/** Request payment flow: amount keypad, QR code, received, and rate error. */
import React, { useEffect, useState } from 'react'
import { Pressable, Share, StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { BackButton, ButtonRow, PrimaryButton, SecondaryButton } from '../components/Buttons'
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
import { formatFixed, formatUsd, splitDecimalParts } from '../lib/format'
import { buildSolanaPayUrl } from '../lib/solanaPay'
import type { ScreenProps } from '../navigation/types'
import { fetchRate } from '../services/payments'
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

function useRate(currency: FiatCode, onError: () => void) {
  const [rate, setRate] = useState(RATES[currency])
  useEffect(() => {
    let alive = true
    fetchRate(currency)
      .then((r) => alive && setRate(r))
      .catch(() => alive && onError())
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency])
  return rate
}

/* ---------- Amount ---------- */

export function RequestAmountScreen({ navigation }: ScreenProps<'RequestAmount'>) {
  const t = useTheme()
  const { state, dispatch } = useAppState()
  const [pristine, setPristine] = useState(true)
  const cur = state.fiatCurrency
  const input = state.fiatInput
  const rate = useRate(cur, () => navigation.replace('RateUnavailable'))

  const raw = input.split('.')
  const dispWhole = formatFixed(Number(raw[0] || '0'), 0)
  const dispCents = raw.length > 1 ? (raw[1] + '00').slice(0, 2) : '00'
  const usdc = requestUsdc(input, rate.perUsdc)
  const typed = splitDecimalParts(parseFloat(input) || 0)

  const press = (key: string) => {
    dispatch({ type: 'setFiat', input: applyKey(input, key, pristine) })
    setPristine(false)
  }

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label="Request payment">
        <HeroAmount whole={dispWhole} cents={dispCents} unit={cur} />
      </Hero>
      <View style={styles.currencyTabs} accessibilityRole="tablist" accessibilityLabel="Currency">
        {CURRENCIES.map((c) => (
          <Tab key={c} label={c} active={c === cur} onPress={() => dispatch({ type: 'setFiat', currency: c })} />
        ))}
      </View>
      <View style={styles.rateBlock}>
        <Txt size={15} weight={600} lh={1.35}>
          {typed.whole}.{typed.cents} {cur} is about {usdc.toFixed(2)} USDC
        </Txt>
        <View style={styles.rateMeta}>
          <Txt size={14} muted>
            {rate.rateText}
          </Txt>
          <CoinGeckoCredit prefix="Rate by" />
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
        <PrimaryButton label="Show code" disabled={usdc <= 0} onPress={() => navigation.navigate('RequestCode')} />
      </Footer>
    </Screen>
  )
}

/* ---------- Code ---------- */

export function RequestCodeScreen({ navigation }: ScreenProps<'RequestCode'>) {
  const t = useTheme()
  const toast = useToast()
  const { state, dispatch } = useAppState()
  const rate = useRate(state.fiatCurrency, () => navigation.replace('RateUnavailable'))
  const usdc = requestUsdc(state.fiatInput, rate.perUsdc) || 4.9
  const parts = splitDecimalParts(usdc)
  const fiat = splitDecimalParts(parseFloat(state.fiatInput) || 0)
  const url = buildSolanaPayUrl(state.walletAddress, usdc)
  const [copied, setCopied] = useState(false)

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
      <Hero label="Requesting" tone="strong" sub={`${fiat.whole}.${fiat.cents} ${state.fiatCurrency}`}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={styles.qrStage}>
        <View style={[styles.qrPlate, { shadowOpacity: t.name === 'dark' ? 0 : 0.08 }]}>
          <QrCode value={url} size={212} />
        </View>
        <Txt size={14} weight={500} lh={1.4} align="center" style={{ marginTop: 18 }}>
          The payer can use any coin. You get USDC.
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={__DEV__ ? 'Development build: simulates an incoming payment' : undefined}
          onPress={__DEV__ ? simulateReceived : undefined}
          style={({ pressed }) => [styles.wait, pressed ? { backgroundColor: t.hairline } : null]}
        >
          <Txt size={14} weight={500} muted>
            Waiting for payment
          </Txt>
        </Pressable>
      </View>
      <Footer style={{ paddingTop: 16 }}>
        <ButtonRow>
          <PrimaryButton
            label={copied ? 'Link copied' : 'Copy link'}
            onPress={copy}
            style={{ flex: 1, width: 'auto' }}
          />
          <SecondaryButton label="Share" onPress={share} style={{ flex: 1, width: 'auto', height: 52 }} />
        </ButtonRow>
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
  const { usdc, from } = route.params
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
      </Footer>
    </Screen>
  )
}

/* ---------- Rate unavailable ---------- */

export function RateUnavailableScreen({ navigation }: ScreenProps<'RateUnavailable'>) {
  const { state, dispatch } = useAppState()
  const fiat = splitDecimalParts(parseFloat(state.fiatInput) || 0)
  const retry = (currency: FiatCode, input?: string) => {
    dispatch({ type: 'setFiat', currency, input })
    navigation.replace('RequestAmount')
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
          <Tab
            key={c}
            label={c}
            active={c === state.fiatCurrency}
            onPress={c === 'USD' ? () => retry('USD', '4.90') : () => retry(c)}
          />
        ))}
      </View>
      <Divider />
      <View style={{ marginTop: 26, marginHorizontal: 20 }}>
        <SectionTitle>Couldn{'’'}t load the exchange rate</SectionTitle>
        <BodyCopy>A payment code needs a live exchange rate. Check your connection and try again.</BodyCopy>
      </View>
      <Footer centered style={{ paddingTop: 16 }}>
        <PrimaryButton label="Retry" onPress={() => retry(state.fiatCurrency)} />
        <CoinGeckoCredit prefix="Rate by" />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  currencyTabs: { marginTop: 10, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rateBlock: { marginTop: 10, paddingHorizontal: 20 },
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
