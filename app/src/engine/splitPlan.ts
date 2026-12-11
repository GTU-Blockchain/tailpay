/**
 * Split recommendation (docs/TECHNICAL.md "Bölünmüş ödeme"): when no single coin covers the
 * payment, finds the cheapest two coins that cover it together.
 */
import type { ProxyClient } from '@/src/api/proxyClient'
import {
  assessMarketRisk,
  costRiskLabel,
  formatTokenAmount,
  preselectCandidates,
  swapCostRate,
  worseRisk,
} from '@/src/engine/rankTokens'
import type { RiskLabel, TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'
import { quoteForToken } from '@/src/payment/paymentFlow'
import { DEFAULT_JUPITER_RETRY_DELAY_MS, USDC_DECIMALS, type DelayFn } from '@/src/payment/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

/**
 * A coin can take on a share only up to its value divided by this. The payment flow sells 2% more
 * than the share and up to 7% after its re-quotes, so it never asks for more than the wallet holds.
 */
export const SPLIT_BALANCE_MARGIN = 1.08

/** Coins considered for a split: the most valuable ones that can be spent. */
export const MAX_SPLIT_CANDIDATES = 5

/** Smallest share worth a swap of its own, as a fraction of the payment (when the coin has that much). */
const MIN_SHARE = 0.05

/** Pairs quoted before giving up, when a coin in the cheaper pair has no route. */
const MAX_QUOTED_PAIRS = 2

const USDC_SCALE = 10 ** USDC_DECIMALS

export interface SplitLeg {
  holding: WalletTokenHolding
  priceUsd: number
  /** USDC this coin pays for, in base units. The two shares add up to the payment exactly. */
  shareBaseUnits: bigint
  /** The share as a whole percentage; the two add up to 100. */
  percent: number
}

/** Two coins in the order their swaps run. */
export type SplitPlan = [SplitLeg, SplitLeg]

export interface QuotedSplitLeg extends SplitLeg {
  inputAmountUi: number
  inputValueUsd: number
  /** USDC expected back on top of the share. */
  changeUsd: number
  riskLabel: RiskLabel
  reasons: string[]
}

export interface QuotedSplit {
  legs: [QuotedSplitLeg, QuotedSplitLeg]
  netCostUsd: number
  changeUsd: number
  riskLabel: RiskLabel
  reasons: string[]
}

interface Candidate {
  holding: WalletTokenHolding
  priceUsd: number
  capacity: bigint
  costRate: number
}

/**
 * Every pair that covers the payment, cheapest first. In a pair the cheaper coin pays as much as its
 * balance allows and the other one pays the rest.
 *
 * The coin that is harder to swap goes first: if its swap fails, nothing has been spent yet.
 */
export function planSplits(
  holdings: WalletTokenHolding[],
  marketByMint: Record<string, TokenMarketSnapshot>,
  targetBaseUnits: bigint,
): SplitPlan[] {
  if (targetBaseUnits < 2n) return []
  const candidates: Candidate[] = preselectCandidates(holdings, holdings.length, marketByMint)
    .flatMap((holding) => {
      const market = marketByMint[holding.mint]
      const priceUsd = market?.priceUsd
      if (typeof priceUsd !== 'number' || !(priceUsd > 0)) return []
      const capacity = BigInt(Math.floor(((holding.uiBalance * priceUsd) / SPLIT_BALANCE_MARGIN) * USDC_SCALE))
      return capacity > 0n ? [{ capacity, costRate: swapCostRate(market.liquidityUsd ?? 0), holding, priceUsd }] : []
    })
    .slice(0, MAX_SPLIT_CANDIDATES)

  const pairs: { plan: SplitPlan; cost: number; capacity: bigint }[] = []
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const [a, b] = [candidates[i], candidates[j]]
      if (a.capacity + b.capacity < targetBaseUnits) continue
      const [cheap, other] = a.costRate <= b.costRate ? [a, b] : [b, a]

      const rest = targetBaseUnits > cheap.capacity ? targetBaseUnits - cheap.capacity : 0n
      const minShare = BigInt(Math.max(1, Math.round(Number(targetBaseUnits) * MIN_SHARE)))
      const wanted = rest > minShare ? rest : minShare
      const otherShare = wanted < other.capacity ? wanted : other.capacity
      const cheapShare = targetBaseUnits - otherShare

      const otherPercent = Math.min(99, Math.max(1, Math.round((Number(otherShare) / Number(targetBaseUnits)) * 100)))
      pairs.push({
        capacity: a.capacity + b.capacity,
        cost: Number(cheapShare) * cheap.costRate + Number(otherShare) * other.costRate,
        plan: [
          { holding: other.holding, percent: otherPercent, priceUsd: other.priceUsd, shareBaseUnits: otherShare },
          { holding: cheap.holding, percent: 100 - otherPercent, priceUsd: cheap.priceUsd, shareBaseUnits: cheapShare },
        ],
      })
    }
  }
  return pairs
    .sort((x, y) => x.cost - y.cost || (y.capacity > x.capacity ? 1 : y.capacity < x.capacity ? -1 : 0))
    .map((p) => p.plan)
}

/** Labels and explains a split whose swap amounts are known. */
export function rateSplit(
  legs: [SplitLeg, SplitLeg],
  costs: [QuotedLegCost, QuotedLegCost],
  marketByMint: Record<string, TokenMarketSnapshot>,
): QuotedSplit {
  const rated = legs.map((leg, i): QuotedSplitLeg => {
    const cost = costs[i]
    const market = assessMarketRisk(marketByMint[leg.holding.mint])
    const share = Number(leg.shareBaseUnits) / USDC_SCALE
    return {
      ...leg,
      ...cost,
      reasons: market.reasons,
      riskLabel: worseRisk(market.riskLabel, costRiskLabel(cost.inputValueUsd - cost.changeUsd, share)),
    }
  }) as [QuotedSplitLeg, QuotedSplitLeg]

  const target = rated.reduce((sum, l) => sum + Number(l.shareBaseUnits), 0) / USDC_SCALE
  const changeUsd = rated.reduce((sum, l) => sum + l.changeUsd, 0)
  const netCostUsd = rated.reduce((sum, l) => sum + l.inputValueUsd, 0) - changeUsd
  const overheadPct = ((netCostUsd - target) / target) * 100
  return {
    changeUsd,
    legs: rated,
    netCostUsd,
    reasons: [
      'No single coin in your wallet can make this payment',
      `Costs $${netCostUsd.toFixed(netCostUsd < 1 ? 4 : 2)} after change (${overheadPct >= 0 ? '+' : ''}${overheadPct.toFixed(1)}% vs payment)`,
      ...rated.map(
        (l) => `${l.percent}% with ${formatTokenAmount(l.inputAmountUi)} ${l.holding.symbol}: ${l.reasons.join(', ')}`,
      ),
    ],
    riskLabel: worseRisk(rated[0].riskLabel, rated[1].riskLabel),
  }
}

export type QuotedLegCost = Pick<QuotedSplitLeg, 'inputAmountUi' | 'inputValueUsd' | 'changeUsd'>

export interface FetchSplitQuoteParams {
  client: ProxyClient
  taker: string
  holdings: WalletTokenHolding[]
  marketByMint: Record<string, TokenMarketSnapshot>
  requiredOutputBaseUnits: bigint
  /** A pair is about to be quoted. */
  onPlan?: (plan: SplitPlan) => void
  /** Quotes of the current pair that have arrived. */
  onProgress?: (arrived: number, total: number) => void
  delayFn?: DelayFn
  retryDelayMs?: number
}

/** The cheapest pair with a real Jupiter quote for both coins, or null when there is none. */
export async function fetchSplitQuote(params: FetchSplitQuoteParams): Promise<QuotedSplit | null> {
  const delayFn = params.delayFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const plans = planSplits(params.holdings, params.marketByMint, params.requiredOutputBaseUnits)

  for (const plan of plans.slice(0, MAX_QUOTED_PAIRS)) {
    params.onPlan?.(plan)
    const costs: QuotedLegCost[] = []
    try {
      for (const leg of plan) {
        // Jupiter allows 1 request per second, and single-coin quotes may have just run.
        await delayFn(retryDelayMs)
        const quote = await quoteForToken({
          client: params.client,
          delayFn,
          inputDecimals: leg.holding.decimals,
          inputMint: leg.holding.mint,
          inputPriceUsd: leg.priceUsd,
          outputMint: USDC_MAINNET_MINT,
          requiredOutputBaseUnits: leg.shareBaseUnits,
          retryDelayMs,
          taker: params.taker,
        })
        const inputAmountUi = Number(quote.inputAmountBaseUnits) / 10 ** leg.holding.decimals
        costs.push({
          changeUsd: Number(quote.estimatedChangeBaseUnits) / USDC_SCALE,
          inputAmountUi,
          inputValueUsd: inputAmountUi * leg.priceUsd,
        })
        params.onProgress?.(costs.length, plan.length)
      }
    } catch {
      // No route or too expensive for one of the coins: try the next pair.
      continue
    }
    return rateSplit(plan, costs as [QuotedLegCost, QuotedLegCost], params.marketByMint)
  }
  return null
}
