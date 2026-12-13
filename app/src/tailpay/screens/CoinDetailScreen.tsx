import React from 'react'
import { StyleSheet, View } from 'react-native'
import { SKR_MINT } from '@/src/engine/constants'
import { BackButton, SettingsButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { Footer, Hero, HeroAmount, Line, Lines, Screen, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { Txt } from '../components/Txt'
import { formatBalance, formatUsd, splitUsdParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { coinOf, useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

export function CoinDetailScreen({ navigation, route }: ScreenProps<'CoinDetail'>) {
  const t = useTheme()
  const { state } = useAppState()
  const def = coinOf(state, route.params.coinId)
  const usd = state.usds[def.id] ?? def.usd
  const bal = state.balances[def.id] ?? def.balance
  const parts = splitUsdParts(usd)
  const balStr = formatBalance(def, bal)

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
        <SettingsButton onPress={() => navigation.navigate('Settings')} />
      </TopBar>
      <Hero label={def.name} tone="strong" sub={def.priceStr}>
        <HeroAmount prefix="$" whole={parts.whole} cents={parts.cents} />
      </Hero>
      <View style={styles.cardWrap}>
        <CoinCard
          coinId={def.id}
          height={184}
          name={def.name}
          fiat={formatUsd(usd)}
          figure={balStr}
          subline={def.spendable ? 'Available to spend' : (def.note ?? 'Not used for payments')}
        />
      </View>
      <Lines style={{ marginTop: 16 }}>
        <Line label="Balance" value={balStr + ' ' + def.name} />
        <Line label="Price" value={def.priceStr} />
        <Line label="24h change" value={def.change24h} />
      </Lines>
      <View style={[styles.note, { borderTopColor: t.hairline }]}>
        <Txt size={14} weight={600} lh={1.3}>
          {def.spendable ? 'Liquidity' : def.mint === SKR_MINT ? 'Why SKR is off' : `Why ${def.name} cannot be spent`}
        </Txt>
        <Txt size={14} muted lh={1.48} style={{ marginTop: 4 }}>
          {def.liquidityText}
        </Txt>
      </View>
      <Footer centered style={{ paddingTop: 16 }}>
        <CoinGeckoCredit />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  cardWrap: { marginTop: 20, marginHorizontal: 20, marginBottom: 8 },
  note: { marginTop: 18, marginHorizontal: 20, paddingTop: 16, borderTopWidth: 1 },
})
