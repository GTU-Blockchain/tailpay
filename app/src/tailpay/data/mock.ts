import type { CoinId } from './coins'

export const WALLET_ADDR_FULL = '4mRk8vN2pQ7wX9sL3kF6hT8yB5cJ1dE4gA7uV9pLq'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** The cafe used by the demo scan, and by the dev tap-to-scan shortcut. */
export const DEMO_MERCHANT = {
  label: 'Kronotrop Coffee',
  recipient: '7xKp9mR4vQ2nL8wZ1cT6yB3hJ5fD9sA4eG2kM8pN3vX1',
  amount: 4.5,
}

export const DEMO_PAY_URL =
  'solana:' + DEMO_MERCHANT.recipient + '?amount=4.50&spl-token=' + USDC_MINT + '&label=Kronotrop%20Coffee'

export type FiatCode = 'TRY' | 'USD' | 'EUR'

export const RATES: Record<FiatCode, { perUsdc: number; rateText: string }> = {
  TRY: { perUsdc: 51.02, rateText: '1 USDC = 51.02 TRY' },
  USD: { perUsdc: 1.0, rateText: '1 USDC = 1.00 USD' },
  EUR: { perUsdc: 0.92, rateText: '1 USDC = 0.92 EUR' },
}

export const CONFIG = {
  /** Shown read-only in Settings. */
  paymentLimitUsdc: 1,
  /**
   * The prototype shows a 1 USDC limit but its main flow pays 4.50 USDC.
   * Keep this off for the demo; turn it on to route larger payments to "Over limit".
   */
  enforcePaymentLimit: false,
  version: '0.4.0',
}

export type ActivityType = 'paid' | 'received' | 'failed'

export interface ActivityItem {
  id: string
  day: string
  type: ActivityType
  title: string
  address: string
  coinId: CoinId
  amountUsdc: number
  amountDisplay: string
  subline: string
  coinSpent: string
  swapCost: string
  changeBack: string
  timeShort: string
  timeFull: string
  /** Transaction signature, used for the Solscan link. */
  signature?: string
  /** When it happened (ms since epoch); day and time labels are recomputed from this. */
  at?: number
}

export const DEFAULT_ACTIVITY: ActivityItem[] = [
  {
    id: 'a1',
    day: 'Today',
    type: 'paid',
    title: 'Kronotrop Coffee',
    address: '7xKp9m…3vX1',
    coinId: 'bonk',
    amountUsdc: 4.5,
    amountDisplay: '-4.50 USDC',
    subline: 'Paid with BONK',
    coinSpent: '205,773 BONK',
    swapCost: '$0.03',
    changeBack: '0.04 USDC',
    timeShort: '14:22',
    timeFull: 'Today, 14:22',
  },
  {
    id: 'a2',
    day: 'Today',
    type: 'received',
    title: 'Payment received',
    address: '9sTr4k…2mNp',
    coinId: 'usdc',
    amountUsdc: 4.9,
    amountDisplay: '+4.90 USDC',
    subline: 'From 9sTr4k…2mNp',
    coinSpent: '4.90 USDC',
    swapCost: '$0.00',
    changeBack: 'None',
    timeShort: '11:05',
    timeFull: 'Today, 11:05',
  },
  {
    id: 'a3',
    day: 'Yesterday',
    type: 'failed',
    title: 'Basta Street Food',
    address: '9pL4vX…8vX3',
    coinId: 'jup',
    amountUsdc: 11.2,
    amountDisplay: '11.20 USDC',
    subline: 'Failed, nothing spent',
    coinSpent: '0 JUP',
    swapCost: '$0.00',
    changeBack: 'None',
    timeShort: '19:14',
    timeFull: 'Yesterday, 19:14',
  },
  {
    id: 'a4',
    day: 'Yesterday',
    type: 'paid',
    title: 'Kronotrop Coffee',
    address: '7xKp9m…3vX1',
    coinId: 'popcat',
    amountUsdc: 4.5,
    amountDisplay: '-4.50 USDC',
    subline: 'Paid with POPCAT',
    coinSpent: '11.12 POPCAT',
    swapCost: '$0.17',
    changeBack: '0.02 USDC',
    timeShort: '16:08',
    timeFull: 'Yesterday, 16:08',
  },
]
