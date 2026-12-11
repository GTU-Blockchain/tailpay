import React, { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react'
import { COIN_DEFS, LEDGER_ORDER, NOLOGO_LEDGER_ORDER, type CoinId } from '../data/coins'
import { DEFAULT_ACTIVITY, type ActivityItem, type FiatCode } from '../data/mock'
import { formatUsdc } from '../lib/format'
import type { PaymentRequest } from '../lib/solanaPay'
import type { Quote } from '../services/payments'

export type Appearance = 'system' | 'light' | 'dark'
export type WalletVariant = 'standard' | 'large' | 'nologo' | 'empty'
type CoinMap = Record<CoinId, number>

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
}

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
  balances: CoinMap
  usds: CoinMap
  activity: ActivityItem[]
  lastPaymentText: string
  practiceMode: boolean
  appearance: Appearance
  request: PaymentRequest | null
  quotes: Quote[]
  selectedCoin: CoinId
  lastReceipt: Receipt | null
  pendingHomeRoll: HomeRoll | null
  fiatCurrency: FiatCode
  fiatInput: string
}

function walletFor(variant: WalletVariant): { balances: CoinMap; usds: CoinMap } {
  const balances = {} as CoinMap
  const usds = {} as CoinMap
  ;(Object.keys(COIN_DEFS) as CoinId[]).forEach((k) => {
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
  return { balances, usds }
}

export function ledgerOrderFor(variant: WalletVariant): CoinId[] {
  return variant === 'nologo' ? NOLOGO_LEDGER_ORDER : LEDGER_ORDER
}

export function totalUsd(state: Pick<AppState, 'usds' | 'walletVariant'>, usds: CoinMap = state.usds): number {
  let sum = 0
  ledgerOrderFor(state.walletVariant).forEach((k) => {
    sum += usds[k] || 0
  })
  return Number(sum.toFixed(2))
}

export function isWalletEmpty(state: AppState): boolean {
  return ledgerOrderFor(state.walletVariant).every((k) => (state.balances[k] || 0) <= 0)
}

const initialState: AppState = {
  connected: false,
  walletVariant: 'standard',
  ...walletFor('standard'),
  activity: DEFAULT_ACTIVITY,
  lastPaymentText: 'Kronotrop Coffee, yesterday, 4.50 USDC',
  practiceMode: false,
  appearance: 'system',
  request: null,
  quotes: [],
  selectedCoin: 'bonk',
  lastReceipt: null,
  pendingHomeRoll: null,
  fiatCurrency: 'TRY',
  fiatInput: '250.00',
}

type Action =
  | { type: 'connect' }
  | { type: 'disconnect' }
  | { type: 'setAppearance'; appearance: Appearance }
  | { type: 'togglePractice' }
  | { type: 'setPractice'; on: boolean }
  | { type: 'setRequest'; request: PaymentRequest }
  | { type: 'setQuotes'; quotes: Quote[] }
  | { type: 'selectCoin'; coinId: CoinId }
  | { type: 'completePayment'; quote: Quote }
  | { type: 'receivePayment'; usdc: number; from: string }
  | { type: 'clearHomeRoll' }
  | { type: 'setFiat'; currency?: FiatCode; input?: string }
  | { type: 'loadWalletVariant'; variant: WalletVariant }

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'connect':
      return { ...state, connected: true }
    case 'disconnect':
      return { ...initialState, appearance: state.appearance }
    case 'setAppearance':
      return { ...state, appearance: action.appearance }
    case 'togglePractice':
      return { ...state, practiceMode: !state.practiceMode }
    case 'setPractice':
      return { ...state, practiceMode: action.on }
    case 'setRequest':
      return { ...state, request: action.request, quotes: [] }
    case 'setQuotes': {
      const keep = action.quotes.some((q) => q.coinId === state.selectedCoin)
      const preferred = action.quotes.find((q) => q.coinId === 'bonk') ?? action.quotes[0]
      return {
        ...state,
        quotes: action.quotes,
        selectedCoin: keep ? state.selectedCoin : (preferred?.coinId ?? state.selectedCoin),
      }
    }
    case 'selectCoin':
      return { ...state, selectedCoin: action.coinId }
    case 'completePayment': {
      const q = action.quote
      const req = state.request
      if (!req) return state
      const def = COIN_DEFS[q.coinId]
      const balances = { ...state.balances }
      const usds = { ...state.usds }
      const oldTotal = totalUsd(state)
      const oldBal = balances[q.coinId]
      const oldUsd = usds[q.coinId]
      const oldUsdc = balances.usdc
      const newBal = Math.max(0, Number((oldBal - q.payAmount).toFixed(def.decimals)))
      const newUsd = Math.max(0, Number((oldUsd - q.payUsd).toFixed(2)))
      balances[q.coinId] = newBal
      usds[q.coinId] = newUsd
      let usdcChanged = false
      if (q.changeUsdc > 0 && q.coinId !== 'usdc') {
        balances.usdc = Number((balances.usdc + q.changeUsdc).toFixed(2))
        usds.usdc = balances.usdc
        usdcChanged = true
      }
      const next = { ...state, balances, usds }
      const amountStr = formatUsdc(req.amount)
      const item: ActivityItem = {
        id: 'p-' + Date.now(),
        day: 'Today',
        type: 'paid',
        title: req.label,
        address: req.recipientShort,
        coinId: q.coinId,
        amountUsdc: req.amount,
        amountDisplay: '-' + amountStr,
        subline: 'Paid with ' + q.name,
        coinSpent: q.payAmountStr + ' ' + q.name,
        swapCost: q.swapCost,
        changeBack: q.changeUsdc > 0 ? q.changeUsdcStr : 'None',
        timeShort: 'Just now',
        timeFull: 'Today, just now',
      }
      return {
        ...next,
        activity: [item, ...state.activity],
        lastPaymentText: req.label + ', just now, ' + amountStr,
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
          toUsdc: balances.usdc,
        },
        lastReceipt: {
          coinId: q.coinId,
          merchant: req.label,
          recipientShort: req.recipientShort,
          amountUsdc: req.amount,
          paidAmountStr: q.payAmountStr + ' ' + q.name,
          changeUsdcStr: q.changeUsdcStr,
          hasChange: q.changeUsdc > 0,
          twoStep: q.twoStep,
          fromBalance: oldBal,
          toBalance: newBal,
          fromUsd: oldUsd,
          toUsd: newUsd,
        },
      }
    }
    case 'receivePayment': {
      const balances = { ...state.balances }
      const usds = { ...state.usds }
      const oldTotal = totalUsd(state)
      const oldU = balances.usdc
      balances.usdc = Number((oldU + action.usdc).toFixed(2))
      usds.usdc = balances.usdc
      const next = { ...state, balances, usds }
      const amt = action.usdc.toFixed(2)
      return {
        ...next,
        lastPaymentText: 'Received ' + amt + ' USDC, just now',
        activity: [
          {
            id: 'r-' + Date.now(),
            day: 'Today',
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
            timeShort: 'Just now',
            timeFull: 'Today, just now',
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
