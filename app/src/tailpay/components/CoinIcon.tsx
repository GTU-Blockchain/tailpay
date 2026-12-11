import React from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { COIN_DEFS, COIN_LOGOS, type CoinId } from '../data/coins'
import { useTheme } from '../theme/ThemeProvider'

/** 34px coin logo. SOL is shown flat and dimmed; logo-less coins get a plain color disc. */
export function CoinIcon({ coinId, size = 34, dim }: { coinId: CoinId; size?: number; dim?: boolean }) {
  const t = useTheme()
  const def = COIN_DEFS[coinId]
  const isSol = coinId === 'sol'
  const ring = { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: t.coinRing }

  if (def.noLogo || !COIN_LOGOS[coinId]) {
    return (
      <View
        style={[
          { width: size, height: size, borderRadius: size / 2, backgroundColor: def.fallbackColor ?? t.surface },
          ring,
          dim ? { opacity: 0.55 } : null,
        ]}
      />
    )
  }
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: isSol ? 0 : size / 2,
          overflow: 'hidden',
          marginTop: isSol ? 1 : 0,
        },
        dim ? { opacity: 0.55 } : null,
      ]}
    >
      <Image
        source={COIN_LOGOS[coinId]!}
        style={{
          width: '100%',
          height: '100%',
          resizeMode: isSol ? 'contain' : 'cover',
          opacity: isSol ? t.solIconOpacity : 1,
        }}
      />
      {!isSol ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }, ring]} />
      ) : null}
    </View>
  )
}
