import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { formatWalletError, useWallet } from '@/src/wallet'
import { PrimaryButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { Credit, Footer, Screen, TopBar } from '../components/Layout'
import { useToast } from '../components/Toast'
import { Txt } from '../components/Txt'
import { LIVE_WALLET } from '../services/useLiveWallet'
import { useAppState } from '../state/AppState'

const CARD = { width: 248, height: 162, padding: { top: 15, h: 16, bottom: 15 } }

export function ConnectScreen() {
  const { dispatch } = useAppState()
  const { connect } = useWallet()
  const toast = useToast()
  const [connecting, setConnecting] = useState(false)

  // Opens the wallet over Mobile Wallet Adapter. Mock mode just marks the demo wallet connected.
  const onConnect = async () => {
    if (!LIVE_WALLET) {
      dispatch({ type: 'connect' })
      return
    }
    if (connecting) return
    setConnecting(true)
    try {
      await connect()
    } catch (error) {
      toast(formatWalletError(error))
    } finally {
      setConnecting(false)
    }
  }

  return (
    <Screen scroll>
      <TopBar>
        <Txt size={19} weight={700} ls={-0.025} lh={1.05}>
          tailpay
        </Txt>
      </TopBar>

      <View style={styles.stage} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <CoinCard
          coinId="usdc"
          width={CARD.width}
          height={CARD.height}
          padding={CARD.padding}
          art={{ size: 112, left: -20, bottom: -20 }}
          style={[
            styles.card,
            { zIndex: 1, transform: [{ translateX: -48 }, { translateY: 16 }, { rotate: '-9deg' }, { scale: 0.9 }] },
          ]}
        />
        <CoinCard
          coinId="jup"
          width={CARD.width}
          height={CARD.height}
          padding={CARD.padding}
          art={{ size: 112, right: -22, bottom: -24 }}
          style={[
            styles.card,
            { zIndex: 2, transform: [{ translateX: 48 }, { translateY: 18 }, { rotate: '9deg' }, { scale: 0.9 }] },
          ]}
        />
        <CoinCard
          coinId="bonk"
          name="BONK"
          width={CARD.width}
          height={CARD.height}
          padding={CARD.padding}
          art={{ size: 112, right: -22, bottom: -24 }}
          style={[styles.card, { zIndex: 3, transform: [{ translateY: -4 }, { rotate: '-1deg' }] }]}
        />
      </View>

      <View style={styles.copy}>
        <Txt size={32} weight={700} ls={-0.032} lh={1.08} accessibilityRole="header">
          Pay any shop with any coin in your wallet.
        </Txt>
      </View>

      <Footer centered style={{ paddingTop: 24 }}>
        <PrimaryButton
          label={connecting ? 'Opening wallet…' : 'Connect wallet'}
          disabled={connecting}
          onPress={onConnect}
        />
        <Credit>Shops always receive exact USDC</Credit>
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  stage: { marginTop: 44, height: 236, alignItems: 'center', justifyContent: 'center' },
  card: { position: 'absolute' },
  copy: { marginTop: 44, paddingHorizontal: 24 },
})
