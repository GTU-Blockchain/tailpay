/**
 * Mock payment backend.
 *
 * Every function here is the seam where a real implementation plugs in:
 * swap quotes (e.g. a Jupiter quote API), wallet signing (Mobile Wallet Adapter),
 * transaction confirmation, and fiat rates (CoinGecko). The UI only depends on
 * these signatures.
 */
import type { RiskLabel, SelectedToken } from '@/src/engine/types'
import { REFERENCE_AMOUNT_USDC, type CoinDef, type CoinId } from '../data/coins'
import { RATES, type FiatCode } from '../data/mock'
import { formatBalance, formatFixed, formatUsd, formatUsdc } from '../lib/format'
import { RISK_TEXT } from '../lib/risk'
import type { PaymentRequest } from '../lib/solanaPay'
import { demoSplitQuote } from './splitQuote'

/** One coin of a split payment. */
export interface SplitQuoteLeg {
  coinId: CoinId
  name: string
  payAmount: number
  payAmountStr: string
  payUsd: number
  payUsdStr: string
  /** Share of the payment, as a whole percentage. */
  percent: number
  riskLevel: RiskLabel
  /** USDC base units this coin pays for, as a string so the state stays serializable. */
  shareBaseUnits: string
  /** Exact quoted integer input amount in base units, when backed by a real Jupiter quote. */
  quotedInputAmountBaseUnits?: string
  token: SelectedToken
}

export interface Quote {
  coinId: CoinId
  name: string
  payAmount: number
  payAmountStr: string
  payUsd: number
  payUsdStr: string
  swapCost: string
  changeUsdc: number
  changeUsdcStr: string
  risk: string
  riskHigh: boolean
  /** The engine's green / yellow / red label. Unset when there is no swap to rate. */
  riskLevel?: RiskLabel
  /** Line shown above the fan on Choose coin. */
  contextLine: string
  /** Risk line in the All coins list. */
  listRisk: string
  twoStep: boolean
  /** The suggested coin: the cheapest one with a real quote. */
  recommended?: boolean
  /** Why this coin is rated the way it is. Always shown on screen (CLAUDE.md). */
  reasons?: string[]
  /** Cost is an estimate (the coin was not quoted); the payment quotes it fresh before signing. */
  estimated?: boolean
  /** Exact quoted integer input amount in base units, when backed by a real Jupiter quote. */
  quotedInputAmountBaseUnits?: string
  /** The ranked token behind a live quote; this is what the payment flow pays with. */
  token?: SelectedToken
  /**
   * Two or three coins pay together, in the order their swaps run. `coinId` is then the one that pays more,
   * `name` is all the names and `payAmountStr` already includes them.
   */
  split?: SplitQuoteLeg[]
  /** The split's first leg is the wallet's own USDC, and the payment is one atomic transaction. */
  topUp?: boolean
}

/** "205,773 BONK", or every coin of a split payment. */
export function spentText(quote: Pick<Quote, 'payAmountStr' | 'name' | 'split'>): string {
  return quote.split ? quote.payAmountStr : quote.payAmountStr + ' ' + quote.name
}

const PRIORITY: CoinId[] = ['usdc', 'bonk', 'drift', 'jup', 'popcat', 'samo']

function roundTo(n: number, decimals: number): number {
  const f = Math.pow(10, decimals)
  return Math.round(n * f) / f
}

/** Builds quotes for every coin the wallet holds enough of, cheapest first; else a two-coin split. */
export function buildQuotes(
  request: PaymentRequest,
  balances: Partial<Record<CoinId, number>>,
  coins: Record<CoinId, CoinDef>,
): Quote[] {
  const ratio = request.amount / REFERENCE_AMOUNT_USDC
  const quotes: Quote[] = []

  for (const coinId of PRIORITY) {
    const def = coins[coinId]
    const held = balances[coinId] ?? 0
    if (!def || !def.spendable || !def.quote || held <= 0) continue

    const payAmount = coinId === 'usdc' ? request.amount : roundTo(def.quote.payAmount * ratio, def.decimals)
    if (payAmount > held) continue
    const payUsd = coinId === 'usdc' ? request.amount : roundTo(def.quote.payUsd * ratio, 2)
    const changeUsdc = coinId === 'usdc' ? 0 : roundTo(def.quote.changeUsdc * ratio, 2)

    quotes.push({
      coinId,
      name: def.name,
      payAmount,
      payAmountStr: coinId === 'usdc' ? formatFixed(payAmount, 2) : formatBalance(def, payAmount),
      payUsd,
      payUsdStr: formatUsd(payUsd),
      swapCost: formatUsd(roundTo(def.quote.swapCostUsd * ratio, 2)),
      changeUsdc,
      changeUsdcStr: formatUsdc(changeUsdc),
      risk: def.riskLevel ? RISK_TEXT[def.riskLevel] : (def.risk ?? ''),
      riskHigh: def.riskLevel !== undefined && def.riskLevel !== 'green',
      riskLevel: def.riskLevel,
      contextLine: '',
      listRisk: def.riskLevel ? RISK_TEXT[def.riskLevel] : (def.risk ?? ''),
      twoStep: def.twoStep === true,
      reasons: def.riskReasons && [
        `Swap costs ${formatUsd(roundTo(def.quote.swapCostUsd * ratio, 2))} for this payment`,
        ...def.riskReasons,
      ],
    })
  }

  if (!quotes.length) {
    const split = demoSplitQuote(request.amount, balances, coins)
    return split ? [split] : []
  }

  quotes.sort((a, b) => a.payUsd - b.payUsd || PRIORITY.indexOf(a.coinId) - PRIORITY.indexOf(b.coinId))

  const cheapestSwap = quotes.find((q) => q.coinId !== 'usdc' && !q.twoStep)
  for (const q of quotes) {
    if (q.coinId === 'usdc') q.contextLine = 'Direct payment, no swap'
    else if (q.twoStep) q.contextLine = 'This coin needs two steps'
    else if (q === cheapestSwap) {
      q.recommended = true
      q.contextLine = 'Cheapest coin to swap'
      q.listRisk = q.risk + ', cheapest to swap'
    } else q.contextLine = 'Swap to ' + formatUsdc(request.amount)
  }
  return quotes
}

/** Streams quotes in one at a time, like a real quote fan-out would. */
export function streamQuotes(
  request: PaymentRequest,
  balances: Partial<Record<CoinId, number>>,
  coins: Record<CoinId, CoinDef>,
  onProgress: (arrived: number, total: number) => void,
  onDone: (quotes: Quote[]) => void,
  stepMs = 420,
): () => void {
  const quotes = buildQuotes(request, balances, coins)
  const total = Math.max(quotes.length, 1)
  const timers: ReturnType<typeof setTimeout>[] = []
  for (let i = 1; i <= quotes.length; i++) {
    timers.push(setTimeout(() => onProgress(i, total), i * stepMs))
  }
  timers.push(setTimeout(() => onDone(quotes), (quotes.length + 1) * stepMs))
  return () => timers.forEach(clearTimeout)
}

export type PaymentOutcome = 'paid' | 'failed' | 'unknown'
/** `preparing`: quoting and checking the transaction before the wallet opens (live only). */
export type SendPhase = 'preparing' | 'wallet' | 'confirming'

/** Simulates "approve in wallet" then on-chain confirmation. */
export function submitPayment(
  _quote: Quote,
  _request: PaymentRequest,
  onPhase: (phase: SendPhase) => void,
): { promise: Promise<PaymentOutcome>; cancel: () => void } {
  let cancelled = false
  const timers: ReturnType<typeof setTimeout>[] = []
  const promise = new Promise<PaymentOutcome>((resolve) => {
    onPhase('wallet')
    timers.push(
      setTimeout(() => {
        if (cancelled) return
        onPhase('confirming')
        timers.push(setTimeout(() => !cancelled && resolve('paid'), 1300))
      }, 1100),
    )
  })
  return {
    promise,
    cancel: () => {
      cancelled = true
      timers.forEach(clearTimeout)
    },
  }
}

export async function fetchRate(code: FiatCode): Promise<{ perUsdc: number; rateText: string }> {
  return RATES[code]
}

export function solscanTxUrl(signature?: string): string {
  return signature ? 'https://solscan.io/tx/' + signature : 'https://solscan.io'
}
