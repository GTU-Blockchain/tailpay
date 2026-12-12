import React, { type ReactNode } from 'react'
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useTheme } from '../theme/ThemeProvider'
import { CoinIcon } from './CoinIcon'
import { DirectionArrow } from './Icons'
import { Txt } from './Txt'
import type { RiskLabel } from '@/src/engine/types'
import type { CoinId } from '../data/coins'

/** Underlined text tab used for coin tabs, currency tabs and the appearance picker. */
export function Tab({
  label,
  active,
  pending,
  onPress,
  role = 'tab',
}: {
  label: string
  active?: boolean
  pending?: boolean
  onPress?: () => void
  role?: 'tab' | 'radio'
}) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === 'tab' ? { selected: !!active } : { checked: !!active }}
      onPress={pending ? undefined : onPress}
      style={[styles.tab, pending ? { opacity: 0.45 } : null]}
    >
      <Txt size={14} weight={active ? 700 : 600} color={active ? t.ink : t.muted}>
        {label}
      </Txt>
      {active ? <View style={[styles.tabUnderline, { backgroundColor: t.ink }]} /> : null}
    </Pressable>
  )
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const t = useTheme()
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: withTiming(value ? 20 : 0, { duration: 160 }) }],
  }))
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={styles.switchBtn}
    >
      <View style={[styles.track, { backgroundColor: value ? t.btnBg : t.btnSecBg }]}>
        <Animated.View style={[styles.thumb, { backgroundColor: value ? t.btnFg : t.surfacePanel }, thumb]} />
      </View>
    </Pressable>
  )
}

/**
 * A coin list row: icon + name/qty + note on the left, value column on the right.
 * Shared by the Home ledger, All coins, No-coin and Activity lists.
 */
export function CoinRow({
  coinId,
  title,
  subtitle,
  qty,
  note,
  noteStrong,
  riskLevel,
  detail,
  right,
  rightSub,
  rightSubStrong,
  muted,
  dimIcon,
  direction,
  onPress,
  style,
  accessibilityLabel,
}: {
  /** Activity rows: a small arrow on the icon for money sent, received, or a payment that failed. */
  direction?: 'out' | 'in' | 'failed'
  coinId: CoinId
  title: string
  /** Small text right under the title (the coin's full name). */
  subtitle?: string
  qty?: string
  note?: string
  noteStrong?: boolean
  /** Colors the note and puts a dot of the same color before it. */
  riskLevel?: RiskLabel
  /** Smaller text under the note (why a coin has its risk label). */
  detail?: string
  right?: string
  rightSub?: string
  rightSubStrong?: boolean
  /** SOL style: muted name and value. */
  muted?: boolean
  dimIcon?: boolean
  onPress?: () => void
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}) {
  const t = useTheme()
  const content = (
    <>
      <View style={[styles.left, note && muted ? { alignItems: 'flex-start' } : null]}>
        <View>
          <CoinIcon coinId={coinId} dim={dimIcon} />
          {direction ? (
            // Sent: up-right, in the text color. Received: down-left, green. Failed: up-right, red.
            <View
              style={[styles.direction, { backgroundColor: t.bg, borderColor: t.hairlineStrong }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <DirectionArrow
                size={12}
                received={direction === 'in'}
                color={direction === 'in' ? t.risk.green : direction === 'failed' ? t.risk.red : t.ink}
              />
            </View>
          ) : null}
        </View>
        <View style={styles.meta}>
          <View style={styles.titleRow}>
            <Txt size={16} weight={muted ? 500 : 600} ls={-0.01} lh={1.3} color={muted ? t.muted : t.ink}>
              {title}
            </Txt>
            {qty ? (
              <Txt size={14} muted lh={1.3} tabular numberOfLines={1} style={{ flexShrink: 1 }}>
                {qty}
              </Txt>
            ) : null}
          </View>
          {subtitle ? (
            <Txt size={13} muted lh={1.3} numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
          {note ? (
            <View style={styles.noteRow}>
              {riskLevel ? <View style={[styles.riskDot, { backgroundColor: t.risk[riskLevel] }]} /> : null}
              <Txt
                size={14}
                weight={riskLevel ? 600 : noteStrong ? 500 : 400}
                color={riskLevel ? t.risk[riskLevel] : noteStrong ? t.ink : t.muted}
                lh={1.35}
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {note}
              </Txt>
            </View>
          ) : null}
          {detail ? (
            <Txt size={13} muted lh={1.35} numberOfLines={3} style={{ marginTop: 2 }}>
              {detail}
            </Txt>
          ) : null}
        </View>
      </View>
      {right != null ? (
        <View style={styles.right}>
          <Txt size={16} weight={muted ? 500 : 600} lh={1.3} color={muted ? t.muted : t.ink} tabular>
            {right}
          </Txt>
          {rightSub ? (
            <Txt
              size={14}
              weight={rightSubStrong ? 600 : 400}
              color={rightSubStrong ? t.ink : t.muted}
              lh={1.3}
              style={{ marginTop: 2 }}
            >
              {rightSub}
            </Txt>
          ) : null}
        </View>
      ) : null}
    </>
  )

  if (!onPress) {
    return (
      <View style={[styles.row, style]} accessible accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    )
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.row, style, pressed ? { opacity: 0.55 } : null]}
    >
      {content}
    </Pressable>
  )
}

export function SolDividerRow({ children }: { children: ReactNode }) {
  const t = useTheme()
  return <View style={{ marginTop: 10, paddingTop: 6, borderTopWidth: 1, borderTopColor: t.hairline }}>{children}</View>
}

const styles = StyleSheet.create({
  tab: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabUnderline: {
    position: 'absolute',
    left: 5,
    right: 5,
    bottom: 8,
    height: 2,
    borderRadius: 1,
  },
  switchBtn: { minWidth: 52, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  track: { width: 48, height: 28, borderRadius: 14 },
  thumb: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 22,
    height: 22,
    borderRadius: 11,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  row: {
    width: '100%',
    minHeight: 52,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 10,
  },
  direction: {
    position: 'absolute',
    top: -4,
    left: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 },
  meta: { flex: 1, minWidth: 0 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, minWidth: 0 },
  riskDot: { width: 8, height: 8, borderRadius: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minWidth: 0 },
  right: { alignItems: 'flex-end', flexShrink: 0 },
})
