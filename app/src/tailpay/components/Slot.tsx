import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTheme } from '../theme/ThemeProvider'

/** The dark card slot cut into the screen. */
export function SlotHousing({ locked, armed, style }: { locked?: boolean; armed?: boolean; style?: any }) {
  const t = useTheme()
  return (
    <Animated.View
      style={[
        styles.housing,
        {
          backgroundColor: t.slotCavity,
          borderColor: t.slotOuterRing,
          borderTopColor: t.slotRimTop,
          opacity: locked ? 0.3 : 1,
          transform: armed ? [{ scaleX: 1.012 }] : undefined,
        },
        style,
      ]}
    >
      <View style={[styles.rimBottom, { backgroundColor: t.slotRimBottom }]} />
    </Animated.View>
  )
}

/** Covers the top edge of the runway so the card visibly slides *under* the slot lip. */
export function SlotUpperLip() {
  const t = useTheme()
  return <View pointerEvents="none" style={[styles.lip, { backgroundColor: t.slotCavity }]} />
}

/** Soft shadow cast into the runway while a card is inside the slot. Opacity is driven by the caller. */
export function SlotThroatShadow({ style }: { style?: any }) {
  return (
    <Animated.View pointerEvents="none" style={[styles.throat, style]}>
      <View style={{ height: 3, backgroundColor: 'rgba(0,0,0,0.55)' }} />
      <View style={{ height: 5, backgroundColor: 'rgba(0,0,0,0.30)' }} />
      <View style={{ height: 7, backgroundColor: 'rgba(0,0,0,0.14)' }} />
      <View style={{ height: 8, backgroundColor: 'rgba(0,0,0,0.05)' }} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  housing: {
    marginHorizontal: 14,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    zIndex: 4,
  },
  rimBottom: {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: -2.5,
    height: 1.5,
    borderRadius: 1,
  },
  lip: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 0,
    height: 6,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    zIndex: 12,
    ...(Platform.OS === 'android' ? { elevation: 20 } : null),
  },
  throat: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 0,
    zIndex: 15,
    ...(Platform.OS === 'android' ? { elevation: 19 } : null),
  },
})
