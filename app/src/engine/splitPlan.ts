/**
 * Split recommendation (docs/TECHNICAL.md "Bölünmüş ödeme"): when no single coin covers the
 * payment, finds the cheapest two coins that cover it together, or three when no two do.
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

/** Plans quoted before giving up, when a coin in a cheaper plan has no route. */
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

/** Most coins one payment is split over: each extra coin is one more transaction. */
export const MAX_SPLIT_COINS = 3

/** Two or three coins, in the order their swaps run. */
export type SplitPlan = SplitLeg[]

export interface QuotedSplitLeg extends SplitLeg {
  inputAmountUi: number
  inputValueUsd: number
  /** USDC expected back on top of the share. */
  changeUsd: number
  riskLabel: RiskLabel
  reasons: string[]
}

export interface QuotedSplit {
  legs: QuotedSplitLeg[]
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

function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) return [[]]
  return items.flatMap((item, i) => combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]))
}

/** Whole percentages that add up to 100: the largest share takes the rounding. */
function percentages(shares: bigint[], total: bigint): number[] {
  const rounded = shares.map((s) => Math.max(1, Math.round((Number(s) / Number(total)) * 100)))
  const largest = shares.reduce((best, s, i) => (s > shares[best] ? i : best), 0)
  rounded[largest] = 100 - rounded.reduce((sum, p, i) => (i === largest ? sum : sum + p), 0)
  return rounded
}

/**
 * Every set of coins that covers the payment, cheapest first: pairs when any pair is enough,
 * otherwise sets of three. Cheaper coins pay as much as their balance allows, the most
 * expensive one pays the rest.
 *
 * The coin that is hardest to swap goes first: if its swap fails, nothing has been spent yet.
 * The cheapest one goes last, in the transaction that also pays.
 */
export function planSplits(
  holdings: WalletTokenHolding[],
  marketByMint: Record<string, TokenMarketSnapshot>,
  targetBaseUnits: bigint,
): SplitPlan[] {
  if (targetBaseUnits < 3n) return []
  const candidates: Candidate[] = preselectCandidates(holdings, holdings.length, marketByMint)
    .flatMap((holding) => {
      const market = marketByMint[holding.mint]
      const priceUsd = market?.priceUsd
      if (typeof priceUsd !== 'number' || !(priceUsd > 0)) return []
      const capacity = BigInt(Math.floor(((holding.uiBalance * priceUsd) / SPLIT_BALANCE_MARGIN) * USDC_SCALE))
      return capacity > 0n ? [{ capacity, costRate: swapCostRate(market.liquidityUsd ?? 0), holding, priceUsd }] : []
    })
    .slice(0, MAX_SPLIT_CANDIDATES)
  const minShare = BigInt(Math.max(1, Math.round(Number(targetBaseUnits) * MIN_SHARE)))

  for (let size = 2; size <= MAX_SPLIT_COINS; size++) {
    const plans: { plan: SplitPlan; cost: number; capacity: bigint }[] = []
    for (const set of combinations(candidates, size)) {
      const capacity = set.reduce((sum, c) => sum + c.capacity, 0n)
      if (capacity < targetBaseUnits) continue
      const cheapFirst = [...set].sort((a, b) => a.costRate - b.costRate)

      // Fill the cheaper coins first, keeping at least a small share for each coin after them.
      const shares: bigint[] = []
      let rest = targetBaseUnits
      cheapFirst.forEach((coin, i) => {
        const keep = minShare * BigInt(size - 1 - i)
        const room = rest - keep
        const share = i === size - 1 ? rest : coin.capacity < room ? coin.capacity : room
        shares.push(share)
        rest -= share
      })
      if (shares.some((share, i) => share <= 0n || share > cheapFirst[i].capacity)) continue

      const percent = percentages(shares, targetBaseUnits)
      const legs = cheapFirst.map((coin, i): SplitLeg => ({
        holding: coin.holding,
        percent: percent[i],
        priceUsd: coin.priceUsd,
        shareBaseUnits: shares[i],
      }))
      plans.push({
        capacity,
        cost: cheapFirst.reduce((sum, coin, i) => sum + Number(shares[i]) * coin.costRate, 0),
        plan: legs.reverse(),
      })
    }
    if (plans.length) {
      return plans
        .sort((x, y) => x.cost - y.cost || (y.capacity > x.capacity ? 1 : y.capacity < x.capacity ? -1 : 0))
        .map((p) => p.plan)
    }
  }
  return []
}

/** Labels and explains a split whose swap amounts are known. */
export function rateSplit(
  legs: SplitLeg[],
  costs: QuotedLegCost[],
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
  })

  const target = rated.reduce((sum, l) => sum + Number(l.shareBaseUnits), 0) / USDC_SCALE
  const changeUsd = rated.reduce((sum, l) => sum + l.changeUsd, 0)
  const netCostUsd = rated.reduce((sum, l) => sum + l.inputValueUsd, 0) - changeUsd
  const overheadPct = ((netCostUsd - target) / target) * 100
  return {
    changeUsd,
    legs: rated,
    netCostUsd,
    reasons: [
      rated.length > 2
        ? 'No single coin or pair of coins in your wallet can make this payment'
        : 'No single coin in your wallet can make this payment',
      `Costs $${netCostUsd.toFixed(netCostUsd < 1 ? 4 : 2)} after change (${overheadPct >= 0 ? '+' : ''}${overheadPct.toFixed(1)}% vs payment)`,
      ...rated.map(
        (l) => `${l.percent}% with ${formatTokenAmount(l.inputAmountUi)} ${l.holding.symbol}: ${l.reasons.join(', ')}`,
      ),
    ],
    riskLabel: rated.reduce((worst, l) => worseRisk(worst, l.riskLabel), rated[0].riskLabel),
  }
}

export type QuotedLegCost = Pick<QuotedSplitLeg, 'inputAmountUi' | 'inputValueUsd' | 'changeUsd'>

export interface FetchSplitQuoteParams {
  client: ProxyClient
  taker: string
  holdings: WalletTokenHolding[]
  marketByMint: Record<string, TokenMarketSnapshot>
  requiredOutputBaseUnits: bigint
  /** A plan is about to be quoted. */
  onPlan?: (plan: SplitPlan) => void
  /** Quotes of the current plan that have arrived. */
  onProgress?: (arrived: number, total: number) => void
  delayFn?: DelayFn
  retryDelayMs?: number
}

/** The cheapest set of coins with a real Jupiter quote for each, or null when there is none. */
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
        // Re-quotes sell a little more each time; a coin with a small balance may not have that much.
        if (inputAmountUi > leg.holding.uiBalance) throw new Error(`Quote needs more ${leg.holding.symbol} than held`)
        costs.push({
          changeUsd: Number(quote.estimatedChangeBaseUnits) / USDC_SCALE,
          inputAmountUi,
          inputValueUsd: inputAmountUi * leg.priceUsd,
        })
        params.onProgress?.(costs.length, plan.length)
      }
    } catch {
      // No route or too expensive for one of the coins: try the next plan.
      continue
    }
    return rateSplit(plan, costs, params.marketByMint)
  }
  return null
}
