import qrcode from 'qrcode-generator'
import React, { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'

export interface QrCodeViewProps {
  /** String payload to encode as a QR code (e.g. a Solana Pay URL). */
  value: string
  /** Rendered square size in density-independent pixels (default 200). */
  size?: number
}

/**
 * Pure-JS QR code renderer using `qrcode-generator` and React Native Views (no native SVG module needed).
 */
export function QrCodeView({ size = 200, value }: QrCodeViewProps) {
  const matrix = useMemo<boolean[][] | null>(() => {
    if (!value) return null
    try {
      const qr = qrcode(0, 'M')
      qr.addData(value)
      qr.make()
      const count = qr.getModuleCount()
      const rows: boolean[][] = []
      for (let r = 0; r < count; r++) {
        const row: boolean[] = []
        for (let c = 0; c < count; c++) {
          row.push(qr.isDark(r, c))
        }
        rows.push(row)
      }
      return rows
    } catch {
      return null
    }
  }, [value])

  if (!matrix) {
    return (
      <View style={[styles.fallback, { height: size, width: size }]} testID="qr-code-fallback">
        <Text style={styles.fallbackText}>QR unavailable</Text>
      </View>
    )
  }

  const moduleSize = Math.floor(size / matrix.length)
  const actualSize = moduleSize * matrix.length

  return (
    <View style={styles.wrapper} testID="qr-code-view">
      <View style={{ height: actualSize, width: actualSize }}>
        {matrix.map((row, rowIdx) => (
          <View key={rowIdx} style={styles.row}>
            {row.map((dark, colIdx) => (
              <View
                key={colIdx}
                style={{
                  backgroundColor: dark ? '#111111' : '#ffffff',
                  height: moduleSize,
                  width: moduleSize,
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    backgroundColor: '#f3f3f3',
    borderColor: '#d1d1d1',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
  },
  fallbackText: {
    color: '#666666',
    fontSize: 12,
  },
  row: {
    flexDirection: 'row',
  },
  wrapper: {
    alignSelf: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#e0e0e0',
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
  },
})
