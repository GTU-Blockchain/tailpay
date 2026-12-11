/**
 * Runs a real payment for tailpay's Sending screen through the shared payment flow
 * (`executeConfirmPayment` / `executeTwoTxFallbackPayment`) and maps its stages and
 * results onto tailpay's screens. The payment code itself is not changed here.
 */
import { getLiveTokenMetadata } from '@/src/engine/selectedToken'
import {
  executeConfirmPayment,
  executeTwoTxFallbackPayment,
  PaymentFlowAbortedError,
  resolveUsdcPaymentRequest,
  type ConfirmPaymentStage,
  type ExecuteConfirmPaymentParams,
} from '@/src/payment/confirmFlow'
import { assertWithinLiveUsdcCap, resolveMaxLiveUsdcCap } from '@/src/payment/paymentFlow'
import { executeSplitPayment } from '@/src/payment/splitFlow'
import { executeUsdcPayment } from '@/src/payment/usdcFlow'
import { TwoTxFallbackRequiredError, type PaymentExecutionResult, type TokenPaymentQuote } from '@/src/payment/types'
import { formatBalance, formatUsdc, type BalanceFormat } from '../lib/format'
import type { PaymentRequest } from '../lib/solanaPay'
import type { Quote, SendPhase, SplitQuoteLeg } from './payments'

/** The live payment cap (EXPO_PUBLIC_MAX_LIVE_USDC), or null when it is set wrong. Practice has no cap. */
export function liveCapUsdc(): string | null {
  try {
    return resolveMaxLiveUsdcCap().capUsdc
  } catch {
    return null
  }
}

/** True when a real (not practice) payment of this request would break the live cap, or the cap is set wrong. */
export function exceedsLiveCap(request: PaymentRequest): boolean {
  if (!request.transfer) return false
  try {
    assertWithinLiveUsdcCap(resolveUsdcPaymentRequest(request.transfer).transferAmountBaseUnits)
    return false
  } catch {
    return true
  }
}

export function phaseForStage(stage: ConfirmPaymentStage): SendPhase {
  if (stage === 'quoting' || stage === 'checking') return 'preparing'
  if (stage === 'signing') return 'wallet'
  return 'confirming'
}

export type LivePaymentOutcome =
  | { kind: 'done'; result: PaymentExecutionResult }
  | { kind: 'twoTx'; reason: string; lastQuote?: TokenPaymentQuote }
  | { kind: 'failed'; message: string }
  | { kind: 'aborted' }

export interface RunLivePaymentParams extends Omit<
  ExecuteConfirmPaymentParams,
  'request' | 'selectedTokenMint' | 'tokenMetadata'
> {
  request: PaymentRequest
  quote: Quote
  /** The user confirmed the non-atomic two-step fallback for this coin. */
  twoStep?: { lastQuote?: TokenPaymentQuote } | null
}

async function runUsdc(pay: () => Promise<PaymentExecutionResult>): Promise<LivePaymentOutcome> {
  try {
    return { kind: 'done', result: await pay() }
  } catch (error) {
    if (error instanceof PaymentFlowAbortedError) return { kind: 'aborted' }
    return { kind: 'failed', message: error instanceof Error ? error.message : 'Payment failed' }
  }
}

export async function runLivePayment(params: RunLivePaymentParams): Promise<LivePaymentOutcome> {
  const { request, quote, twoStep, ...rest } = params
  if (!request.transfer || !(quote.token || quote.split)) {
    return { kind: 'failed', message: 'This payment is missing its request or coin. Scan the code again.' }
  }
  // The wallet's own USDC: alone, or with one coin swapped for the rest. Either way one transaction.
  if (quote.coinId === 'usdc' && !quote.split) {
    return runUsdc(() => executeUsdcPayment({ ...rest, request: request.transfer! }))
  }
  if (quote.topUp && quote.split) {
    const coin = quote.split[1]
    return runUsdc(() =>
      executeUsdcPayment({
        ...rest,
        request: request.transfer!,
        topUp: {
          mint: coin.token.mint,
          shareBaseUnits: BigInt(coin.shareBaseUnits),
          tokenMetadata: getLiveTokenMetadata(coin.token),
        },
      }),
    )
  }
  if (quote.split) {
    const legs = quote.split.map((leg) => ({
      mint: leg.token.mint,
      shareBaseUnits: BigInt(leg.shareBaseUnits),
      tokenMetadata: getLiveTokenMetadata(leg.token),
    }))
    try {
      const result = await executeSplitPayment({ ...rest, legs, request: request.transfer })
      return { kind: 'done', result }
    } catch (error) {
      if (error instanceof PaymentFlowAbortedError) return { kind: 'aborted' }
      return { kind: 'failed', message: error instanceof Error ? error.message : 'Payment failed' }
    }
  }
  if (!quote.token) return { kind: 'failed', message: 'This payment is missing its coin. Scan the code again.' }
  const flow: ExecuteConfirmPaymentParams = {
    ...rest,
    request: request.transfer,
    selectedTokenMint: quote.token.mint,
    tokenMetadata: getLiveTokenMetadata(quote.token),
  }
  try {
    const result = twoStep
      ? await executeTwoTxFallbackPayment({ ...flow, initialQuote: twoStep.lastQuote })
      : await executeConfirmPayment(flow)
    return { kind: 'done', result }
  } catch (error) {
    if (error instanceof PaymentFlowAbortedError) return { kind: 'aborted' }
    if (!twoStep && error instanceof TwoTxFallbackRequiredError) {
      return { kind: 'twoTx', reason: error.message, lastQuote: error.lastQuote }
    }
    return { kind: 'failed', message: error instanceof Error ? error.message : 'Payment failed' }
  }
}

export type ResultRoute = 'PracticeResult' | 'Paid' | 'Failed' | 'Unknown'

export function routeForResult(result: PaymentExecutionResult): ResultRoute {
  if (result.simulated) return 'PracticeResult'
  if (result.status === 'confirmed') return 'Paid'
  if (result.status === 'failed') return 'Failed'
  return 'Unknown'
}

/** Text for Failed: the flow's own message, plus what happened to the money in a two-step payment. */
export function failureText(result: PaymentExecutionResult | null, error: string | null): string | null {
  if (result?.twoTxFallback?.userKeepsUsdc) {
    return result.split
      ? 'Some of your coins were swapped to USDC, but the shop wasn’t paid. The USDC stays in your wallet, and the coins that weren’t swapped were not spent.'
      : 'Your coin was swapped to USDC, but the shop wasn’t paid. The USDC stays in your wallet.'
  }
  return result?.errorMessage ?? error
}

function parseUi(value: string | null | undefined): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * The coins of a split that were (or, in practice, would be) spent, with the amounts the payment
 * worked out, not the Choose screen's quote. A split that stopped early lists only what it reached.
 */
export function splitSpentText(
  quote: Quote,
  result: PaymentExecutionResult | null,
  formatOf: (leg: SplitQuoteLeg) => BalanceFormat,
): string {
  if (!quote.split || !result?.split) return quote.payAmountStr
  return result.split.legs
    .flatMap((spent) => {
      const leg = quote.split!.find((l) => l.token.mint === spent.mint)
      const amount = parseUi(spent.spentUi)
      return leg && amount !== null ? [formatBalance(formatOf(leg), amount) + ' ' + leg.name] : []
    })
    .join(' + ')
}

/** The quote with what the payment really spent and gave back, for the activity list and balances. */
export function settleQuote(
  quote: Quote,
  result: PaymentExecutionResult,
  coin: BalanceFormat,
  formatOf: (leg: SplitQuoteLeg) => BalanceFormat = () => coin,
): Quote {
  if (quote.split) {
    const split = quote.split.map((leg): SplitQuoteLeg => {
      const spent = parseUi(result.split?.legs.find((l) => l.mint === leg.token.mint)?.spentUi) ?? leg.payAmount
      return {
        ...leg,
        payAmount: spent,
        payAmountStr: formatBalance(formatOf(leg), spent),
        payUsd: leg.payAmount > 0 ? leg.payUsd * (spent / leg.payAmount) : leg.payUsd,
      }
    })
    const change = parseUi(result.actualChangeUsdc) ?? parseUi(result.estimatedChangeUsdc) ?? quote.changeUsdc
    return {
      ...quote,
      changeUsdc: change,
      changeUsdcStr: formatUsdc(change),
      payAmountStr: split.map((l) => l.payAmountStr + ' ' + l.name).join(' + '),
      payUsd: split.reduce((sum, l) => sum + l.payUsd, 0),
      split,
    }
  }
  const spent = parseUi(result.actualInputSpentUi) ?? parseUi(result.estimatedInputSpentUi) ?? quote.payAmount
  const change = parseUi(result.actualChangeUsdc) ?? parseUi(result.estimatedChangeUsdc) ?? quote.changeUsdc
  const payUsd = quote.payAmount > 0 ? quote.payUsd * (spent / quote.payAmount) : quote.payUsd
  return {
    ...quote,
    payAmount: spent,
    payAmountStr: formatBalance(coin, spent),
    payUsd,
    changeUsdc: change,
    changeUsdcStr: formatUsdc(change),
  }
}
