import React, { useEffect, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { BlurView } from 'expo-blur'
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/ThemeProvider'
import { BackButton } from './Buttons'
import { Txt } from './Txt'

/**
 * A panel that slides up from the bottom over a blurred, dimmed screen.
 * On Android the blur needs a ref to the screen's BlurTargetView.
 * It closes with ×, a tap outside, or the Android back button.
 */
export function BottomSheet({
  title,
  blurTarget,
  onClose,
  children,
}: {
  title: string
  blurTarget: RefObject<ComponentRef<typeof View> | null>
  onClose: () => void
  children: ReactNode
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()

  // The Android back button closes the sheet instead of leaving the screen.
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
        style={[
          styles.sheet,
          {
            bottom: 12 + insets.bottom,
            maxHeight: '88%',
            backgroundColor: t.surfacePanel,
            borderColor: t.hairline,
          },
        ]}
      >
        <View style={styles.head}>
          <Txt size={16} weight={700} ls={-0.01} accessibilityRole="header">
            {title}
          </Txt>
          <BackButton icon="close" label="Close" onPress={onClose} />
        </View>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 12, right: 12, borderRadius: 24, borderWidth: 1, padding: 16, paddingTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
})
