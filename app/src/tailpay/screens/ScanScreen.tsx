import React, { useCallback, useEffect, useRef } from 'react'
import { useFocusEffect, useIsFocused } from '@react-navigation/native'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CloseIcon } from '../components/Icons'
import { TopBar } from '../components/Layout'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { DEMO_PAY_URL } from '../data/mock'
import { parsePayLink } from '../services/payRequest'
import type { ScreenProps } from '../navigation/types'
import { useAppState } from '../state/AppState'
import { scanColors } from '../theme/tokens'

const HOLE = 232
const HOLE_OFFSET = 44 + 122 // topbar + gap, as in the prototype

export function ScanScreen({ navigation }: ScreenProps<'Scan'>) {
  const { dispatch } = useAppState()
  const toast = useToast()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [permission, requestPermission] = useCameraPermissions()
  const handled = useRef(false)
  const lastBadToast = useRef(0)
  const focused = useIsFocused()

  // Coming back from Choose re-arms the scanner.
  useFocusEffect(
    useCallback(() => {
      handled.current = false
    }, []),
  )

  useEffect(() => {
    if (!permission || permission.granted) return
    if (permission.canAskAgain) {
      requestPermission().then((res) => {
        if (!res.granted) navigation.replace('CamDenied')
      })
    } else {
      navigation.replace('CamDenied')
    }
  }, [permission, requestPermission, navigation])

  const handleData = (data: string) => {
    if (handled.current) return
    const result = parsePayLink(data)
    if (!result.ok) {
      const now = Date.now()
      if (now - lastBadToast.current > 2500) {
        lastBadToast.current = now
        toast(result.message)
      }
      return
    }
    handled.current = true
    dispatch({ type: 'setRequest', request: result.request })
    navigation.navigate('Quoting')
  }

  const onScanned = (res: BarcodeScanningResult) => handleData(res.data)

  const holeTop = insets.top + 6 + HOLE_OFFSET
  const holeLeft = (width - HOLE) / 2

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {permission?.granted && focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={onScanned}
        />
      ) : null}

      {/* Matte vignette around the viewfinder */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.shade, { height: holeTop }]} />
        <View style={{ flexDirection: 'row', height: HOLE }}>
          <View style={[styles.shade, { width: holeLeft }]} />
          <View style={{ width: HOLE }} />
          <View style={[styles.shade, { flex: 1 }]} />
        </View>
        <View style={[styles.shade, { flex: 1 }]} />
      </View>

      <View style={[StyleSheet.absoluteFill, { paddingTop: insets.top + 6 }]}>
        <TopBar compact>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
            onPress={() => navigation.goBack()}
            style={({ pressed }) => [styles.close, pressed ? { backgroundColor: '#2C323E' } : null]}
          >
            <CloseIcon color="#FFFFFF" />
          </Pressable>
        </TopBar>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Viewfinder"
          accessibilityHint={__DEV__ ? 'Development build: tap to simulate scanning the demo cafe code' : undefined}
          onPress={__DEV__ ? () => handleData(DEMO_PAY_URL) : undefined}
          style={[styles.target, { top: holeTop, left: holeLeft }]}
        >
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </Pressable>
        <Txt
          size={16}
          weight={600}
          ls={-0.01}
          color="#FFFFFF"
          align="center"
          style={{ position: 'absolute', left: 0, right: 0, top: holeTop + HOLE + 28 }}
        >
          Point at a Solana Pay code
        </Txt>

        <View style={[styles.footer, { paddingBottom: 20 + insets.bottom }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Paste', { variant: 'empty' })}
            style={({ pressed }) => [styles.pasteBtn, pressed ? { backgroundColor: '#313844' } : null]}
          >
            <Txt size={15} weight={600} ls={-0.01} color="#FFFFFF">
              Paste a link instead
            </Txt>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const CORNER = { width: 28, height: 28, borderColor: '#FFFFFF', position: 'absolute' as const }

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: scanColors.scene },
  shade: { backgroundColor: scanColors.vignette },
  close: {
    width: 44,
    height: 44,
    marginLeft: -6,
    borderRadius: 22,
    backgroundColor: scanColors.closeBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  target: { position: 'absolute', width: HOLE, height: HOLE, borderRadius: 20 },
  corner: CORNER,
  tl: { top: 0, left: 0, borderTopWidth: 2.5, borderLeftWidth: 2.5, borderTopLeftRadius: 16 },
  tr: { top: 0, right: 0, borderTopWidth: 2.5, borderRightWidth: 2.5, borderTopRightRadius: 16 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 2.5, borderLeftWidth: 2.5, borderBottomLeftRadius: 16 },
  br: { bottom: 0, right: 0, borderBottomWidth: 2.5, borderRightWidth: 2.5, borderBottomRightRadius: 16 },
  footer: { marginTop: 'auto', paddingHorizontal: 20 },
  pasteBtn: {
    height: 48,
    borderRadius: 12,
    backgroundColor: scanColors.pasteBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
