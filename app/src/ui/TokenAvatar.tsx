import React from 'react'
import { StyleSheet, View } from 'react-native'
import { NATIVE_SOL_MINT, USDC_MINT, WSOL_MINT } from '@/src/engine/constants'
import { AppText } from '@/src/ui/AppText'

/** Background colors for tokens without a fixed mark; all keep white text readable. */
const AVATAR_COLORS = ['#B44A14', '#2D6A4F', '#7C3AED', '#1D4ED8', '#BE185D', '#0F766E', '#A16207', '#4E342E']

const FIXED_MARKS: Record<string, { background: string; mark: string }> = {
  [NATIVE_SOL_MINT]: { background: '#141414', mark: '◎' },
  [USDC_MINT]: { background: '#2775CA', mark: '$' },
  [WSOL_MINT]: { background: '#141414', mark: '◎' },
}

/** Stable color pick from the mint address, so a token keeps its color across screens. */
export function avatarColorForMint(mint: string): string {
  let hash = 0
  for (let i = 0; i < mint.length; i++) {
    hash = (hash * 31 + mint.charCodeAt(i)) >>> 0
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

export interface TokenAvatarProps {
  mint: string
  symbol: string
  size?: number
}

/** Round token mark: the symbol's first letter on a color derived from the mint (no remote images). */
export function TokenAvatar({ mint, size = 34, symbol }: TokenAvatarProps) {
  const fixed = FIXED_MARKS[mint]
  const background = fixed?.background ?? avatarColorForMint(mint)
  const mark = fixed?.mark ?? (symbol.trim().charAt(0).toUpperCase() || '?')
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { backgroundColor: background, borderRadius: size / 2, height: size, width: size }]}
    >
      <AppText style={{ fontSize: Math.round(size * 0.4), fontWeight: '700' }} tone="inverse">
        {mark}
      </AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
