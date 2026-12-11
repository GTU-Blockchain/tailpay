import React from 'react'
import { Image, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import type { RiskLabel } from '@/src/engine/types'
import type { CoinId } from '../data/coins'
import { figureLengthClass } from '../lib/format'
import { coinOf, useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'
import { paletteFor } from '../theme/tokens'
import { RiskBadge } from './RiskBadge'
import { Txt } from './Txt'

export interface ArtGeometry {
  size: number
  right?: number
  bottom: number
  left?: number
}

export interface CoinCardProps {
  coinId: CoinId
  width?: DimensionValue
  height: number
  name?: string
  fiat?: string
  figure?: string
  unit?: string
  /** Base figure size before long/xlong shrinking. */
  figureSize?: number
  subline?: string
  sublineStrong?: boolean
  /** Risk badge shown in place of the subline. */
  riskLevel?: RiskLabel
  art?: ArtGeometry
  padding?: { top: number; h: number; bottom: number }
  /** Outer style; may be a Reanimated animated style. */
  style?: StyleProp<ViewStyle> | any
  /** Style for the text layer; may be animated (used to fade text on fan side cards). */
  contentStyle?: StyleProp<ViewStyle> | any
  /** Flatter shadow while the card is sliding into the slot. */
  flatShadow?: boolean
  children?: React.ReactNode
}

const DEFAULT_ART: ArtGeometry = { size: 136, right: -26, bottom: -30 }
const SOL_ART: ArtGeometry = { size: 112, right: -12, bottom: -16 }

export function CoinCard({
  coinId,
  width = '100%',
  height,
  name,
  fiat,
  figure,
  unit,
  figureSize = 32,
  subline,
  sublineStrong,
  riskLevel,
  art,
  padding = { top: 16, h: 18, bottom: 18 },
  style,
  contentStyle,
  flatShadow,
  children,
}: CoinCardProps) {
  const t = useTheme()
  const { state } = useAppState()
  const pal = paletteFor(coinOf(state, coinId))
  const cls = figureLengthClass((figure ?? '').length)
  const figSize = cls === 'xlong' ? 19 : cls === 'long' ? 24 : figureSize
  const unitSize = cls === 'xlong' ? 14 : 16

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: 16,
          backgroundColor: pal.bg,
          shadowColor: '#000',
          shadowOpacity: flatShadow ? t.cardShadowOpacity * 0.7 : t.cardShadowOpacity,
          shadowRadius: flatShadow ? 5 : 11,
          shadowOffset: { width: 0, height: flatShadow ? 4 : 10 },
          elevation: flatShadow ? 3 : 8,
        },
        style,
      ]}
    >
      <View style={[StyleSheet.absoluteFill, styles.clip, { backgroundColor: pal.bg }]}>
        <CardArtwork coinId={coinId} art={art} />
        {/* Inset top bevel highlight */}
        <View style={[styles.bevel, { backgroundColor: pal.bevel }]} />
      </View>
      <Animated.View
        style={[
          styles.content,
          { paddingTop: padding.top, paddingHorizontal: padding.h, paddingBottom: padding.bottom },
          contentStyle,
        ]}
      >
        <View style={styles.top}>
          {name ? (
            <Txt size={19} weight={700} ls={-0.015} lh={1.1} color={pal.fg}>
              {name}
            </Txt>
          ) : (
            <View />
          )}
          {fiat ? (
            <Txt size={16} weight={600} lh={1.2} color={pal.fg} tabular>
              {fiat}
            </Txt>
          ) : null}
        </View>
        {figure != null ? (
          <View style={styles.bottom}>
            <Txt size={figSize} weight={700} ls={-0.03} lh={1.08} color={pal.fg} numberOfLines={1} tabular>
              {figure}
              {unit ? (
                <Txt size={unitSize} weight={700} ls={-0.01} color={pal.fg}>
                  {' ' + unit}
                </Txt>
              ) : null}
            </Txt>
            {riskLevel ? (
              <View style={{ marginTop: 7 }}>
                <RiskBadge level={riskLevel} />
              </View>
            ) : subline ? (
              <Txt
                size={14}
                weight={sublineStrong ? 600 : 500}
                lh={1.25}
                color={sublineStrong ? pal.fg : pal.sub}
                style={{ marginTop: 6 }}
                numberOfLines={1}
              >
                {subline}
              </Txt>
            ) : null}
          </View>
        ) : null}
        {children}
      </Animated.View>
    </Animated.View>
  )
}

export function CardArtwork({ coinId, art }: { coinId: CoinId; art?: ArtGeometry }) {
  const { state } = useAppState()
  const def = coinOf(state, coinId)
  const pal = paletteFor(def)
  const logo = def.logo

  if (def.noLogo || !logo) {
    return (
      <Txt
        size={68}
        weight={800}
        ls={-0.045}
        lh={0.9}
        color={pal.fg}
        numberOfLines={1}
        style={styles.artWord}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {def.name}
      </Txt>
    )
  }

  const isSol = coinId === 'sol'
  const g = isSol ? SOL_ART : (art ?? DEFAULT_ART)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: g.size,
        height: g.size,
        right: g.left != null ? undefined : g.right,
        left: g.left,
        bottom: g.bottom,
        borderRadius: isSol ? 0 : g.size / 2,
        overflow: 'hidden',
        opacity: def.artOpacity,
      }}
    >
      <Image
        source={logo}
        style={{
          width: '100%',
          height: '100%',
          resizeMode: isSol ? 'contain' : 'cover',
          transform: def.imgScale !== 1 ? [{ scale: def.imgScale }] : undefined,
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  clip: { borderRadius: 16, overflow: 'hidden' },
  bevel: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
  content: { flex: 1, justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  bottom: { maxWidth: '74%' },
  artWord: { position: 'absolute', right: -8, bottom: -10, opacity: 0.2 },
})
