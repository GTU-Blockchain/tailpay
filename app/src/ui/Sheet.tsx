import React, { PropsWithChildren } from 'react'
import { Modal, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '@/src/theme'
import { AppText } from '@/src/ui/AppText'
import { Icon } from '@/src/ui/Icon'

export interface SheetProps {
  visible: boolean
  title: string
  onClose: () => void
  /** When false, tapping outside or the back button does not close it (e.g. while signing). */
  dismissable?: boolean
  testID?: string
}

/** Bottom sheet over a dimmed backdrop, used for action menus and confirmations. */
export function Sheet({
  children,
  dismissable = true,
  onClose,
  testID,
  title,
  visible,
}: PropsWithChildren<SheetProps>) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const close = () => {
    if (dismissable) onClose()
  }

  return (
    <Modal animationType="slide" onRequestClose={close} transparent visible={visible}>
      <View style={styles.root}>
        <Pressable
          accessibilityLabel="Close"
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop }]}
          testID={testID ? `${testID}-backdrop` : undefined}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 12) + 8,
            },
          ]}
          testID={testID}
        >
          <View style={styles.header}>
            <AppText variant="heading">{title}</AppText>
            {dismissable ? (
              <Pressable
                accessibilityLabel="Close"
                accessibilityRole="button"
                hitSlop={12}
                onPress={onClose}
                testID={testID ? `${testID}-close` : undefined}
              >
                <Icon name="x" size={20} tone="secondary" />
              </Pressable>
            ) : null}
          </View>
          {children}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    gap: 14,
    padding: 20,
  },
})
