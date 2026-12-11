import React, { useEffect, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatWalletError, useWallet } from '@/src/wallet'
import { PrimaryButton } from '../components/Buttons'
import { CoinCard } from '../components/CoinCard'
import { TailpayWordmark } from '../components/TailpayWordmark'
import { Credit, Footer, Screen } from '../components/Layout'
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

  const intro = useIntro()

  return (
    <Screen scroll>
      <Animated.View style={[styles.logo, intro.logoStyle]}>
        <TailpayWordmark />
      </Animated.View>

      <Animated.View style={intro.contentStyle} pointerEvents={intro.ready ? 'auto' : 'none'}>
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
      </Animated.View>

      <Animated.View style={[styles.footer, intro.contentStyle]} pointerEvents={intro.ready ? 'auto' : 'none'}>
        <Footer centered style={{ paddingTop: 24 }}>
          <PrimaryButton
            label={connecting ? 'Opening wallet…' : 'Connect wallet'}
            disabled={connecting}
            onPress={onConnect}
          />
          <Credit>Shops always receive exact USDC</Credit>
        </Footer>
      </Animated.View>
    </Screen>
  )
}

/** Pause on the centered logo, its move up, and when the rest of the screen appears (ms). */
const INTRO = { hold: 700, lift: 900, revealAt: 1400, reveal: 600 }
const LOGO_SLOT = 64
/** Space above the logo once it has moved up. */
const LOGO_TOP = 40

/**
 * The opening: the logo sits in the middle of the screen, then moves up into its place and the
 * cards, headline and Connect button appear. Skipped when the phone asks for reduced motion.
 */
function useIntro() {
  const reduceMotion = useReducedMotion()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  // From the logo's place at the top to the middle of the screen.
  const startOffset = height / 2 - (insets.top + 6 + LOGO_TOP + LOGO_SLOT / 2)
  const lift = useSharedValue(reduceMotion ? 0 : 1)
  const reveal = useSharedValue(reduceMotion ? 1 : 0)
  const [ready, setReady] = useState(reduceMotion)

  useEffect(() => {
    if (reduceMotion) return
    const ease = Easing.bezier(0.22, 1, 0.36, 1)
    lift.set(withDelay(INTRO.hold, withTiming(0, { duration: INTRO.lift, easing: ease })))
    reveal.set(withDelay(INTRO.revealAt, withTiming(1, { duration: INTRO.reveal, easing: ease })))
    const id = setTimeout(() => setReady(true), INTRO.revealAt)
    return () => clearTimeout(id)
  }, [reduceMotion, lift, reveal])

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.get() * startOffset }, { scale: 1 + lift.get() * 0.25 }],
  }))
  const contentStyle = useAnimatedStyle(() => ({
    opacity: reveal.get(),
    transform: [{ translateY: (1 - reveal.get()) * 18 }],
  }))
  return { logoStyle, contentStyle, ready }
}

const styles = StyleSheet.create({
  logo: { marginTop: LOGO_TOP, height: LOGO_SLOT, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  footer: { marginTop: 'auto' },
  stage: { marginTop: 20, height: 236, alignItems: 'center', justifyContent: 'center' },
  card: { position: 'absolute' },
  copy: { marginTop: 44, paddingHorizontal: 24 },
})
