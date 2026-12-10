import React, { PropsWithChildren } from 'react'
import { ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import { Edge, SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '@/src/theme'

export interface ScreenProps {
  /** Safe-area edges to pad; screens under a navigation header only need the bottom. */
  edges?: Edge[]
  /** Set false for screens that manage their own layout (e.g. the camera). */
  scroll?: boolean
  contentStyle?: StyleProp<ViewStyle>
  testID?: string
}

/** Themed screen background with the standard padding and spacing. */
export function Screen({
  children,
  contentStyle,
  edges = ['bottom'],
  scroll = true,
  testID,
}: PropsWithChildren<ScreenProps>) {
  const { colors } = useTheme()
  return (
    <SafeAreaView edges={edges} style={[styles.root, { backgroundColor: colors.background }]} testID={testID}>
      {scroll ? (
        <ScrollView contentContainerStyle={[styles.content, contentStyle]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 16,
    padding: 16,
    paddingBottom: 28,
  },
  fill: {
    flex: 1,
  },
  root: {
    flex: 1,
  },
})
