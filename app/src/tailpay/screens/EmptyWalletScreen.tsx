import React from 'react'
import { StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { PrimaryButton, QuietButton, TopBarAction } from '../components/Buttons'
import { BodyCopy, Footer, Hero, HeroAmount, Screen, SectionTitle, TopBar } from '../components/Layout'
import { Txt } from '../components/Txt'
import { useToast } from '../components/Toast'
import { shortAddress } from '../lib/format'
import type { ScreenProps } from '../navigation/types'
import { useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

export function EmptyWalletView({ onSettings, onRequest }: { onSettings: () => void; onRequest: () => void }) {
  const t = useTheme()
  const toast = useToast()
  const { state } = useAppState()
  const copy = async () => {
    await Clipboard.setStringAsync(state.walletAddress)
    toast('Address copied')
  }
  return (
    <Screen scroll>
      <TopBar>
        <TopBarAction label="Settings" onPress={onSettings} />
      </TopBar>
      <Hero label="Your balance">
        <HeroAmount prefix="$" whole="0" cents="00" />
      </Hero>
      <View style={[styles.body, { borderTopColor: t.hairline }]}>
        <View>
          <SectionTitle>Your wallet is empty</SectionTitle>
          <BodyCopy>
            Send any Solana coin to your address to start paying at shops. Keep a little SOL for network fees.
          </BodyCopy>
        </View>
        <View style={[styles.addr, { backgroundColor: t.surfacePanel }]}>
          <Txt size={14} muted lh={1.3}>
            Your Solana address
          </Txt>
          <Txt size={16} weight={600} ls={-0.01} lh={1.3} style={{ marginTop: 3 }}>
            {shortAddress(state.walletAddress)}
          </Txt>
        </View>
      </View>
      <Footer>
        <PrimaryButton label="Copy address" onPress={copy} />
        <QuietButton label="Request payment" onPress={onRequest} />
      </Footer>
    </Screen>
  )
}

/** Standalone route so the empty state can be previewed from the dev gallery. */
export function EmptyWalletScreen({ navigation }: ScreenProps<'Empty'>) {
  return (
    <EmptyWalletView
      onSettings={() => navigation.navigate('Settings')}
      onRequest={() => navigation.navigate('RequestAmount')}
    />
  )
}

const styles = StyleSheet.create({
  body: { marginTop: 32, marginHorizontal: 20, paddingTop: 24, borderTopWidth: 1, gap: 20 },
  addr: { padding: 16, borderRadius: 14 },
})
