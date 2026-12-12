import React from 'react'
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { BackChevron, CloseIcon, SettingsIcon } from './Icons'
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

/** The gear at the top right of Home: opens Settings. */
export function SettingsButton({ onPress }: { onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      onPress={onPress}
      style={({ pressed: p }) => [styles.topAction, p ? { backgroundColor: t.hairline } : null]}
    >
      {({ pressed: p }) => <SettingsIcon color={p ? t.ink : t.muted} />}
    </Pressable>
  )
}

/** Brand colors for the icon squares on the home action cards. */
export const ACTION_COLORS = { pay: '#F06A1A', request: '#1F7A55' }

/** A card with a colored icon square, a title and a short line under it. */
export function ActionCard({
  title,
  subtitle,
  icon,
  color,
  accent = color,
  onPress,
}: {
  title: string
  subtitle: string
  icon: React.ReactNode
  /** Background of the icon square. */
  color: string
  /** The card's own color: its border turns this color on hover or press. Defaults to `color`. */
  accent?: string
  onPress: () => void
}) {
  const t = useTheme()
  const [hovered, setHovered] = React.useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title + ', ' + subtitle}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: t.surfacePanel, borderColor: hovered || pressed ? accent : t.hairline },
        pressed ? { opacity: 0.85 } : null,
      ]}
    >
      <View style={[styles.cardIcon, { backgroundColor: color }]}>{icon}</View>
      <View>
        <Txt size={15} weight={700} ls={-0.01} lh={1.3}>
          {title}
        </Txt>
        <Txt size={12} muted lh={1.3} numberOfLines={1} style={{ marginTop: 1 }}>
          {subtitle}
        </Txt>
      </View>
    </Pressable>
  )
}

export function ButtonRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

const styles = StyleSheet.create({
  card: { flex: 1, padding: 12, borderRadius: 16, borderWidth: 1, gap: 10 },
  cardIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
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
    marginRight: -10,
    marginLeft: 'auto',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', gap: 10, width: '100%' },
})
