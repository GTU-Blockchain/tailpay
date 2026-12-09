import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { skeletonStyles } from '@/src/components/skeleton-styles'
import { formatParseError, parseSolanaPayUrl } from '@/src/solanaPay'
import { usePayFlow } from '@/src/state/pay-flow-context'

/**
 * Full-screen QR scanner for Solana Pay transfer requests. A valid code goes straight to the token
 * list (same path as pasting a URL); anything else shows an error and keeps the camera open.
 */
export default function PayScanScreen() {
  const router = useRouter()
  const { setParsedRequest, setSelectedToken } = usePayFlow()
  const [permission, requestPermission] = useCameraPermissions()
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // The camera reports the same code many times per second: handle a valid request exactly once,
  // and do not re-parse a code that was already rejected.
  const handledRef = useRef(false)
  const lastRejectedRef = useRef<string | null>(null)
  const askedRef = useRef(false)

  // Ask for camera access once when the screen opens; the button below covers later attempts.
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && !askedRef.current) {
      askedRef.current = true
      void requestPermission()
    }
  }, [permission, requestPermission])

  function handleBarcodeScanned({ data }: BarcodeScanningResult) {
    if (handledRef.current || data === lastRejectedRef.current) {
      return
    }
    const parsed = parseSolanaPayUrl(data)
    if (!parsed.ok) {
      lastRejectedRef.current = data
      setErrorMessage(formatParseError(parsed))
      return
    }
    handledRef.current = true
    setErrorMessage(null)
    setSelectedToken(null)
    setParsedRequest(parsed.request)
    // Replace so "back" from the token list returns to the Pay screen, not the camera.
    router.replace('/pay/tokens')
  }

  const pasteInstead = (
    <Pressable onPress={() => router.back()} style={skeletonStyles.buttonSecondary} testID="scan-paste-instead">
      <Text style={skeletonStyles.buttonSecondaryText}>Paste a Link Instead</Text>
    </Pressable>
  )

  if (!permission) {
    return (
      <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
        <View style={skeletonStyles.content}>
          <Text style={skeletonStyles.muted} testID="scan-permission-loading">
            Checking camera permission...
          </Text>
        </View>
      </SafeAreaView>
    )
  }

  if (!permission.granted) {
    return (
      <SafeAreaView edges={['bottom']} style={skeletonStyles.container}>
        <View style={skeletonStyles.content}>
          <View style={skeletonStyles.card} testID="scan-permission-needed">
            <Text style={skeletonStyles.sectionTitle}>Camera Access Needed</Text>
            <Text style={skeletonStyles.muted}>
              Tap &amp; Swap Pay uses the camera only to read Solana Pay payment QR codes.
            </Text>
            {permission.canAskAgain ? (
              <Pressable
                onPress={() => {
                  void requestPermission()
                }}
                style={skeletonStyles.buttonPrimary}
                testID="scan-allow-camera"
              >
                <Text style={skeletonStyles.buttonPrimaryText}>Allow Camera</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => {
                  void Linking.openSettings()
                }}
                style={skeletonStyles.buttonPrimary}
                testID="scan-open-settings"
              >
                <Text style={skeletonStyles.buttonPrimaryText}>Open Settings</Text>
              </Pressable>
            )}
            {pasteInstead}
          </View>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <View style={localStyles.container}>
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        facing="back"
        onBarcodeScanned={handleBarcodeScanned}
        style={StyleSheet.absoluteFill}
        testID="scan-camera"
      />
      <SafeAreaView edges={['bottom']} style={localStyles.overlay}>
        <View style={localStyles.panel}>
          <Text style={localStyles.hint}>Point the camera at a Solana Pay QR code</Text>
          {errorMessage ? (
            <Text style={skeletonStyles.errorText} testID="scan-error">
              {errorMessage}
            </Text>
          ) : null}
          {pasteInstead}
        </View>
      </SafeAreaView>
    </View>
  )
}

const localStyles = StyleSheet.create({
  container: {
    backgroundColor: '#000000',
    flex: 1,
  },
  hint: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 16,
  },
  panel: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 12,
    gap: 10,
    padding: 16,
  },
})
