import React, { useMemo } from 'react'
import Svg, { Path, Rect } from 'react-native-svg'
import { qrPath } from '../lib/qr'

/** Scannable QR code: dark modules on white, with a quiet zone. */
export function QrCode({ value, size, quiet = 4 }: { value: string; size: number; quiet?: number }) {
  const { total, d } = useMemo(() => qrPath(value, quiet), [value, quiet])
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`} accessibilityLabel="Solana Pay QR code">
      <Rect width={total} height={total} fill="#FFFFFF" />
      <Path d={d} fill="#111316" />
    </Svg>
  )
}
