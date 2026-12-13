import React, { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react'
import { COIN_DEFS, LEDGER_ORDER, NOLOGO_LEDGER_ORDER, type CoinDef, type CoinId } from '../data/coins'
import { DEFAULT_ACTIVITY, WALLET_ADDR_FULL, type ActivityItem, type FiatCode } from '../data/mock'
import { formatUsdc } from '../lib/format'
import type { PaymentRequest } from '../lib/solanaPay'
import type { PaymentExecutionResult, TokenPaymentQuote } from '@/src/payment/types'
import { activityLabels, mergeActivity } from '../services/activityLog'
import type { LiveWallet } from '../services/liveWallet'
import { spentText, type Quote } from '../services/payments'

export type Appearance = 'system' | 'light' | 'dark'
export type WalletVariant = 'standard' | 'large' | 'nologo' | 'empty'
type CoinMap = Record<CoinId, number>
/** Where the wallet shown in tailpay comes from: the built-in demo wallet or the connected wallet. */
export type WalletSource = 'demo' | 'live'
export type WalletStatus = 'loading' | 'ready' | 'error'

export interface ReceiptLeg {
  coinId: CoinId
  fromBalance: number
  toBalance: number
  fromUsd: number
  toUsd: number
}

export interface Receipt {
  coinId: CoinId
  merchant: string
  recipientShort: string
  amountUsdc: number
  paidAmountStr: string
  changeUsdcStr: string
  hasChange: boolean
  twoStep: boolean
  fromBalance: number
  toBalance: number
  fromUsd: number
  toUsd: number
  /** For split payments, every coin spent with its before/after balance. */
  split?: ReceiptLeg[]
}

/** The live payment in progress or just finished. */
export interface PaymentRun {
  signature: string | null
  solscanUrl: string | null
  result: PaymentExecutionResult | null
  /** Why the payment stopped before it could finish (shown on Failed). */
  error: string | null
  /** The coin's swap can't fit in one transaction with the payment: offer the two-step fallback. */
  twoTx: { coinId: CoinId; reason: string; lastQuote?: TokenPaymentQuote } | null
}

export const NO_PAYMENT: PaymentRun = { signature: null, solscanUrl: null, result: null, error: null, twoTx: null }

export interface HomeRoll {
  coinId: CoinId | null
  fromTotal: number
  toTotal: number
  fromBalance?: number
  toBalance?: number
  fromUsd?: number
  toUsd?: number
  usdcChanged: boolean
  fromUsdc?: number
  toUsdc?: number
}

export interface AppState {
  connected: boolean
  walletVariant: WalletVariant
  walletSource: WalletSource
  walletStatus: WalletStatus
  walletError: string | null
  walletAddress: string
  /** Every coin tailpay knows about, by id. */
  coins: Record<CoinId, CoinDef>
  /** Home ledger order. */
  ledgerOrder: CoinId[]
  balances: CoinMap
  usds: CoinMap
  activity: ActivityItem[]
  lastPaymentText: string
  appearance: Appearance
  request: PaymentRequest | null
  quotes: Quote[]
  selectedCoin: CoinId
  lastReceipt: Receipt | null
  payment: PaymentRun
  pendingHomeRoll: HomeRoll | null
  fiatCurrency: FiatCode
  fiatInput: string
}

type WalletFields = Pick<
  AppState,
  'walletSource' | 'walletStatus' | 'walletError' | 'walletAddress' | 'coins' | 'ledgerOrder' | 'balances' | 'usds'
>

function walletFor(variant: WalletVariant): WalletFields {
  const balances = {} as CoinMap
  const usds = {} as CoinMap
  Object.keys(COIN_DEFS).forEach((k) => {
    balances[k] = variant === 'empty' ? 0 : COIN_DEFS[k].balance
    usds[k] = variant === 'empty' ? 0 : COIN_DEFS[k].usd
  })
  if (variant === 'large') {
    balances.bonk = 1284500000
    usds.bonk = 12369.92
    balances.usdc = 23.62
    usds.usdc = 23.62
  }
  if (variant !== 'nologo') {
    balances.drift = 0
    usds.drift = 0
  }
  return {
    walletSource: 'demo',
    walletStatus: 'ready',
    walletError: null,
    walletAddress: WALLET_ADDR_FULL,
    coins: COIN_DEFS,
    ledgerOrder: variant === 'nologo' ? NOLOGO_LEDGER_ORDER : LEDGER_ORDER,
    balances,
    usds,
  }
}

/** A connected wallet whose balances have not loaded yet. */
function liveWalletPending(address = ''): WalletFields {
  return {
    walletSource: 'live',
    walletStatus: 'loading',
    walletError: null,
    walletAddress: address,
    coins: {},
    ledgerOrder: [],
    balances: {},
    usds: {},
  }
}

export function totalUsd(state: Pick<AppState, 'usds' | 'ledgerOrder'>, usds: CoinMap = state.usds): number {
  let sum = 0
  state.ledgerOrder.forEach((k) => {
    sum += usds[k] || 0
  })
  return Number(sum.toFixed(2))
}

export function isWalletEmpty(state: AppState): boolean {
  return state.ledgerOrder.every((k) => (state.balances[k] || 0) <= 0)
}

/** A coin tailpay can show even when it is not in the wallet (e.g. after it was spent to zero). */
function unknownCoin(id: CoinId): CoinDef {
  return {
    id,
    mint: id,
    name: id.length > 12 ? id.slice(0, 4) + '…' + id.slice(-4) : id,
    balance: 0,
    usd: 0,
    priceUsd: null,
    decimals: 2,
    trimTrailing: true,
    spendable: false,
    noLogo: true,
    imgScale: 1,
    artOpacity: 1,
    priceStr: '—',
    change24h: '—',
    liquidityText: 'No market data for this coin.',
  }
}

/** Looks up a coin: the wallet's coins first, then the demo coins (used for artwork). */
export function coinOf(state: Pick<AppState, 'coins'>, id: CoinId): CoinDef {
  return state.coins[id] ?? COIN_DEFS[id] ?? unknownCoin(id)
}

export const initialState: AppState = {
  connected: false,
  walletVariant: 'standard',
  ...walletFor('standard'),
  activity: DEFAULT_ACTIVITY,
  lastPaymentText: 'Kronotrop Coffee, yesterday',
  appearance: 'system',
  request: null,
  quotes: [],
  selectedCoin: 'bonk',
  lastReceipt: null,
  payment: NO_PAYMENT,
  pendingHomeRoll: null,
  fiatCurrency: 'TRY',
  fiatInput: '250.00',
}

type Action =
  | { type: 'connect' }
  | { type: 'disconnect' }
  | { type: 'setAppearance'; appearance: Appearance }
  | { type: 'setLiveAddress'; address: string }
  | { type: 'loadLiveWallet'; wallet: LiveWallet }
  | { type: 'walletError'; message: string }
  | { type: 'setRequest'; request: PaymentRequest }
  | { type: 'setQuotes'; quotes: Quote[] }
  | { type: 'selectCoin'; coinId: CoinId }
  | { type: 'completePayment'; quote: Quote; signature?: string; twoStep?: boolean }
  | { type: 'restoreActivity'; address: string; activity: ActivityItem[] }
  | { type: 'paymentStarted' }
  | { type: 'paymentSubmitted'; signature: string; solscanUrl: string }
  | { type: 'paymentFinished'; result: PaymentExecutionResult }
  | { type: 'paymentFailed'; message: string }
  | { type: 'twoTxRequired'; coinId: CoinId; reason: string; lastQuote?: TokenPaymentQuote }
  | { type: 'receivePayment'; usdc: number; from: string; signature?: string; at?: number }
  | { type: 'clearHomeRoll' }
  | { type: 'setFiat'; currency?: FiatCode; input?: string }
  | { type: 'loadWalletVariant'; variant: WalletVariant }

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'connect':
      return { ...state, connected: true }
    case 'disconnect':
      return state.walletSource === 'live'
        ? { ...initialState, ...liveInitialState(), appearance: state.appearance }
        : { ...initialState, appearance: state.appearance }
    case 'setAppearance':
      return { ...state, appearance: action.appearance }
    case 'setLiveAddress':
      // A different wallet: drop everything that belonged to the previous one.
      if (state.walletSource === 'live' && state.walletAddress === action.address) return state
      return { ...state, ...liveWalletPending(action.address), activity: [], lastPaymentText: 'No payments yet' }
    case 'loadLiveWallet':
      if (action.wallet.address !== state.walletAddress) return state
      return {
        ...state,
        walletStatus: 'ready',
        walletError: null,
        coins: action.wallet.coins,
        ledgerOrder: action.wallet.order,
        balances: action.wallet.balances,
        usds: action.wallet.usds,
      }
    case 'walletError':
      return { ...state, walletStatus: 'error', walletError: action.message }
    case 'setRequest':
      return { ...state, request: action.request, quotes: [], payment: NO_PAYMENT }
    case 'setQuotes': {
      // New quotes are a new payment: start on the suggested coin, not the last one paid with.
      const preferred = action.quotes.find((q) => q.recommended) ?? action.quotes[0]
      return {
        ...state,
        quotes: action.quotes,
        selectedCoin: preferred?.coinId ?? state.selectedCoin,
      }
    }
    case 'selectCoin':
      return action.coinId === state.selectedCoin
        ? state
        : { ...state, selectedCoin: action.coinId, payment: NO_PAYMENT }
    case 'restoreActivity': {
      if (action.address !== state.walletAddress) return state
      const activity = mergeActivity(state.activity, action.activity)
      const last = activity.find((a) => a.type === 'paid')
      return {
        ...state,
        activity,
        lastPaymentText: last ? last.title + ', ' + last.timeShort : 'No payments yet',
      }
    }
    case 'paymentStarted':
      return { ...state, payment: { ...NO_PAYMENT, twoTx: state.payment.twoTx } }
    case 'paymentSubmitted':
      return { ...state, payment: { ...state.payment, signature: action.signature, solscanUrl: action.solscanUrl } }
    case 'paymentFinished':
      return {
        ...state,
        payment: {
          ...state.payment,
          result: action.result,
          signature: action.result.signature ?? state.payment.signature,
          solscanUrl: action.result.solscanUrl ?? state.payment.solscanUrl,
        },
      }
    case 'paymentFailed':
      return { ...state, payment: { ...state.payment, error: action.message } }
    case 'twoTxRequired':
      return {
        ...state,
        payment: {
          ...NO_PAYMENT,
          twoTx: { coinId: action.coinId, reason: action.reason, lastQuote: action.lastQuote },
        },
      }
    case 'completePayment': {
      const q = action.quote
      const req = state.request
      if (!req) return state
      const balances = { ...state.balances }
      const usds = { ...state.usds }
      const oldTotal = totalUsd(state)
      const oldBal = balances[q.coinId] ?? 0
      const oldUsd = usds[q.coinId] ?? 0
      const oldUsdc = balances.usdc ?? 0
      const splitBefore = q.split?.map((leg) => ({
        coinId: leg.coinId,
        fromBalance: balances[leg.coinId] ?? 0,
        fromUsd: usds[leg.coinId] ?? 0,
      }))
      // A split spends two or three coins; deduct every leg before recording the new balances.
      for (const spent of q.split ?? [q]) {
        const decimals = coinOf(state, spent.coinId).decimals
        balances[spent.coinId] = Math.max(
          0,
          Number(((balances[spent.coinId] ?? 0) - spent.payAmount).toFixed(decimals)),
        )
        usds[spent.coinId] = Math.max(0, Number(((usds[spent.coinId] ?? 0) - spent.payUsd).toFixed(2)))
      }
      let usdcChanged = false
      if (q.changeUsdc > 0 && (q.coinId !== 'usdc' || q.split)) {
        balances.usdc = Number(((balances.usdc ?? 0) + q.changeUsdc).toFixed(2))
        usds.usdc = balances.usdc
        usdcChanged = true
      }
      const newBal = balances[q.coinId] ?? 0
      const newUsd = usds[q.coinId] ?? 0
      const receiptSplit: ReceiptLeg[] | undefined = splitBefore?.map((leg) => ({
        ...leg,
        toBalance: balances[leg.coinId] ?? 0,
        toUsd: usds[leg.coinId] ?? 0,
      }))
      const next = { ...state, balances, usds }
      const amountStr = formatUsdc(req.amount)
      const item: ActivityItem = {
        id: 'p-' + Date.now(),
        at: Date.now(),
        signature: action.signature,
        day: 'Today',
        type: 'paid',
        title: req.label,
        address: req.recipientShort,
        coinId: q.coinId,
        amountUsdc: req.amount,
        amountDisplay: '-' + amountStr,
        subline: 'Paid with ' + q.name,
        coinSpent: spentText(q),
        swapCost: q.swapCost,
        changeBack: q.changeUsdc > 0 ? q.changeUsdcStr : 'None',
        timeShort: 'Just now',
        timeFull: 'Today, just now',
      }
      return {
        ...next,
        activity: [item, ...state.activity],
        lastPaymentText: req.label + ', just now',
        pendingHomeRoll: {
          coinId: q.coinId,
          fromTotal: oldTotal,
          toTotal: totalUsd(next),
          fromBalance: oldBal,
          toBalance: newBal,
          fromUsd: oldUsd,
          toUsd: newUsd,
          usdcChanged,
          fromUsdc: oldUsdc,
          toUsdc: balances.usdc ?? 0,
        },
        lastReceipt: {
          coinId: q.coinId,
          merchant: req.label,
          recipientShort: req.recipientShort,
          amountUsdc: req.amount,
          paidAmountStr: spentText(q),
          changeUsdcStr: q.changeUsdcStr,
          hasChange: q.changeUsdc > 0,
          twoStep: action.twoStep ?? q.twoStep,
          fromBalance: oldBal,
          toBalance: newBal,
          fromUsd: oldUsd,
          toUsd: newUsd,
          split: receiptSplit,
        },
      }
    }
    case 'receivePayment': {
      // The same incoming payment is recorded once.
      if (action.signature && state.activity.some((a) => a.signature === action.signature)) return state
      const at = action.at ?? Date.now()
      const balances = { ...state.balances }
      const usds = { ...state.usds }
      const oldTotal = totalUsd(state)
      const oldU = balances.usdc ?? 0
      balances.usdc = Number((oldU + action.usdc).toFixed(2))
      usds.usdc = balances.usdc
      const next = { ...state, balances, usds }
      const amt = action.usdc.toFixed(2)
      return {
        ...next,
        lastPaymentText: 'Payment received, just now',
        activity: [
          {
            id: 'r-' + (action.signature ?? Date.now()),
            at,
            signature: action.signature,
            ...activityLabels(at, Date.now()),
            type: 'received',
            title: 'Payment received',
            address: action.from,
            coinId: 'usdc',
            amountUsdc: action.usdc,
            amountDisplay: '+' + amt + ' USDC',
            subline: 'From ' + action.from,
            coinSpent: amt + ' USDC',
            swapCost: '$0.00',
            changeBack: 'None',
          },
          ...state.activity,
        ],
        pendingHomeRoll: {
          coinId: null,
          fromTotal: oldTotal,
          toTotal: totalUsd(next),
          usdcChanged: true,
          fromUsdc: oldU,
          toUsdc: balances.usdc,
        },
      }
    }
    case 'clearHomeRoll':
      return { ...state, pendingHomeRoll: null }
    case 'setFiat':
      return {
        ...state,
        fiatCurrency: action.currency ?? state.fiatCurrency,
        fiatInput: action.input ?? state.fiatInput,
      }
    case 'loadWalletVariant':
      return {
        ...state,
        walletVariant: action.variant,
        ...walletFor(action.variant),
        activity: action.variant === 'empty' ? [] : DEFAULT_ACTIVITY,
        pendingHomeRoll: null,
      }
    default:
      return state
  }
}

interface Ctx {
  state: AppState
  dispatch: React.Dispatch<Action>
}

/** Starting state when tailpay shows the connected wallet instead of the demo wallet. */
export function liveInitialState(): Partial<AppState> {
  return { ...liveWalletPending(), activity: [], lastPaymentText: 'No payments yet' }
}

const AppStateContext = createContext<Ctx | null>(null)

export function AppStateProvider({ children, initial }: { children: ReactNode; initial?: Partial<AppState> }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, ...initial })
  const value = useMemo(() => ({ state, dispatch }), [state])
  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useAppState(): Ctx {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider')
  return ctx
}

/** The quote for the selected coin, if any. */
export function useSelectedQuote(): Quote | undefined {
  const { state } = useAppState()
  return state.quotes.find((q) => q.coinId === state.selectedCoin) ?? state.quotes[0]
}

/** USDC equivalent of the typed fiat amount on the Request screen. */
export function requestUsdc(input: string, perUsdc: number): number {
  const n = parseFloat(input)
  if (!isFinite(n) || n <= 0) return 0
  return Number((n / perUsdc).toFixed(2))
}
