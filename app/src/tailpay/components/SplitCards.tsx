import React from 'react'
import { StyleSheet, View } from 'react-native'
import type { SplitQuoteLeg } from '../services/payments'
import { coinOf, useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'
import { paletteFor } from '../theme/tokens'
import { CoinCard } from './CoinCard'
import { Txt } from './Txt'

/** How much of the payment each coin covers, in the coins' own card colors. */
export function SplitBar({ legs }: { legs: SplitQuoteLeg[] }) {
  const { state } = useAppState()
  const t = useTheme()
  return (
    <View
      accessible
      accessibilityLabel={legs.map((l) => `${l.percent} percent ${l.name}`).join(', ')}
      style={{ gap: 8 }}
    >
      <View style={styles.bar}>
        {legs.map((l) => (
          <View
            key={l.coinId}
            style={{
              backgroundColor: paletteFor(coinOf(state, l.coinId)).bg,
              borderColor: t.hairlineStrong,
              borderRadius: 4,
              borderWidth: StyleSheet.hairlineWidth,
              flex: l.percent,
            }}
          />
        ))}
      </View>
      <View style={styles.labels}>
        {legs.map((l) => (
          <Txt key={l.coinId} size={15} weight={700} tabular>
            {`${l.percent}% ${l.name}`}
          </Txt>
        ))}
      </View>
    </View>
  )
}

/** The coins of a split payment, one under the other. */
export function SplitCards({ legs, height = 124 }: { legs: SplitQuoteLeg[]; height?: number }) {
  return (
    <View style={{ gap: 12 }}>
      {legs.map((l) => (
        <CoinCard
          key={l.coinId}
          coinId={l.coinId}
          height={height}
          name={l.name}
          fiat={l.payUsdStr}
          figure={l.payAmountStr}
          unit={l.name}
          figureSize={24}
          // USDC is spent as is: there is no swap to rate.
          riskLevel={l.coinId === 'usdc' ? undefined : l.riskLevel}
          subline={l.coinId === 'usdc' ? 'No swap' : ' '}
          art={height < 110 ? { size: 72, right: -12, bottom: -18 } : { size: 96, right: -18, bottom: -22 }}
          padding={{ top: 12, h: 16, bottom: 12 }}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', height: 12, gap: 3 },
  labels: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
})
