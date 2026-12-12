import React from 'react'
import { Image } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

const LIGHT = require('../../../assets/images/logo-mark.png')
const DARK = require('../../../assets/images/logo-mark-dark.png')

/** The tailpay gecko for the top bar: the slot bar is dark on light screens and light on dark ones. */
export function LogoMark({ size = 32 }: { size?: number }) {
  const t = useTheme()
  return (
    <Image
      source={t.name === 'dark' ? DARK : LIGHT}
      style={{ width: size, height: size }}
      accessibilityRole="image"
      accessibilityLabel="tailpay"
    />
  )
}
