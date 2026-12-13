import React, { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { heroAmountLabel, heroLengthClass, type LengthClass } from '../lib/format'
import { useTheme } from '../theme/ThemeProvider'
import { Txt } from './Txt'

export function Screen({
  children,
  style,
  bg,
  scroll,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  bg?: string
  /** Let the whole screen scroll on short devices; the footer still sits at the bottom. */
  scroll?: boolean
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const base = [{ flex: 1, backgroundColor: bg ?? t.bg }, style]
  if (scroll) {
    return (
      <View style={base}>
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 6 }}
        >
          {children}
        </ScrollView>
      </View>
    )
  }
  return <View style={[base, { paddingTop: insets.top + 6 }]}>{children}</View>
}

export function TopBar({
  children,
  compact,
}: {
  children?: ReactNode
  /** The short bar, for screens drawn over the camera. */
  compact?: boolean
}) {
  return <View style={[styles.topbar, compact ? styles.topbarCompact : null]}>{children}</View>
}

export function Footer({
  children,
  centered,
  style,
}: {
  children: ReactNode
  centered?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[styles.footer, { paddingBottom: 20 + insets.bottom }, centered ? { alignItems: 'center' } : null, style]}
    >
      {children}
    </View>
  )
}

export function Credit({ children }: { children: ReactNode }) {
  return (
    <Txt size={14} muted lh={1.3}>
      {children}
    </Txt>
  )
}

/* ---------- Hero ---------- */

export type HeroLabelTone = 'default' | 'strong' | 'warn'

export function Hero({
  label,
  tone = 'default',
  sub,
  subFull,
  caps,
  children,
}: {
  label: string
  tone?: HeroLabelTone
  /** Larger label in capital letters, for the main balance. */
  caps?: boolean
  sub?: string
  /** The full text behind `sub` (e.g. the whole recipient address), shown when `sub` is tapped. */
  subFull?: string
  children: ReactNode
}) {
  const t = useTheme()
  const [expanded, setExpanded] = useState(false)
  const color = tone === 'strong' ? t.ink : tone === 'warn' ? t.warn : t.muted
  return (
    <View style={styles.hero}>
      <View style={styles.heroHead}>
        <Txt
          size={caps ? 17 : 15}
          weight={tone === 'default' ? 500 : 600}
          ls={caps ? 0.06 : -0.01}
          color={color}
          numberOfLines={1}
          style={caps ? { flexShrink: 1, textTransform: 'uppercase' } : { flexShrink: 1 }}
        >
          {label}
        </Txt>
        {sub && subFull ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Hide full address' : 'Show full address, ' + sub}
            hitSlop={10}
            onPress={() => setExpanded((v) => !v)}
            testID="hero-sub"
          >
            <Txt size={14} weight={500} muted numberOfLines={1} style={{ textDecorationLine: 'underline' }}>
              {sub}
            </Txt>
          </Pressable>
        ) : sub ? (
          <Txt size={14} weight={500} muted numberOfLines={1}>
            {sub}
          </Txt>
        ) : null}
      </View>
      {expanded && subFull ? (
        <Txt size={13} muted lh={1.35} selectable style={{ marginTop: 4 }} testID="hero-sub-full">
          {subFull}
        </Txt>
      ) : null}
      {children}
    </View>
  )
}

const AMOUNT_SIZES: Record<
  LengthClass,
  {
    cur: number
    curTop: number
    sign: number
    whole: number
    wholeLs: number
    dot: number
    cents: number
    unit: number
    unitMl: number
    padTop: number
  }
> = {
  '': { cur: 34, curTop: 7, sign: 46, whole: 74, wholeLs: -0.036, dot: 48, cents: 50, unit: 16, unitMl: 8, padTop: 0 },
  long: {
    cur: 26,
    curTop: 5,
    sign: 36,
    whole: 56,
    wholeLs: -0.034,
    dot: 38,
    cents: 38,
    unit: 15,
    unitMl: 6,
    padTop: 8,
  },
  xlong: {
    cur: 22,
    curTop: 4,
    sign: 36,
    whole: 44,
    wholeLs: -0.03,
    dot: 30,
    cents: 30,
    unit: 14,
    unitMl: 5,
    padTop: 15,
  },
}

/** The monumental amount: "$ 133 . 41 USDC", auto-shrinking for long numbers. */
export function HeroAmount({
  whole,
  cents,
  unit,
  prefix,
  sign,
  trailing,
  trailingLabel,
}: {
  whole: string
  cents: string
  unit?: string
  prefix?: string
  sign?: string
  /** Shown on the right, on the same line as the amount (e.g. "= 4.90 USDC"). */
  trailing?: ReactNode
  /** Spoken after the amount by screen readers when `trailing` is shown inline. */
  trailingLabel?: string
}) {
  const t = useTheme()
  const s = AMOUNT_SIZES[heroLengthClass(whole, Boolean(unit))]
  const label = heroAmountLabel({ whole, cents, unit, prefix, sign, trailingLabel })
  return (
    <View accessible accessibilityLabel={label} style={[styles.amount, { paddingTop: s.padTop }]}>
      {prefix ? (
        <Txt
          size={s.cur}
          weight={450}
          ls={-0.02}
          color={t.cents}
          style={{ alignSelf: 'flex-start', marginTop: s.curTop, marginRight: 4 }}
        >
          {prefix}
        </Txt>
      ) : null}
      {sign ? (
        <Txt size={s.sign} weight={450} color={t.cents} style={{ marginRight: 2 }}>
          {sign}
        </Txt>
      ) : null}
      <Txt size={s.whole} weight={640} ls={s.wholeLs} tabular>
        {whole}
      </Txt>
      <Txt size={s.dot} weight={430} color={t.cents} style={{ marginHorizontal: 1 }}>
        .
      </Txt>
      <Txt size={s.cents} weight={430} ls={-0.025} color={t.cents} tabular>
        {cents}
      </Txt>
      {unit ? (
        <Txt size={s.unit} weight={500} ls={0.01} muted style={{ marginLeft: s.unitMl }}>
          {unit}
        </Txt>
      ) : null}
      {trailing ? <View style={styles.amountTrailing}>{trailing}</View> : null}
    </View>
  )
}

/* ---------- Copy blocks ---------- */

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Txt size={20} weight={700} ls={-0.02} lh={1.22}>
      {children}
    </Txt>
  )
}

export function BodyCopy({ children, style }: { children: ReactNode; style?: StyleProp<any> }) {
  return (
    <Txt size={15} muted lh={1.48} style={[{ marginTop: 8 }, style]}>
      {children}
    </Txt>
  )
}

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={styles.pageHead}>
      <Txt size={24} weight={700} ls={-0.025} lh={1.15}>
        {title}
      </Txt>
      {sub ? (
        <Txt size={14} muted style={{ marginTop: 4 }}>
          {sub}
        </Txt>
      ) : null}
    </View>
  )
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return <View style={[{ marginTop: 22, marginHorizontal: 20, height: 1, backgroundColor: t.hairline }, style]} />
}

/* ---------- Receipt lines ---------- */

export function Lines({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.lines, style]}>{children}</View>
}

export function Line({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <View style={styles.line}>
      <Txt size={15} muted>
        {label}
      </Txt>
      <View style={styles.lineVal}>
        {icon}
        <Txt size={15} weight={600} align="right" numberOfLines={2} style={{ flexShrink: 1 }}>
          {value}
        </Txt>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // Tall enough to move the content down and leave room for a logo on the left.
  topbar: {
    height: 68,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topbarCompact: { height: 44 },
  footer: {
    marginTop: 'auto',
    paddingHorizontal: 20,
    gap: 10,
  },
  hero: { paddingTop: 4, paddingHorizontal: 20 },
  heroHead: {
    height: 22,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  amountTrailing: { marginLeft: 'auto', paddingLeft: 10, flexShrink: 1, minWidth: 0 },
  amount: {
    flexDirection: 'row',
    alignItems: 'baseline',
    height: 70,
    overflow: 'visible',
  },
  pageHead: { paddingTop: 6, paddingHorizontal: 20 },
  lines: { marginTop: 12, paddingHorizontal: 20, gap: 13 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineVal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexShrink: 1 },
})
