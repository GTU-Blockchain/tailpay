import React from 'react'
import { Image, StyleSheet, View } from 'react-native'
import type { CoinId } from '../data/coins'
import { coinOf, useAppState } from '../state/AppState'
import { paletteFor } from '../theme/tokens'
import { useTheme } from '../theme/ThemeProvider'

/** 34px coin logo. SOL is shown flat and dimmed; logo-less coins get a plain color disc. */
export function CoinIcon({ coinId, size = 34, dim }: { coinId: CoinId; size?: number; dim?: boolean }) {
  const t = useTheme()
  const { state } = useAppState()
  const def = coinOf(state, coinId)
  const isSol = coinId === 'sol'
  const ring = { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: t.coinRing }

  if (def.noLogo || !def.logo) {
    return (
      <View
        style={[
          { width: size, height: size, borderRadius: size / 2, backgroundColor: paletteFor(def).bg },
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
        source={def.logo}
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
