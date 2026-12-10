import React from 'react'
import { Linking, ScrollView, Share, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton, PrimaryButton, QuietButton, SecondaryButton } from '../components/Buttons'
import { CoinRow } from '../components/Controls'
import { CoinIcon } from '../components/CoinIcon'
import {
  BodyCopy,
  Divider,
  Footer,
  Hero,
  HeroAmount,
  Line,
  Lines,
  PageTitle,
  Screen,
  SectionTitle,
  TopBar,
} from '../components/Layout'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { splitDecimalParts } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { solscanTxUrl } from '../services/payments'
import { useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

export function ActivityScreen({ navigation }: ScreenProps<'Activity'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { state } = useAppState()
  const items = state.activity

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <PageTitle title="Activity" />
      {items.length === 0 ? (
        <View style={{ flex: 1, paddingHorizontal: 20, paddingBottom: 20 + insets.bottom }}>
          <View style={{ marginTop: 44 }}>
            <SectionTitle>No activity yet</SectionTitle>
            <BodyCopy>Payments you send and receive will appear here.</BodyCopy>
          </View>
          <View style={{ marginTop: 'auto', gap: 10 }}>
            <PrimaryButton label="Scan to pay" onPress={() => navigation.navigate('Scan')} />
            <QuietButton label="Request" onPress={() => navigation.navigate('RequestAmount')} />
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 16 + insets.bottom }}>
          {items.map((item, idx) => {
            const newDay = idx === 0 || items[idx - 1].day !== item.day
            return (
              <React.Fragment key={item.id}>
                {newDay ? (
                  <Txt
                    size={14}
                    weight={600}
                    muted
                    accessibilityRole="header"
                    style={[
                      { marginTop: 14, marginBottom: 6 },
                      idx > 0 ? { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: t.hairline } : null,
                    ]}
                  >
                    {item.day}
                  </Txt>
                ) : null}
                <CoinRow
                  coinId={item.coinId}
                  title={item.title}
                  note={item.subline}
                  right={item.amountDisplay}
                  rightSub={item.timeShort}
                  dimIcon={item.type === 'failed'}
                  style={{ minHeight: 58, paddingVertical: 8 }}
                  onPress={() => navigation.navigate('Receipt', { id: item.id })}
                  accessibilityLabel={`${item.title}, ${item.subline}, ${item.amountDisplay}, ${item.timeShort}`}
                />
              </React.Fragment>
            )
          })}
        </ScrollView>
      )}
    </Screen>
  )
}

export function ReceiptScreen({ navigation, route }: ScreenProps<'Receipt'>) {
  const toast = useToast()
  const { state } = useAppState()
  const it = state.activity.find((a) => a.id === route.params.id) ?? state.activity[0]
  if (!it) return null
  const parts = splitDecimalParts(it.amountUsdc)
  const head =
    it.type === 'received'
      ? 'Payment received'
      : it.type === 'failed'
        ? 'Payment didn’t go through'
        : 'Paid to ' + it.title

  const share = async () => {
    try {
      await Share.share({ message: `${head}: ${parts.whole}.${parts.cents} USDC, ${it.timeFull}` })
    } catch {
      toast('Couldn’t open sharing')
    }
  }

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <Hero label={head} tone="strong">
        <HeroAmount whole={parts.whole} cents={parts.cents} unit="USDC" />
      </Hero>
      <Divider />
      <Lines style={{ marginTop: 22, gap: 18 }}>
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
      </Lines>
      <Footer style={{ paddingTop: 16 }}>
        <PrimaryButton label="View on Solscan" onPress={() => Linking.openURL(solscanTxUrl(it.signature))} />
        <SecondaryButton label="Share" onPress={share} />
      </Footer>
    </Screen>
  )
}
