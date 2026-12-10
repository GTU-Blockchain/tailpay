import React from 'react'
import { StyleProp, Text, TextProps, TextStyle } from 'react-native'
import { MONO_FONT, SERIF_FONT, ThemeColors, useTheme } from '@/src/theme'

export type TextVariant = 'display' | 'title' | 'heading' | 'body' | 'bodyStrong' | 'caption' | 'overline' | 'mono'
export type TextTone =
  'primary' | 'secondary' | 'muted' | 'accent' | 'success' | 'warning' | 'danger' | 'inverse' | 'hero' | 'heroMuted'

const VARIANT_STYLES: Record<TextVariant, TextStyle> = {
  body: { fontSize: 14, lineHeight: 20 },
  bodyStrong: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  caption: { fontSize: 12, lineHeight: 17 },
  display: { fontFamily: SERIF_FONT, fontSize: 34, fontWeight: '700', lineHeight: 40 },
  heading: { fontFamily: SERIF_FONT, fontSize: 17, fontWeight: '700', lineHeight: 22 },
  mono: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 17 },
  overline: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8, lineHeight: 15, textTransform: 'uppercase' },
  title: { fontFamily: SERIF_FONT, fontSize: 24, fontWeight: '700', lineHeight: 30 },
}

export function toneColor(colors: ThemeColors, tone: TextTone): string {
  switch (tone) {
    case 'primary':
      return colors.textPrimary
    case 'secondary':
      return colors.textSecondary
    case 'muted':
      return colors.textMuted
    case 'accent':
      return colors.accentOnSoft
    case 'success':
      return colors.success
    case 'warning':
      return colors.warning
    case 'danger':
      return colors.danger
    case 'inverse':
      return colors.textInverse
    case 'hero':
      return colors.heroText
    case 'heroMuted':
      return colors.heroTextMuted
  }
}

export interface AppTextProps extends TextProps {
  variant?: TextVariant
  tone?: TextTone
  /** Right-aligned digits that do not shift as amounts change. */
  numeric?: boolean
  style?: StyleProp<TextStyle>
}

/** Themed text. Headings and amounts use the serif face; everything else the system sans. */
export function AppText({ numeric, style, tone = 'primary', variant = 'body', ...rest }: AppTextProps) {
  const { colors } = useTheme()
  return (
    <Text
      {...rest}
      style={[
        VARIANT_STYLES[variant],
        { color: toneColor(colors, tone) },
        numeric ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  )
}
