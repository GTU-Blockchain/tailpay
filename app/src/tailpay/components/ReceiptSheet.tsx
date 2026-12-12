import React, { type ComponentRef, type RefObject } from 'react'
import { Linking, Share, StyleSheet, View } from 'react-native'
import { splitDecimalParts } from '../lib/format'
import { solscanTxUrl } from '../services/payments'
import type { ActivityItem } from '../data/mock'
import { useTheme } from '../theme/ThemeProvider'
import { BottomSheet } from './BottomSheet'
import { PrimaryButton, SecondaryButton } from './Buttons'
import { CoinIcon } from './CoinIcon'
import { Line } from './Layout'
import { useToast } from './Toast'
import { Txt } from './Txt'

/** The details of one payment, shown in a bottom sheet over Activity. */
export function ReceiptSheet({
  item: it,
  blurTarget,
  onClose,
}: {
  item: ActivityItem
  blurTarget: RefObject<ComponentRef<typeof View> | null>
  onClose: () => void
}) {
  const t = useTheme()
  const toast = useToast()
  const parts = splitDecimalParts(it.amountUsdc)
  const amount = parts.whole + '.' + parts.cents
  const head =
    it.type === 'received'
      ? 'Payment received'
      : it.type === 'failed'
        ? 'Payment didn’t go through'
        : 'Paid to ' + it.title

  const share = async () => {
    try {
      await Share.share({ message: `${head}: ${amount} USDC, ${it.timeFull}` })
    } catch {
      toast('Couldn’t open sharing')
    }
  }

  return (
    <BottomSheet title="On-chain receipt" blurTarget={blurTarget} onClose={onClose}>
      <View style={styles.top} accessible accessibilityLabel={`${head}, ${amount} USDC`}>
        <View style={styles.amount}>
          <Txt size={36} weight={640} ls={-0.03} tabular>
            {amount}
          </Txt>
          <Txt size={17} weight={600} muted>
            USDC
          </Txt>
        </View>
        <Txt size={14} muted align="center" numberOfLines={2}>
          {head}
        </Txt>
      </View>

      <View style={[styles.box, { borderColor: t.hairline }]}>
        <Line label={it.type === 'received' ? 'From' : 'Shop'} value={it.title} />
        <Line label="Address" value={it.address} />
        <Line
          label={it.type === 'received' ? 'Received' : 'Coin spent'}
          value={it.coinSpent}
          icon={<CoinIcon coinId={it.coinId} size={18} />}
        />
        <Line label="Swap cost" value={it.swapCost} />
        <Line label="Change back" value={it.changeBack} />
        <Line label="Time" value={it.timeFull} />
      </View>

      <View style={styles.buttons}>
        <PrimaryButton label="View on Solscan" onPress={() => Linking.openURL(solscanTxUrl(it.signature))} />
        <SecondaryButton label="Share" onPress={share} />
      </View>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 4, paddingTop: 6, paddingBottom: 18 },
  amount: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  box: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 14, gap: 14 },
  buttons: { gap: 10, marginTop: 16 },
})
