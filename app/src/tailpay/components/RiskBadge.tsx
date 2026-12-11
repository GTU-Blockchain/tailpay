import React from 'react'
import { StyleSheet, View } from 'react-native'
import type { RiskLabel } from '@/src/engine/types'
import { RISK_TEXT } from '../lib/risk'
import { riskBadgeColors } from '../theme/tokens'
import { Txt } from './Txt'

/** Green / yellow / red risk label. Says the level in words too, so color is never the only cue. */
export function RiskBadge({ level }: { level: RiskLabel }) {
  const c = riskBadgeColors[level]
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]} testID={`risk-${level}`}>
      <Txt size={13} weight={700} lh={1.25} color={c.fg}>
        {RISK_TEXT[level]}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    // Keeps the badge visible on a coin card of the same color.
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
})
