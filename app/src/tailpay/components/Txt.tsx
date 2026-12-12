import React from 'react'
import { Platform, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native'
import { fontFamilyFor, isNumberText } from '../theme/fonts'
import { useTheme } from '../theme/ThemeProvider'

export interface TxtProps extends TextProps {
  size?: number
  weight?: number
  color?: string
  /** Letter spacing in em, like the prototype's CSS. */
  ls?: number
  /** Line height as a multiple of font size. */
  lh?: number
  tabular?: boolean
  align?: TextStyle['textAlign']
  muted?: boolean
  style?: StyleProp<TextStyle>
}

export function txtStyle(size: number, weight: number, ls = 0, lh?: number, numeric = false): TextStyle {
  return {
    fontFamily: fontFamilyFor(weight, numeric),
    fontSize: size,
    letterSpacing: ls * size,
    lineHeight: lh ? Math.round(size * lh) : undefined,
    ...(Platform.OS === 'android' ? { includeFontPadding: false } : null),
  }
}

export function Txt({ size = 16, weight = 400, color, ls = 0, lh, tabular, align, muted, style, ...rest }: TxtProps) {
  const t = useTheme()
  // A text that is only a number keeps the number font.
  const c = rest.children
  const numeric = typeof c === 'number' || (typeof c === 'string' && isNumberText(c))
  return (
    <Text
      {...rest}
      style={[
        txtStyle(size, weight, ls, lh, numeric),
        { color: color ?? (muted ? t.muted : t.ink), textAlign: align },
        tabular ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  )
}
