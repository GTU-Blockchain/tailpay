import React, { type ComponentRef, type RefObject } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { BottomSheet } from './BottomSheet'
import { ACTION_COLORS, ActionCard } from './Buttons'
import { CameraIcon, LinkIcon } from './Icons'

/** Bottom sheet that asks how to read the payment request: paste a link or scan a QR code. */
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
  return (
    <BottomSheet title="Choose Payment Input" blurTarget={blurTarget} onClose={onClose}>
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
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  cards: { flexDirection: 'row', gap: 10 },
})
