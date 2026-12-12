import React, { useCallback, useRef, useState, type ComponentRef } from 'react'
import { ScrollView, View } from 'react-native'
import { BlurTargetView } from 'expo-blur'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton, PrimaryButton, QuietButton, SettingsButton } from '../components/Buttons'
import { CoinRow } from '../components/Controls'
import { BodyCopy, PageTitle, Screen, SectionTitle, TopBar } from '../components/Layout'
import { ReceiptSheet } from '../components/ReceiptSheet'
import { Txt } from '../components/Txt'
import type { ScreenProps } from '../navigation/types'
import { useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

export function ActivityScreen({ navigation }: ScreenProps<'Activity'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { state } = useAppState()
  const items = state.activity
  // The payment whose details are open in the sheet; the list behind it is blurred.
  const [openId, setOpenId] = useState<string | null>(null)
  const close = useCallback(() => setOpenId(null), [])
  const blurTarget = useRef<ComponentRef<typeof View>>(null)
  const open = items.find((a) => a.id === openId)

  return (
    <View style={{ flex: 1 }}>
      <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
        <Screen>
          <TopBar>
            <BackButton onPress={() => navigation.goBack()} />
            <SettingsButton onPress={() => navigation.navigate('Settings')} />
          </TopBar>
          <PageTitle title="Activities" />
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
            <ScrollView
              contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 16 + insets.bottom }}
            >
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
                          idx > 0
                            ? { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: t.hairline }
                            : null,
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
                      dimIcon={item.type === 'failed'}
                      direction={item.type === 'received' ? 'in' : item.type === 'failed' ? 'failed' : 'out'}
                      style={{ minHeight: 58, paddingVertical: 8 }}
                      onPress={() => setOpenId(item.id)}
                      accessibilityLabel={`${item.title}, ${item.subline}, ${item.amountDisplay}, ${item.timeShort}`}
                    />
                  </React.Fragment>
                )
              })}
            </ScrollView>
          )}
        </Screen>
      </BlurTargetView>
      {open ? <ReceiptSheet item={open} blurTarget={blurTarget} onClose={close} /> : null}
    </View>
  )
}
