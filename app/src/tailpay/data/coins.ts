import type { ImageSourcePropType } from 'react-native'
import type { RiskLabel } from '@/src/engine/types'
import { NATIVE_SOL_MINT, USDC_MINT } from '@/src/engine/constants'

/**
 * A coin's id inside tailpay. USDC and native SOL are always 'usdc' and 'sol'; coins with
 * bundled artwork keep their short id ('bonk', 'jup', ...); any other coin uses its mint address.
 */
export type CoinId = string

export interface CoinDef {
  id: CoinId
  /** Mint address (`SOL` for native SOL). */
  mint: string
  name: string
  /** The coin's full name (e.g. Jupiter for JUP), shown small under the short name. */
  fullName?: string
  /** Balance in coin units. */
  balance: number
  /** Balance in USD. */
  usd: number
  /** CoinGecko price in USD; `null` when CoinGecko has no price for this coin. */
  priceUsd?: number | null
  /** Logo: bundled artwork or a remote image. */
  logo?: ImageSourcePropType
  /** Decimals shown in the UI (not the on-chain mint decimals). */
  decimals: number
  /** Show whole numbers without decimals (e.g. 42 JUP instead of 42.00). */
  trimInt?: boolean
  /** Trim trailing zeros, keeping at least one decimal (18.5 POPCAT). */
  trimTrailing?: boolean
  spendable: boolean
  noLogo?: boolean
  fallbackColor?: string
  note?: string
  /** Quote for paying the reference 4.50 USDC request. Scaled for other amounts. */
  quote?: {
    payAmount: number
    payUsd: number
    swapCostUsd: number
    changeUsdc: number
  }
  /** Text in place of a risk label when there is no swap to rate (USDC). */
  risk?: string
  /** Demo risk label and the reasons behind it; live coins get theirs from the engine. */
  riskLevel?: RiskLabel
  riskReasons?: string[]
  contextLine?: string
  twoStep?: boolean
  /** Visual zoom for the card artwork image. */
  imgScale: number
  artOpacity: number
  priceStr: string
  change24h: string
  liquidityText: string
}

export const COIN_LOGOS: Record<string, ImageSourcePropType> = {
  usdc: require('../../../assets/coins/usdc.png'),
  bonk: require('../../../assets/coins/bonk.png'),
  jup: require('../../../assets/coins/jup.png'),
  popcat: require('../../../assets/coins/popcat.png'),
  samo: require('../../../assets/coins/samo.png'),
  sol: require('../../../assets/coins/sol.png'),
}

/** The demo wallet's coins (mock mode and the development gallery). */
export const COIN_DEFS: Record<string, CoinDef> = {
  usdc: {
    id: 'usdc',
    mint: USDC_MINT,
    logo: COIN_LOGOS.usdc,
    name: 'USDC',
    fullName: 'USD Coin',
    balance: 14.5,
    usd: 14.5,
    decimals: 2,
    spendable: true,
    quote: { payAmount: 4.5, payUsd: 4.5, swapCostUsd: 0, changeUsdc: 0 },
    risk: 'No swap',
    contextLine: 'Direct payment, no swap',
    twoStep: false,
    imgScale: 1.0,
    artOpacity: 0.94,
    priceStr: '$1.00',
    change24h: '0.0%',
    liquidityText: 'Sent directly as USDC, so no swap is needed and swap cost is always $0.00.',
  },
  bonk: {
    id: 'bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    logo: COIN_LOGOS.bonk,
    name: 'BONK',
    fullName: 'Bonk',
    balance: 1450000,
    usd: 31.9,
    decimals: 0,
    spendable: true,
    quote: { payAmount: 205773, payUsd: 4.53, swapCostUsd: 0.03, changeUsdc: 0.04 },
    riskLevel: 'green',
    riskReasons: ['Deep liquidity ($12.4M)', '24h volume $24.0M', '24h change +4.2%', 'Listed on CoinGecko'],
    contextLine: 'Cheapest coin to swap',
    twoStep: false,
    imgScale: 1.16,
    artOpacity: 1,
    priceStr: '$0.000022',
    change24h: '+4.2%',
    liquidityText: 'Easy to swap. Many buyers and sellers trade BONK, so swap costs stay low.',
  },
  jup: {
    id: 'jup',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    logo: COIN_LOGOS.jup,
    name: 'JUP',
    fullName: 'Jupiter',
    balance: 42,
    usd: 35.28,
    decimals: 2,
    trimInt: true,
    spendable: true,
    quote: { payAmount: 5.39, payUsd: 4.53, swapCostUsd: 0.03, changeUsdc: 0.02 },
    riskLevel: 'green',
    riskReasons: ['Deep liquidity ($6.8M)', '24h volume $18.0M', '24h change +2.6%', 'Listed on CoinGecko'],
    contextLine: 'Swap to {amount} USDC',
    twoStep: false,
    imgScale: 1.06,
    artOpacity: 1,
    priceStr: '$0.84',
    change24h: '+2.6%',
    liquidityText: 'Easy to swap. Active trading keeps prices close to market value.',
  },
  popcat: {
    id: 'popcat',
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    logo: COIN_LOGOS.popcat,
    name: 'POPCAT',
    fullName: 'Popcat',
    balance: 18.5,
    usd: 7.77,
    decimals: 2,
    trimTrailing: true,
    spendable: true,
    quote: { payAmount: 11.12, payUsd: 4.67, swapCostUsd: 0.17, changeUsdc: 0.02 },
    riskLevel: 'yellow',
    riskReasons: ['Moderate liquidity ($950k)', '24h volume $3.2M', '24h change -1.8%', 'Listed on CoinGecko'],
    contextLine: 'Swap to {amount} USDC',
    twoStep: false,
    imgScale: 1.14,
    artOpacity: 1,
    priceStr: '$0.42',
    change24h: '-1.8%',
    liquidityText: 'Less trading than larger coins, so swaps can cost a bit more.',
  },
  samo: {
    id: 'samo',
    mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    logo: COIN_LOGOS.samo,
    name: 'SAMO',
    fullName: 'Samoyedcoin',
    balance: 9200,
    usd: 12.88,
    decimals: 0,
    spendable: true,
    quote: { payAmount: 3581, payUsd: 5.01, swapCostUsd: 0.51, changeUsdc: 0.05 },
    riskLevel: 'red',
    riskReasons: ['Low liquidity ($310k)', '24h volume $0.1M', '24h change -5.4%', 'Listed on CoinGecko'],
    contextLine: 'This coin needs two steps',
    twoStep: true,
    imgScale: 1.0,
    artOpacity: 1,
    priceStr: '$0.0014',
    change24h: '-5.4%',
    liquidityText: 'Few buyers right now. Swaps cost more and payments take two steps.',
  },
  drift: {
    id: 'drift',
    mint: 'DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7',
    name: 'DRIFT',
    fullName: 'Drift',
    balance: 18.4,
    usd: 9.57,
    decimals: 1,
    spendable: true,
    noLogo: true,
    fallbackColor: '#25346B',
    quote: { payAmount: 8.72, payUsd: 4.54, swapCostUsd: 0.04, changeUsdc: 0.02 },
    riskLevel: 'green',
    riskReasons: ['Deep liquidity ($6.8M)', '24h volume $18.0M', '24h change +1.9%', 'Listed on CoinGecko'],
    contextLine: 'Swap to {amount} USDC',
    twoStep: false,
    imgScale: 1.0,
    artOpacity: 1,
    priceStr: '$0.52',
    change24h: '+1.9%',
    liquidityText: 'Active trading. Easy to swap for USDC with a small fee.',
  },
  sol: {
    id: 'sol',
    mint: NATIVE_SOL_MINT,
    logo: COIN_LOGOS.sol,
    name: 'SOL',
    fullName: 'Solana',
    balance: 0.185,
    usd: 31.08,
    decimals: 3,
    spendable: false,
    note: 'Kept for network fees',
    imgScale: 1.0,
    artOpacity: 0.76,
    priceStr: '$168.00',
    change24h: '-1.1%',
    liquidityText:
      'SOL cannot be spent for payments. Your wallet keeps a little SOL to pay Solana network fees when swapping other coins.',
  },
}

/** Home ledger order. DRIFT (the no-logo example) is only held in the dev "no-logo" wallet. */
export const LEDGER_ORDER: CoinId[] = ['jup', 'bonk', 'usdc', 'samo', 'popcat', 'sol']
export const NOLOGO_LEDGER_ORDER: CoinId[] = ['jup', 'bonk', 'usdc', 'drift', 'popcat', 'sol']

/** Reference request used by the quote ratios above. */
export const REFERENCE_AMOUNT_USDC = 4.5

/** Mint → short id for coins with bundled artwork, so a live BONK looks like the demo BONK. */
export const KNOWN_COIN_IDS: Record<string, CoinId> = Object.fromEntries(
  Object.values(COIN_DEFS)
    .filter((def) => COIN_LOGOS[def.id])
    .map((def) => [def.mint, def.id]),
)
