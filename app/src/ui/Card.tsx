import React, { PropsWithChildren } from 'react'
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import { useTheme } from '@/src/theme'

export interface CardProps {
  /** `hero` is the dark balance card; `inset` sits inside another card. */
  variant?: 'default' | 'hero' | 'inset'
  /** Drops the inner padding, e.g. for row lists with their own dividers. */
  flush?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
}

export function Card({ children, flush, style, testID, variant = 'default' }: PropsWithChildren<CardProps>) {
  const { colors } = useTheme()
  const look =
    variant === 'hero'
      ? { backgroundColor: colors.hero, borderColor: colors.hero }
      : variant === 'inset'
        ? { backgroundColor: colors.surfaceInset, borderColor: colors.border }
        : { backgroundColor: colors.surface, borderColor: colors.border }

  return (
    <View
      style={[styles.base, variant === 'inset' ? styles.inset : null, flush ? styles.flush : null, look, style]}
      testID={testID}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  base: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 10,
    padding: 16,
  },
  flush: {
    gap: 0,
    overflow: 'hidden',
    padding: 0,
  },
  inset: {
    borderRadius: 16,
    padding: 12,
  },
})
