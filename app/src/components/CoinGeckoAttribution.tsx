import React from 'react'
import { Linking, Pressable, StyleSheet, Text } from 'react-native'

export const COINGECKO_ATTRIBUTION_URL = 'https://www.coingecko.com/en/api?utm_source=tailpay&utm_medium=referral'

/**
 * Shared CoinGecko attribution badge/link (per https://brand.coingecko.com/resources/attribution-guide).
 * Product rule (CLAUDE.md & docs/TECHNICAL.md): Must be rendered on every screen displaying CoinGecko data.
 */
export function CoinGeckoAttribution() {
  async function handlePress() {
    try {
      await Linking.openURL(COINGECKO_ATTRIBUTION_URL)
    } catch {
      // Ignore if no browser handler is available in test/headless environments.
    }
  }

  return (
    <Pressable
      accessibilityHint="Opens CoinGecko website"
      accessibilityRole="link"
      onPress={handlePress}
      style={styles.container}
      testID="coingecko-attribution"
    >
      <Text style={styles.text}>
        Data provided by <Text style={styles.link}>CoinGecko</Text>
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  link: {
    color: '#1b6b30',
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  text: {
    color: '#555555',
    fontSize: 12,
  },
})
