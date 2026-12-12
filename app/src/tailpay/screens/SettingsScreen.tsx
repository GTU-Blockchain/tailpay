import React from 'react'
import { StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton, SecondaryButton, TextLink } from '../components/Buttons'
import { Tab, Toggle } from '../components/Controls'
import { PageTitle, Screen, TopBar } from '../components/Layout'
import { CoinGeckoCredit } from '../components/CoinGeckoCredit'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { useWallet } from '@/src/wallet'
import { CONFIG } from '../data/mock'
import { shortAddress } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { liveCapUsdc } from '../services/livePayment'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { useAppState, type Appearance } from '../state/AppState'
import { useOpenLegacy } from '../state/exit'
import { usePracticeMode } from '../state/practice'
import { usePaysWithSkr } from '../state/skrStore'
import { useTheme } from '../theme/ThemeProvider'

const APPEARANCES: { id: Appearance; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

function liveCapText(): string {
  const cap = liveCapUsdc()
  return cap ? cap + ' USDC' : 'Not set'
}

export function SettingsScreen({ navigation }: ScreenProps<'Settings'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const toast = useToast()
  const { state, dispatch } = useAppState()
  const openLegacy = useOpenLegacy()
  const [practice, setPractice] = usePracticeMode()
  const [paysWithSkr, setPaysWithSkr] = usePaysWithSkr()
  const wallet = useWallet()

  const copy = async () => {
    await Clipboard.setStringAsync(state.walletAddress)
    toast('Address copied')
  }

  const disconnect = async () => {
    if (LIVE_WALLET) {
      try {
        await wallet.disconnect()
      } catch {
        toast('Could not disconnect the wallet')
        return
      }
    }
    dispatch({ type: 'disconnect' })
  }

  const section = [styles.section, { borderBottomColor: t.hairline }]

  return (
    <Screen scroll>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
        <Txt size={12} muted lh={1.3}>
          Version {CONFIG.version}
        </Txt>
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
            <Toggle label="Practice mode" value={practice} onChange={() => setPractice(!practice)} />
          </View>
        </View>

        <View style={section}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={600} lh={1.3}>
                Pay with SKR
              </Txt>
              <Txt size={14} muted lh={1.35} style={{ marginTop: 3 }}>
                SKR is the Seeker{'’'}s own token. It stays off until you turn it on, so it is never spent by accident.
              </Txt>
            </View>
            <Toggle label="Pay with SKR" value={paysWithSkr} onChange={() => setPaysWithSkr(!paysWithSkr)} />
          </View>
        </View>

        <View style={section}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={600} lh={1.3}>
                Payment limit
              </Txt>
              <Txt size={14} muted lh={1.35} style={{ marginTop: 3 }}>
                Maximum per real payment, read only
              </Txt>
            </View>
            <Txt size={16} weight={600}>
              {liveCapText()}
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
                {shortAddress(state.walletAddress)}
              </Txt>
            </View>
            <TextLink label="Copy" onPress={copy} />
          </View>
          <View style={{ marginTop: 12 }}>
            <SecondaryButton
              label="Disconnect"
              onPress={disconnect}
              // The same surface as Home's Pay and Request cards.
              style={{ backgroundColor: t.surfacePanel, borderWidth: 1, borderColor: t.hairline, borderRadius: 16 }}
            />
          </View>
          {openLegacy ? (
            <View style={{ marginTop: 16, alignItems: 'flex-start' }}>
              <TextLink label="Old screens" onPress={openLegacy} />
            </View>
          ) : null}
          {__DEV__ ? (
            <View style={{ marginTop: 16, alignItems: 'flex-start' }}>
              <TextLink label="All screens (development)" onPress={() => navigation.navigate('DevGallery')} />
            </View>
          ) : null}
        </View>
      </View>

      <View style={[styles.about, { paddingBottom: 22 + insets.bottom }]}>
        <CoinGeckoCredit />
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
    alignItems: 'center',
  },
})
