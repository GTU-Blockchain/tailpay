import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { CoinId } from '../data/coins'
import type { SendPhase } from '../services/payments'

export type RootStackParamList = {
  Connect: undefined
  Home: undefined
  Empty: undefined
  CoinDetail: { coinId: CoinId }
  Activity: undefined
  Settings: undefined
  Scan: undefined
  CamDenied: undefined
  Paste: { variant?: 'empty' | 'error' } | undefined
  /** `previewCount` freezes the screen at a quote count (dev gallery). */
  Quoting: { previewCount?: number } | undefined
  NoCoin: undefined
  Choose: undefined
  AllCoins: undefined
  Confirm: undefined
  /** `previewPhase` freezes the screen at a phase (dev gallery). */
  Sending: { previewPhase?: SendPhase; twoStep?: boolean } | undefined
  Paid: { animate: boolean }
  Failed: undefined
  Unknown: undefined
  OverLimit: undefined
  PracticeResult: undefined
  /** `keepAmount`: set when retrying from RateUnavailable so the typed amount is not wiped. */
  RequestAmount: { keepAmount?: boolean } | undefined
  /** `usdc`: the amount fixed on the Amount screen, so the code asks for exactly what was shown. */
  RequestCode: { usdc?: number } | undefined
  RequestReceived: { usdc: number; from: string; signature?: string }
  RateUnavailable: undefined
  DevGallery: undefined
}

export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>
