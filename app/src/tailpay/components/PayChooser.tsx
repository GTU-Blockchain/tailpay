import React, { useEffect, type ComponentRef, type RefObject } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { BlurView } from 'expo-blur'
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/ThemeProvider'
import { ACTION_COLORS, ActionCard, BackButton } from './Buttons'
import { CameraIcon, LinkIcon } from './Icons'
import { Txt } from './Txt'

/**
 * Bottom sheet that asks how to read the payment request: paste a link or scan a QR code.
 * The screen behind it is blurred; on Android the blur needs a ref to that screen's BlurTargetView.
 */
export function PayChooser({
  blurTarget,
  onClose,
  onPaste,
  onScan,
}: {
  blurTarget: RefObject<ComponentRef<typeof View> | null>
  onClose: () => void
  onPaste: () => void
  onScan: () => void
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()

  // The Android back button closes the sheet instead of leaving Home.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [onClose])

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(160)} style={StyleSheet.absoluteFill}>
        <BlurView
          intensity={30}
          tint={t.name === 'dark' ? 'dark' : 'light'}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurTarget={blurTarget}
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.32)' }]}
        />
      </Animated.View>

      <Animated.View
        entering={SlideInDown.duration(260)}
        exiting={SlideOutDown.duration(200)}
        accessibilityViewIsModal
        style={[styles.sheet, { bottom: 12 + insets.bottom, backgroundColor: t.surfacePanel, borderColor: t.hairline }]}
      >
        <View style={styles.head}>
          <Txt size={16} weight={700} ls={-0.01} accessibilityRole="header">
            Choose Payment Input
          </Txt>
          <BackButton icon="close" label="Close" onPress={onClose} />
        </View>
        <View style={styles.cards}>
          <ActionCard
            title="Paste Link"
            subtitle="Paste a payment link"
            icon={<LinkIcon color={ACTION_COLORS.pay} size={17} />}
            color={t.btnSecBg}
            accent={ACTION_COLORS.pay}
            onPress={onPaste}
          />
          <ActionCard
            title="Scan QR"
            subtitle="Open the camera"
            icon={<CameraIcon color="#FFFFFF" size={17} />}
            color={ACTION_COLORS.pay}
            onPress={onScan}
          />
        </View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 12, right: 12, borderRadius: 24, borderWidth: 1, padding: 16, paddingTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  cards: { flexDirection: 'row', gap: 10 },
})
