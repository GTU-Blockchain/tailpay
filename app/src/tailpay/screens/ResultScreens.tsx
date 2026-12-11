/**
 * Payment outcome and edge-case screens: No coin can pay, Failed, Status unknown,
 * Over limit, Practice result.
 */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { BackButton, PrimaryButton, QuietButton, SecondaryButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { CoinRow, SolDividerRow } from '../components/Controls'
import { ClockWarnIcon } from '../components/Icons'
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
import { SlotHousing, SlotUpperLip } from '../components/Slot'
import { Txt } from '../components/Txt'
import type { CoinId } from '../data/coins'
import { CONFIG } from '../data/mock'
import { formatBalance, formatFixed, formatUsd, formatUsdc, splitDecimalParts } from '../lib/format'
import { useBackToHome } from '../lib/useBackToHome'
import type { ScreenProps } from '../navigation/types'
import { failureText, liveCapUsdc, splitSpentText } from '../services/livePayment'
import { solscanTxUrl, spentText } from '../services/payments'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { coinOf, useAppState } from '../state/AppState'
import { noCoinRows } from '../state/noCoin'
import { usePayment } from '../state/usePayment'
import { useTheme } from '../theme/ThemeProvider'
import { PracticeMark } from './ConfirmScreen'

function useHeroParts() {
  const { request } = usePayment()
  return { request, parts: splitDecimalParts(request.amount) }
}

/** A static card resting under the slot (Failed / Practice result). */
function RestingCard({ coinId, subline }: { coinId: CoinId; subline: string }) {
  const { state } = useAppState()
  const def = coinOf(state, coinId)
  return (
    <View style={{ marginTop: 22 }}>
      <SlotHousing />
      <View style={styles.runway}>
        <CoinCard
          coinId={coinId}
          height={196}
          name={def.name}
          fiat={formatUsd(state.usds[coinId] ?? 0)}
          figure={formatBalance(def, state.balances[coinId] ?? 0)}
          subline={subline}
        />
      </View>
      <SlotUpperLip />
    </View>
  )
}

/* ---------- No coin can pay ---------- */

export function NoCoinScreen({ navigation }: ScreenProps<'NoCoin'>) {
  const t = useTheme()
  const { state } = useAppState()
  const { request, parts } = useHeroParts()
  const held = noCoinRows(state, LIVE_WALLET)
  const largest = held[0] ? (state.usds[held[0]] ?? 0) : 0
  const usdc = state.balances.usdc ?? 0

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.popToTop()} />
      </TopBar>
      <Hero label={request.label + ' gets'}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 26, paddingHorizontal: 20 }}>
        <SectionTitle>No coin can cover this payment</SectionTitle>
        <BodyCopy>
          {held.length
            ? `Your largest coin covers ${formatUsd(largest)} of ${formatUsd(request.amount)}.`
            : 'You have no coin that can be swapped for this payment.'}
        </BodyCopy>
        {LIVE_WALLET && usdc > 0 ? (
          <BodyCopy style={{ marginTop: 8 }}>
            You have {formatUsdc(usdc)}. Paying straight from USDC isn{'’'}t supported yet.
          </BodyCopy>
        ) : null}
        <View style={[styles.nocoinList, { borderTopColor: t.hairline }]}>
          {held.map((k) => (
            <CoinRow
              key={k}
              coinId={k}
              title={coinOf(state, k).name}
              qty={formatBalance(coinOf(state, k), state.balances[k] ?? 0)}
              note={'Short by ' + formatUsd(Math.max(0, request.amount - (state.usds[k] ?? 0)))}
              right={formatUsd(state.usds[k] ?? 0)}
              style={{ minHeight: 60 }}
            />
          ))}
          <SolDividerRow>
            <CoinRow
              coinId="sol"
              title="SOL"
              qty={formatBalance(coinOf(state, 'sol'), state.balances.sol ?? 0)}
              note={coinOf(state, 'sol').note}
              right={formatUsd(state.usds.sol ?? 0)}
              muted
              style={{ alignItems: 'flex-start' }}
            />
          </SolDividerRow>
        </View>
      </View>
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Scan another code" onPress={() => navigation.replace('Scan')} />
        <QuietButton label="Back to home" onPress={() => navigation.popToTop()} />
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

/* ---------- Payment failed ---------- */

export function FailedScreen({ navigation }: ScreenProps<'Failed'>) {
  const { state } = useAppState()
  const { request, parts } = useHeroParts()
  const { selected } = usePayment()
  const { result, error, solscanUrl } = state.payment
  const why = failureText(result, error)
  // The swap already landed: trying again would swap a second time. Only Home and Solscan.
  const keptUsdc = Boolean(result?.twoTxFallback?.userKeepsUsdc)
  useBackToHome(navigation, keptUsdc)
  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.popToTop()} />
      </TopBar>
      <Hero label={request.label} tone="strong" sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      {selected ? (
        <RestingCard
          // A split that stopped halfway swapped only its first coin(s); show the first.
          coinId={keptUsdc && selected.split ? selected.split[0].coinId : selected.coinId}
          subline={keptUsdc ? 'Swapped to USDC' : 'Balance unchanged'}
        />
      ) : null}
      <View style={{ paddingTop: 4, paddingHorizontal: 20 }}>
        <SectionTitle>Payment didn{'’'}t go through</SectionTitle>
        <BodyCopy>{keptUsdc ? why : 'Nothing was spent except a small network fee.'}</BodyCopy>
        {why && !keptUsdc ? (
          <Txt size={14} muted lh={1.45} style={{ marginTop: 8 }} selectable testID="failed-reason">
            {why}
          </Txt>
        ) : null}
      </View>
      <Footer style={{ paddingTop: 16 }}>
        {keptUsdc ? (
          <PrimaryButton label="Back to home" onPress={() => navigation.popToTop()} />
        ) : (
          <>
            <PrimaryButton label="Try again" onPress={() => navigation.replace('Confirm')} />
            {selected?.split ? null : (
              <SecondaryButton label="Choose another coin" onPress={() => navigation.goBack()} />
            )}
          </>
        )}
        {solscanUrl ? <QuietButton label="View on Solscan" onPress={() => Linking.openURL(solscanUrl)} /> : null}
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

/* ---------- Status unknown ---------- */

export function UnknownScreen({ navigation }: ScreenProps<'Unknown'>) {
  const t = useTheme()
  const { state } = useAppState()
  const txUrl = state.payment.solscanUrl ?? solscanTxUrl(state.payment.signature ?? undefined)
  useBackToHome(navigation)
  const { request, parts } = useHeroParts()
  const { selected } = usePayment()
  return (
    <Screen scroll>
      <TopBar />
      <Hero label="Status unknown" tone="warn" sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 22 }}>
        <SlotHousing locked />
      </View>
      <View style={[styles.unknownPanel, { backgroundColor: t.surfacePanel }]}>
        <View style={styles.kicker}>
          <ClockWarnIcon color={t.warn} />
          <Txt size={14} weight={600} color={t.warn}>
            Confirmation delayed
          </Txt>
        </View>
        <SectionTitle>We can{'’'}t confirm this payment yet</SectionTitle>
        <BodyCopy>Check it on Solscan before you try again, so you don{'’'}t pay twice.</BodyCopy>
      </View>
      <Lines style={{ marginTop: 22 }}>
        <Line label="Shop" value={request.label} />
        {selected ? (
          <Line
            label={selected.split ? 'Coins' : 'Coin'}
            value={
              selected.split
                ? splitSpentText(selected, state.payment.result, (leg) => coinOf(state, leg.coinId))
                : spentText(selected)
            }
          />
        ) : null}
        <Line label="Recipient" value={request.recipientShort} />
      </Lines>
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Open Solscan" onPress={() => Linking.openURL(txUrl)} />
        <SecondaryButton label="Back to home" onPress={() => navigation.popToTop()} />
      </Footer>
    </Screen>
  )
}

/* ---------- Over the limit ---------- */

export function OverLimitScreen({ navigation }: ScreenProps<'OverLimit'>) {
  const { request, parts } = useHeroParts()
  const cap = LIVE_WALLET ? liveCapUsdc() : formatFixed(CONFIG.paymentLimitUsdc, 2)
  const limit = cap ? cap + ' USDC' : 'Not set'
  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.popToTop()} />
      </TopBar>
      <Hero label={request.label} tone="strong" sub={request.recipientShort} subFull={request.recipient}>
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <View style={{ marginTop: 22 }}>
        <SlotHousing locked />
      </View>
      <View style={{ marginTop: 26, marginHorizontal: 20 }}>
        <SectionTitle>
          {cap ? `This payment is over the ${cap} USDC limit` : 'The payment limit is not set'}
        </SectionTitle>
        <BodyCopy>The request is for {formatUsdc(request.amount)}. Nothing has left your wallet.</BodyCopy>
      </View>
      <Divider />
      <Lines style={{ marginTop: 18 }}>
        <Line label="Payment limit" value={limit} />
        <Line label="Requested" value={formatUsdc(request.amount)} />
        <Line label="Shop" value={request.label} />
      </Lines>
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Scan another code" onPress={() => navigation.replace('Scan')} />
        <QuietButton label="Back to home" onPress={() => navigation.popToTop()} />
      </Footer>
    </Screen>
  )
}

/* ---------- Practice result (never says "Paid") ---------- */

export function PracticeResultScreen({ navigation }: ScreenProps<'PracticeResult'>) {
  const { state } = useAppState()
  const { parts } = useHeroParts()
  const { request, selected } = usePayment()
  // A live practice run reports what the simulated swap would spend and give back.
  const result = state.payment.result
  const spent = result?.estimatedInputSpentUi ?? null
  const change = result ? Number(result.estimatedChangeUsdc) : (selected?.changeUsdc ?? 0)
  const note = result?.twoTxFallback?.transferSimulationNote
  return (
    <Screen scroll>
      <TopBar>
        <PracticeMark />
      </TopBar>
      <Hero label="Practice payment worked" tone="strong">
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      {selected ? <RestingCard coinId={selected.coinId} subline="Balance unchanged" /> : null}
      <Txt size={16} weight={600} lh={1.3} style={{ paddingTop: 4, paddingHorizontal: 20 }}>
        Nothing was sent.
      </Txt>
      <Lines style={{ marginTop: 14 }}>
        <Line label="Shop" value={request.label} />
        {selected ? (
          <Line
            label={selected.split ? 'Coins' : 'Coin'}
            value={
              selected.split
                ? splitSpentText(selected, result, (leg) => coinOf(state, leg.coinId))
                : (spent && selected
                    ? formatBalance(coinOf(state, selected.coinId), Number(spent))
                    : selected.payAmountStr) +
                  ' ' +
                  selected.name
            }
          />
        ) : null}
        {selected ? <Line label="Change back" value={change > 0 ? formatUsdc(change) : 'None'} /> : null}
      </Lines>
      {note ? (
        <Txt size={14} muted lh={1.45} style={{ marginTop: 14, paddingHorizontal: 20 }}>
          {selected?.split ? 'The payment' : 'The second step'} can{'’'}t be fully checked in practice: it needs the
          USDC from the first swap.
        </Txt>
      ) : null}
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="Done" onPress={() => navigation.popToTop()} />
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  runway: { marginTop: -6, overflow: 'hidden', paddingTop: 24, paddingHorizontal: 20, paddingBottom: 18, zIndex: 8 },
  nocoinList: { marginTop: 22, paddingTop: 14, borderTopWidth: 1, gap: 4 },
  unknownPanel: {
    marginTop: 24,
    marginHorizontal: 20,
    paddingVertical: 18,
    paddingLeft: 16,
    paddingRight: 18,
    borderRadius: 14,
  },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
})
