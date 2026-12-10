import React, { PropsWithChildren } from 'react'
import { StyleSheet, View } from 'react-native'
import { ThemeColors, useTheme } from '@/src/theme'
import { AppText, TextTone } from '@/src/ui/AppText'
import { Icon, IconName } from '@/src/ui/Icon'

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger'

export interface NoticeProps {
  tone?: NoticeTone
  title?: string
  message?: string
  icon?: IconName
  testID?: string
}

const DEFAULT_ICONS: Record<NoticeTone, IconName> = {
  danger: 'alert-octagon',
  info: 'info',
  success: 'check-circle',
  warning: 'alert-triangle',
}

function noticeColors(colors: ThemeColors, tone: NoticeTone): { background: string; border: string; text: TextTone } {
  switch (tone) {
    case 'info':
      return { background: colors.surfaceInset, border: colors.border, text: 'secondary' }
    case 'success':
      return { background: colors.successSoft, border: colors.successBorder, text: 'success' }
    case 'warning':
      return { background: colors.warningSoft, border: colors.warningBorder, text: 'warning' }
    case 'danger':
      return { background: colors.dangerSoft, border: colors.dangerBorder, text: 'danger' }
  }
}

/** Inline status box for errors, warnings and confirmations; children hold actions such as Retry. */
export function Notice({ children, icon, message, testID, title, tone = 'info' }: PropsWithChildren<NoticeProps>) {
  const { colors } = useTheme()
  const look = noticeColors(colors, tone)
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      style={[styles.box, { backgroundColor: look.background, borderColor: look.border }]}
      testID={testID}
    >
      <View style={styles.row}>
        <View style={styles.icon}>
          <Icon name={icon ?? DEFAULT_ICONS[tone]} size={16} tone={look.text} />
        </View>
        <View style={styles.texts}>
          {title ? (
            <AppText tone={look.text} variant="bodyStrong">
              {title}
            </AppText>
          ) : null}
          {message ? (
            <AppText tone={look.text} variant="caption">
              {message}
            </AppText>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  box: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  icon: {
    paddingTop: 2,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  texts: {
    flex: 1,
    gap: 2,
  },
})
