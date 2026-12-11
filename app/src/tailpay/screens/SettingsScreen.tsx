import React from 'react'
import { StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton, SecondaryButton, TextLink } from '../components/Buttons'
import { Tab, Toggle } from '../components/Controls'
import { Credit, PageTitle, Screen, TopBar } from '../components/Layout'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { CONFIG, WALLET_ADDR_FULL } from '../data/mock'
import { shortAddress } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { useAppState, type Appearance } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

const APPEARANCES: { id: Appearance; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

export function SettingsScreen({ navigation }: ScreenProps<'Settings'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const toast = useToast()
  const { state, dispatch } = useAppState()

  const copy = async () => {
    await Clipboard.setStringAsync(WALLET_ADDR_FULL)
    toast('Address copied')
  }

  const section = [styles.section, { borderBottomColor: t.hairline }]

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <PageTitle title="Settings" />
      <View style={styles.body}>
        <View style={section}>
          <Txt size={16} weight={600} lh={1.3}>
            Appearance
          </Txt>
          <View style={styles.appearance} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
            {APPEARANCES.map((a) => (
              <Tab
                key={a.id}
                role="radio"
                label={a.label}
                active={state.appearance === a.id}
                onPress={() => dispatch({ type: 'setAppearance', appearance: a.id })}
              />
            ))}
          </View>
        </View>

        <View style={section}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={600} lh={1.3}>
                Practice mode
              </Txt>
              <Txt size={14} muted lh={1.35} style={{ marginTop: 3 }}>
                Try payments without sending real money.
              </Txt>
            </View>
            <Toggle
              label="Practice mode"
              value={state.practiceMode}
              onChange={() => dispatch({ type: 'togglePractice' })}
            />
          </View>
        </View>

        <View style={section}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={600} lh={1.3}>
                Payment limit
              </Txt>
              <Txt size={14} muted lh={1.35} style={{ marginTop: 3 }}>
                Maximum per payment, read only
              </Txt>
            </View>
            <Txt size={16} weight={600}>
              {CONFIG.paymentLimitUsdc} USDC
            </Txt>
          </View>
        </View>

        <View style={[styles.section, { borderBottomWidth: 0 }]}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={600} lh={1.3}>
                Connected wallet
              </Txt>
              <Txt size={14} muted lh={1.35} style={{ marginTop: 3 }}>
                {shortAddress(WALLET_ADDR_FULL)}
              </Txt>
            </View>
            <TextLink label="Copy" onPress={copy} />
          </View>
          <View style={{ marginTop: 12 }}>
            <SecondaryButton label="Disconnect" onPress={() => dispatch({ type: 'disconnect' })} />
          </View>
          {__DEV__ ? (
            <View style={{ marginTop: 16, alignItems: 'flex-start' }}>
              <TextLink label="All screens (development)" onPress={() => navigation.navigate('DevGallery')} />
            </View>
          ) : null}
        </View>
      </View>

      <View style={[styles.about, { paddingBottom: 22 + insets.bottom }]}>
        <Credit>Data by CoinGecko</Credit>
        <Credit>Version {CONFIG.version}</Credit>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { paddingTop: 8, paddingHorizontal: 20 },
  section: { paddingVertical: 14, borderBottomWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  appearance: { marginTop: 6, marginLeft: -5, flexDirection: 'row', alignItems: 'center', gap: 10 },
  about: {
    marginTop: 'auto',
    paddingTop: 14,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
})
