import React from 'react'
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { BackChevron, CloseIcon } from './Icons'
import { Txt } from './Txt'

interface BtnProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string
  style?: StyleProp<ViewStyle>
}

export function PrimaryButton({ label, style, disabled, ...rest }: BtnProps) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      {...rest}
      style={({ pressed }) => [
        styles.primary,
        { backgroundColor: t.btnBg, opacity: disabled ? 0.45 : 1 },
        pressed && !disabled ? styles.pressed : null,
        style,
      ]}
    >
      <Txt size={16} weight={600} ls={-0.01} color={t.btnFg} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  )
}

export function SecondaryButton({ label, style, disabled, ...rest }: BtnProps) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      {...rest}
      style={({ pressed }) => [
        styles.secondary,
        { backgroundColor: t.btnSecBg, opacity: disabled ? 0.45 : 1 },
        pressed && !disabled ? styles.pressed : null,
        style,
      ]}
    >
      <Txt size={15} weight={600} ls={-0.01} color={t.btnSecFg} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  )
}

export function QuietButton({ label, style, ...rest }: BtnProps) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      style={({ pressed }) => [styles.quiet, pressed ? { opacity: 0.6, backgroundColor: t.hairline } : null, style]}
    >
      <Txt size={15} weight={600} ls={-0.01}>
        {label}
      </Txt>
    </Pressable>
  )
}

export function TextLink({ label, style, ...rest }: BtnProps) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={10}
      {...rest}
      style={({ pressed }) => [{ opacity: pressed ? 0.72 : 1, paddingVertical: 2 }, style]}
    >
      <Txt
        size={14}
        weight={600}
        ls={-0.01}
        style={{
          textDecorationLine: 'underline',
          textDecorationColor: t.hairlineStrong,
        }}
      >
        {label}
      </Txt>
    </Pressable>
  )
}

export function BackButton({
  onPress,
  icon = 'back',
  label = 'Back',
}: {
  onPress: () => void
  icon?: 'back' | 'close'
  label?: string
}) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.back, pressed ? { backgroundColor: t.hairline } : null]}
    >
      {icon === 'close' ? <CloseIcon color={t.ink} /> : <BackChevron color={t.ink} />}
    </Pressable>
  )
}

export function TopBarAction({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed: p }) => [styles.topAction, p ? { backgroundColor: t.hairline } : null]}
    >
      {({ pressed: p }) => (
        <Txt size={14} weight={500} color={p ? t.ink : t.muted}>
          {label}
        </Txt>
      )}
    </Pressable>
  )
}

export function ButtonRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

const styles = StyleSheet.create({
  primary: {
    width: '100%',
    height: 52,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: {
    width: '100%',
    height: 48,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quiet: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.985 }] },
  back: {
    width: 44,
    height: 44,
    marginLeft: -10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topAction: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 6,
    marginRight: -6,
    marginLeft: 'auto',
    borderRadius: 10,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', gap: 10, width: '100%' },
})
