import React from 'react'
import { StyleSheet, View } from 'react-native'
import type { RiskLabel } from '@/src/engine/types'
import { ThemeColors, useTheme } from '@/src/theme'
import { AppText, TextTone } from '@/src/ui/AppText'
import { Icon, IconName } from '@/src/ui/Icon'

export type BadgeTone = 'green' | 'yellow' | 'red' | 'neutral' | 'accent' | 'solidAccent'

export interface BadgeProps {
  label: string
  tone?: BadgeTone
  icon?: IconName
  testID?: string
}

function badgeColors(colors: ThemeColors, tone: BadgeTone): { background: string; border: string; text: TextTone } {
  switch (tone) {
    case 'green':
      return { background: colors.successSoft, border: colors.successBorder, text: 'success' }
    case 'yellow':
      return { background: colors.warningSoft, border: colors.warningBorder, text: 'warning' }
    case 'red':
      return { background: colors.dangerSoft, border: colors.dangerBorder, text: 'danger' }
    case 'accent':
      return { background: colors.accentSoft, border: colors.accentSoft, text: 'accent' }
    case 'solidAccent':
      return { background: colors.accent, border: colors.accent, text: 'inverse' }
    case 'neutral':
      return { background: colors.surfaceInset, border: colors.border, text: 'secondary' }
  }
}

export function Badge({ icon, label, testID, tone = 'neutral' }: BadgeProps) {
  const { colors } = useTheme()
  const look = badgeColors(colors, tone)
  return (
    <View style={[styles.badge, { backgroundColor: look.background, borderColor: look.border }]} testID={testID}>
      {icon ? <Icon name={icon} size={11} tone={look.text} /> : null}
      <AppText style={styles.text} tone={look.text} variant="caption">
        {label}
      </AppText>
    </View>
  )
}

export const RISK_LABEL_TEXT: Record<RiskLabel, string> = {
  green: 'Low risk',
  red: 'High risk',
  yellow: 'Medium risk',
}

/** Green / yellow / red risk label; the words carry the meaning, not just the color. */
export function RiskBadge({ risk, testID }: { risk: RiskLabel; testID?: string }) {
  return <Badge label={RISK_LABEL_TEXT[risk]} testID={testID} tone={risk} />
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  text: {
    fontSize: 11,
    fontWeight: '600',
  },
})
