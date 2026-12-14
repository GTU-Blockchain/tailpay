import React from 'react'
import { Linking, Pressable } from 'react-native'
import { COINGECKO_ATTRIBUTION_URL } from '@/src/components/CoinGeckoAttribution'
import { useTheme } from '../theme/ThemeProvider'
import { Txt } from './Txt'

/**
 * "Data provided by CoinGecko" (wording from CoinGecko's attribution guide), linking to the CoinGecko API page, small and centered at the bottom of the screen. Every screen that shows CoinGecko data shows it
 * (CLAUDE.md; https://brand.coingecko.com/resources/attribution-guide).
 */
export function CoinGeckoCredit({ prefix = 'Data provided by' }: { prefix?: string }) {
  const t = useTheme()
  const open = async () => {
    try {
      await Linking.openURL(COINGECKO_ATTRIBUTION_URL)
    } catch {
      // No browser available (tests, headless): nothing to do.
    }
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint="Opens the CoinGecko website"
      hitSlop={8}
      onPress={open}
      testID="tailpay-coingecko-credit"
      style={{ alignSelf: 'center' }}
    >
      <Txt size={12} muted lh={1.3} style={{ textAlign: 'center' }}>
        {prefix + ' '}
        <Txt size={12} weight={600} lh={1.3} color={t.muted} style={{ textDecorationLine: 'underline' }}>
          CoinGecko
        </Txt>
      </Txt>
    </Pressable>
  )
}
