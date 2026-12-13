/**
 * Real quotes for tailpay's Choose screen, from the app's own engine:
 * fresh wallet data → top candidates → Jupiter `/build` quotes → `rankTokens`. Paying from the wallet's
 * USDC when it has enough; when no single coin can pay, the USDC plus one coin (`fetchUsdcTopUpQuote`),
 * else two or three coins (`fetchSplitQuote`).
 * See docs/TECHNICAL.md "Payment cost calculation".
 */
import type { ProxyClient } from '@/src/api/proxyClient'
import { USDC_MINT } from '@/src/engine/constants'
import { fetchJupiterCosts, selectQuoteCandidates } from '@/src/engine/jupiterCosts'
import { fetchLiveWalletData } from '@/src/engine/liveHoldings'
import { rankTokens } from '@/src/engine/rankTokens'
import {
  fetchSplitQuote,
  fetchUsdcTopUpQuote,
  safeFloatToNonNegativeBigInt,
  type SplitPlan,
} from '@/src/engine/splitPlan'
import { USDC_DECIMALS } from '@/src/payment/types'
import { toSelectedToken } from '@/src/engine/selectedToken'
import type { JupiterCostResult, TokenScore } from '@/src/engine/types'
import { resolveUsdcPaymentRequest } from '@/src/payment/confirmFlow'
import { KNOWN_COIN_IDS, type CoinDef, type CoinId } from '../data/coins'
import { formatBalance, formatUsd, formatUsdc } from '../lib/format'
import { RISK_TEXT } from '../lib/risk'
import type { PaymentRequest } from '../lib/solanaPay'
import type { Quote } from './payments'
import { quoteFromSplit } from './splitQuote'

/** tailpay's id for a mint: the short id for coins with bundled artwork, else the mint. */
export function coinIdForMint(mint: string): CoinId {
  return KNOWN_COIN_IDS[mint] ?? mint
}

function round(n: number, decimals: number): number {
  const f = Math.pow(10, decimals)
  return Math.round(n * f) / f
}

/**
 * Turns ranked tokens into tailpay quotes. Locked tokens and tokens with no cost are left out:
 * they can't pay. Order stays the engine's: real quotes by net cost first, then estimates.
 */
export function quotesFromRanking(
  ranked: TokenScore[],
  costs: Record<string, JupiterCostResult>,
  coins: Record<CoinId, CoinDef>,
  amountUsdc: number,
): Quote[] {
  const quotes: Quote[] = []
  for (const token of ranked) {
    if (token.locked || token.paymentCost === null) continue
    const coinId = coinIdForMint(token.mint)
    const coin = coins[coinId]
    const name = coin?.name ?? token.symbol
    const display = coin ?? { decimals: Math.min(token.decimals, 4), trimInt: true, trimTrailing: true }
    const cost = costs[token.mint]
    const quoted = token.costSource === 'jupiter' && cost?.ok === true

    const payUsd = quoted ? cost.inputValueUsd : token.paymentCost
    const payAmount = quoted ? cost.inputAmountUi : token.priceUsd ? token.paymentCost / token.priceUsd : 0
    const changeUsdc = quoted ? round(cost.changeUsd, 2) : 0
    const risk = RISK_TEXT[token.riskLabel]

    quotes.push({
      coinId,
      name,
      payAmount,
      payAmountStr: (quoted ? '' : '~') + formatBalance(display, payAmount),
      payUsd,
      payUsdStr: (quoted ? '' : '~') + formatUsd(payUsd),
      swapCost: formatUsd(Math.max(0, token.paymentCost - amountUsdc)),
      changeUsdc,
      changeUsdcStr: formatUsdc(changeUsdc),
      risk,
      riskHigh: token.riskLabel !== 'green',
      riskLevel: token.riskLabel,
      contextLine: quoted ? 'Swap to ' + formatUsdc(amountUsdc) : 'Estimated cost, quoted again before you pay',
      listRisk: quoted ? risk : risk + ', estimated',
      twoStep: false,
      estimated: !quoted,
      ...(quoted && cost.inputAmountBaseUnits ? { quotedInputAmountBaseUnits: cost.inputAmountBaseUnits } : {}),
      reasons: token.reasons,
      token: toSelectedToken(token, 'live'),
    })
  }

  const recommended = quotes.find((q) => !q.estimated)
  if (recommended) {
    recommended.recommended = true
    recommended.contextLine = 'Cheapest coin to swap'
    recommended.listRisk = recommended.risk + ', cheapest to swap'
  }
  return quotes
}

export interface LiveQuoteCallbacks {
  /** The coins that will be quoted, in order, before the first quote is asked for. */
  onCandidates?: (candidates: { coinId: CoinId; name: string }[]) => void
  /** How many quotes have come back so far, out of how many. */
  onProgress?: (arrived: number, total: number) => void
}

/** Reads the wallet fresh, quotes the best candidates on Jupiter and ranks every coin. */
export async function fetchLiveQuotes(
  client: ProxyClient,
  owner: string,
  request: PaymentRequest,
  coins: Record<CoinId, CoinDef>,
  callbacks: LiveQuoteCallbacks = {},
): Promise<Quote[]> {
  if (!request.transfer) throw new Error('This payment request did not come from a Solana Pay code.')
  const resolved = resolveUsdcPaymentRequest(request.transfer)
  const target = Number(resolved.amountUsdc)

  // Balances are never cached (CLAUDE.md): read them again for this payment.
  const data = await fetchLiveWalletData(client, owner)
  const candidates = selectQuoteCandidates(data.holdings, data.marketByMint, target)
  callbacks.onCandidates?.(
    candidates.map((h) => ({ coinId: coinIdForMint(h.mint), name: coins[coinIdForMint(h.mint)]?.name ?? h.symbol })),
  )

  const costs =
    candidates.length > 0
      ? await fetchJupiterCosts({
          client,
          holdings: data.holdings,
          marketByMint: data.marketByMint,
          // Called before each quote, so the quotes before it have arrived.
          onProgress: (done, total) => callbacks.onProgress?.(done - 1, total),
          requiredOutputBaseUnits: resolved.transferAmountBaseUnits,
          targetAmountUsd: target,
          taker: owner,
        })
      : {}
  callbacks.onProgress?.(candidates.length, candidates.length)

  const ranked = rankTokens({
    holdings: data.holdings,
    jupiterCostByMint: costs,
    marketByMint: data.marketByMint,
    targetAmountUsd: target,
  })
  const quotes = quotesFromRanking(ranked, costs, coins, target)
  const usdcBaseUnits =
    typeof data.usdcBalanceBaseUnits === 'bigint'
      ? data.usdcBalanceBaseUnits
      : safeFloatToNonNegativeBigInt((data.usdcBalance ?? 0) * 10 ** USDC_DECIMALS)

  // Enough USDC: paying with it directly is always on offer. It's only suggested when no coin can pay,
  // since spending the long tail is what the app is for.
  if (usdcBaseUnits >= resolved.transferAmountBaseUnits) {
    const direct = directUsdcQuote(target, coins)
    if (!quotes.some((q) => !q.estimated)) direct.recommended = true
    return [...quotes, direct]
  }
  if (quotes.some((q) => !q.estimated)) return quotes

  // No single coin has a real quote for the whole payment: first the wallet's USDC with one coin (one
  // atomic transaction), then two or three coins together.
  const splitParams = {
    client,
    holdings: data.holdings,
    marketByMint: data.marketByMint,
    onPlan: (plan: SplitPlan) =>
      callbacks.onCandidates?.(
        plan.map((leg) => ({
          coinId: coinIdForMint(leg.holding.mint),
          name: coins[coinIdForMint(leg.holding.mint)]?.name ?? leg.holding.symbol,
        })),
      ),
    onProgress: (arrived: number, total: number) => callbacks.onProgress?.(arrived, total),
    requiredOutputBaseUnits: resolved.transferAmountBaseUnits,
    taker: owner,
  }
  const split = (await fetchUsdcTopUpQuote({ ...splitParams, usdcBaseUnits })) ?? (await fetchSplitQuote(splitParams))
  return split ? [quoteFromSplit(split, coins, target, 'live')] : quotes
}

/** Paying straight from USDC: no swap, no cost above the payment. */
export function directUsdcQuote(amountUsdc: number, coins: Record<CoinId, CoinDef>): Quote {
  const usdc = coins.usdc
  return {
    changeUsdc: 0,
    changeUsdcStr: formatUsdc(0),
    coinId: 'usdc',
    contextLine: 'Direct payment, no swap',
    listRisk: 'No swap',
    name: 'USDC',
    payAmount: amountUsdc,
    payAmountStr: formatBalance(usdc ?? { decimals: 2 }, amountUsdc),
    payUsd: amountUsdc,
    payUsdStr: formatUsd(amountUsdc),
    reasons: ['Already USDC: sent as is, with no swap and no swap cost'],
    risk: 'No swap',
    riskHigh: false,
    swapCost: formatUsd(0),
    token: {
      costSource: null,
      dataSource: 'live',
      decimals: USDC_DECIMALS,
      locked: false,
      mint: USDC_MINT,
      paymentCost: amountUsdc,
      priceUsd: 1,
      reasons: [],
      referenceConfidence: 1,
      riskLabel: 'green',
      symbol: 'USDC',
    },
    twoStep: false,
  }
}
