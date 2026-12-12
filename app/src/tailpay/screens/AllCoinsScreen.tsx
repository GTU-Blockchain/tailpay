import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton } from '../components/Buttons'
import { CoinRow, SolDividerRow } from '../components/Controls'
import { PageTitle, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { formatBalance, formatUsd, formatUsdc } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { coinOf, useAppState } from '../state/AppState'
import { usePayment } from '../state/usePayment'
import { useTheme } from '../theme/ThemeProvider'

export function AllCoinsScreen({ navigation }: ScreenProps<'AllCoins'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { state, dispatch } = useAppState()
  const { request, quotes, selected } = usePayment()

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 6 }}>
      <TopBar>
        <BackButton label="Close all coins" onPress={() => navigation.goBack()} />
      </TopBar>
      <View style={{ paddingBottom: 14 }}>
        <PageTitle title="All coins" sub={`Cost to pay ${formatUsdc(request.amount)} to ${request.label}`} />
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {quotes.map((q) => {
          const isSel = q.coinId === selected?.coinId
          return (
            <CoinRow
              key={q.coinId}
              coinId={q.coinId}
              title={q.name}
              qty={q.payAmountStr}
              note={q.listRisk}
              noteStrong={q.riskHigh}
              riskLevel={q.riskLevel}
              // The first reason is the cost, which the row already shows on the right.
              detail={q.reasons
                ?.slice(1)
                // Most coins are listed, so saying it on every row is noise; "Unlisted" is kept.
                .filter((reason) => reason !== 'Listed on CoinGecko')
                .join(' · ')}
              right={q.payUsdStr}
              rightSub={
                isSel ? 'Selected' : 'Have ' + formatBalance(coinOf(state, q.coinId), state.balances[q.coinId] ?? 0)
              }
              rightSubStrong={isSel}
              style={{ minHeight: 60, paddingVertical: 8 }}
              onPress={() => {
                dispatch({ type: 'selectCoin', coinId: q.coinId })
                navigation.goBack()
              }}
            />
          )
        })}
        <SolDividerRow>
          <CoinRow
            coinId="sol"
            title="SOL"
            qty={formatBalance(coinOf(state, 'sol'), state.balances.sol ?? 0)}
            note={coinOf(state, 'sol').note}
            right={formatUsd(state.usds.sol ?? 0)}
            muted
            style={{ alignItems: 'flex-start', paddingTop: 8 }}
          />
        </SolDividerRow>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 + insets.bottom }}>
        <CoinGeckoCredit />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 20, paddingBottom: 12, gap: 4 },
})
