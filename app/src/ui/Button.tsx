import React from 'react'
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import { ThemeColors, useTheme } from '@/src/theme'
import { AppText, TextTone } from '@/src/ui/AppText'
import { Icon, IconName } from '@/src/ui/Icon'

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost'

export interface ButtonProps {
  label: string
  onPress?: () => void
  variant?: ButtonVariant
  size?: 'md' | 'lg'
  icon?: IconName
  /** Shows a spinner and blocks presses. */
  loading?: boolean
  disabled?: boolean
  testID?: string
  accessibilityHint?: string
  style?: StyleProp<ViewStyle>
}

function variantColors(
  colors: ThemeColors,
  variant: ButtonVariant,
  pressed: boolean,
): { background: string; border: string; text: TextTone; spinner: string } {
  switch (variant) {
    case 'primary':
      return {
        background: pressed ? colors.accentPressed : colors.accent,
        border: 'transparent',
        spinner: colors.textInverse,
        text: 'inverse',
      }
    case 'success':
      return { background: colors.success, border: 'transparent', spinner: colors.textInverse, text: 'inverse' }
    case 'danger':
      return { background: colors.dangerSoft, border: colors.dangerBorder, spinner: colors.danger, text: 'danger' }
    case 'secondary':
      return {
        background: pressed ? colors.surfaceSelected : colors.surfaceInset,
        border: colors.border,
        spinner: colors.textPrimary,
        text: 'primary',
      }
    case 'ghost':
      return { background: 'transparent', border: 'transparent', spinner: colors.accent, text: 'accent' }
  }
}

export function Button({
  accessibilityHint,
  disabled,
  icon,
  label,
  loading,
  onPress,
  size = 'md',
  style,
  testID,
  variant = 'primary',
}: ButtonProps) {
  const { colors } = useTheme()
  const inactive = Boolean(disabled || loading)

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: Boolean(loading), disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => {
        const palette = variantColors(colors, variant, pressed)
        return [
          styles.base,
          size === 'lg' ? styles.large : styles.medium,
          { backgroundColor: palette.background, borderColor: palette.border },
          inactive ? styles.inactive : null,
          style,
        ]
      }}
      testID={testID}
    >
      {() => {
        const palette = variantColors(colors, variant, false)
        return (
          <View style={styles.content}>
            {loading ? (
              <ActivityIndicator
                color={palette.spinner}
                size="small"
                testID={testID ? `${testID}-spinner` : undefined}
              />
            ) : icon ? (
              <Icon name={icon} size={16} tone={palette.text} />
            ) : null}
            <AppText tone={palette.text} variant="bodyStrong">
              {label}
            </AppText>
          </View>
        )
      }}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  content: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  inactive: {
    opacity: 0.5,
  },
  large: {
    borderRadius: 16,
    minHeight: 52,
  },
  medium: {
    minHeight: 44,
  },
})
