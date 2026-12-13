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

/** Smallest share worth a swap of its own: 5% of the payment (when the coin has that much). */
const MIN_SHARE_PCT = 5n

/** Plans quoted before giving up, when a coin in a cheaper plan has no route. */
const MAX_QUOTED_PAIRS = 2

const USDC_SCALE = 10 ** USDC_DECIMALS
const MAX_SAFE_CAPACITY_FLOAT = Number.MAX_SAFE_INTEGER

/**
 * Safely converts a non-negative floating-point base-unit estimate into a BigInt:
 * - Non-finite (`NaN`, `±Infinity`) or `<= 0` returns `0n` instead of throwing `RangeError`
 * - Huge finite values (e.g. from a spam token airdrop) are clamped to `Number.MAX_SAFE_INTEGER` before `BigInt`
 */
export function safeFloatToNonNegativeBigInt(value: number): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n
  if (value >= MAX_SAFE_CAPACITY_FLOAT) return BigInt(MAX_SAFE_CAPACITY_FLOAT)
  return BigInt(Math.floor(value))
}

function minShareBaseUnits(targetBaseUnits: bigint): bigint {
  const rounded = (targetBaseUnits * MIN_SHARE_PCT + 50n) / 100n
  return rounded > 0n ? rounded : 1n
}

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
  /** Exact quoted integer input amount in base units (for sending re-quote drift checks). */
  inputAmountBaseUnits?: string
  inputValueUsd: number
  /** USDC expected back on top of the share. */
  changeUsd: number
  riskLabel: RiskLabel
  reasons: string[]
}

export interface QuotedSplit {
  legs: QuotedSplitLeg[]
  /** The first leg is the wallet's own USDC and the payment is one atomic transaction. */
  topUp?: boolean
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
      if (typeof priceUsd !== 'number' || !Number.isFinite(priceUsd) || !(priceUsd > 0)) return []
      const capacity = safeFloatToNonNegativeBigInt(
        ((holding.uiBalance * priceUsd) / SPLIT_BALANCE_MARGIN) * USDC_SCALE,
      )
      return capacity > 0n ? [{ capacity, costRate: swapCostRate(market.liquidityUsd ?? 0), holding, priceUsd }] : []
    })
    .slice(0, MAX_SPLIT_CANDIDATES)
  const minShare = minShareBaseUnits(targetBaseUnits)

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

export type QuotedLegCost = Pick<
  QuotedSplitLeg,
  'inputAmountUi' | 'inputAmountBaseUnits' | 'inputValueUsd' | 'changeUsd'
>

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
          inputAmountBaseUnits: quote.inputAmountBaseUnits,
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

/** The wallet's USDC as a leg of a top-up: it is spent as is, without a swap. */
export const USDC_HOLDING: Omit<WalletTokenHolding, 'uiBalance'> = {
  decimals: USDC_DECIMALS,
  mint: USDC_MAINNET_MINT,
  name: 'USD Coin',
  symbol: 'USDC',
}

const USDC_MARKET: TokenMarketSnapshot = {
  coingeckoListed: true,
  liquidityUsd: null,
  priceChange24hPct: 0,
  priceUsd: 1,
  volume24hUsd: null,
}

/**
 * When the wallet's USDC covers part of the payment: the cheapest coin that can pay the rest, in the
 * same transaction. The USDC pays all it can, leaving the coin at least a small share. Null when the
 * USDC is enough on its own, there is none, or no coin can pay the rest.
 */
export function planUsdcTopUp(
  holdings: WalletTokenHolding[],
  marketByMint: Record<string, TokenMarketSnapshot>,
  targetBaseUnits: bigint,
  usdcBaseUnits: bigint,
): SplitPlan | null {
  if (usdcBaseUnits <= 0n || usdcBaseUnits >= targetBaseUnits) return null
  const minShare = minShareBaseUnits(targetBaseUnits)
  const rest = targetBaseUnits - usdcBaseUnits
  const share = rest > minShare ? rest : minShare
  const coin = preselectCandidates(holdings, holdings.length, marketByMint)
    .flatMap((holding) => {
      const market = marketByMint[holding.mint]
      const priceUsd = market?.priceUsd
      if (typeof priceUsd !== 'number' || !Number.isFinite(priceUsd) || !(priceUsd > 0)) return []
      const capacity = safeFloatToNonNegativeBigInt(
        ((holding.uiBalance * priceUsd) / SPLIT_BALANCE_MARGIN) * USDC_SCALE,
      )
      return capacity >= share ? [{ costRate: swapCostRate(market.liquidityUsd ?? 0), holding, priceUsd }] : []
    })
    .sort((a, b) => a.costRate - b.costRate)[0]
  if (!coin) return null
  const fromUsdc = targetBaseUnits - share
  const [usdcPercent, coinPercent] = percentages([fromUsdc, share], targetBaseUnits)
  return [
    {
      holding: { ...USDC_HOLDING, uiBalance: Number(usdcBaseUnits) / USDC_SCALE },
      percent: usdcPercent,
      priceUsd: 1,
      shareBaseUnits: fromUsdc,
    },
    { holding: coin.holding, percent: coinPercent, priceUsd: coin.priceUsd, shareBaseUnits: share },
  ]
}

/** Rates a top-up: the USDC leg costs exactly its share and carries no risk. */
export function rateUsdcTopUp(
  plan: SplitPlan,
  coinCost: QuotedLegCost,
  marketByMint: Record<string, TokenMarketSnapshot>,
): QuotedSplit {
  const [usdc, coin] = plan
  const fromUsdc = Number(usdc.shareBaseUnits) / USDC_SCALE
  const target = Number(usdc.shareBaseUnits + coin.shareBaseUnits) / USDC_SCALE
  const rated = rateSplit(plan, [{ changeUsd: 0, inputAmountUi: fromUsdc, inputValueUsd: fromUsdc }, coinCost], {
    ...marketByMint,
    [USDC_MAINNET_MINT]: USDC_MARKET,
  })
  rated.legs[0] = { ...rated.legs[0], reasons: ['Already USDC, no swap'], riskLabel: 'green' }
  rated.riskLabel = rated.legs[1].riskLabel
  const overheadPct = ((rated.netCostUsd - target) / target) * 100
  rated.reasons = [
    `Your ${formatTokenAmount(fromUsdc)} USDC covers ${usdc.percent}% and ${coin.holding.symbol} pays the rest`,
    `Costs $${rated.netCostUsd.toFixed(rated.netCostUsd < 1 ? 4 : 2)} after change (${overheadPct >= 0 ? '+' : ''}${overheadPct.toFixed(1)}% vs payment)`,
    `${coin.percent}% with ${formatTokenAmount(rated.legs[1].inputAmountUi)} ${coin.holding.symbol}: ${rated.legs[1].reasons.join(', ')}`,
    'One transaction: if the swap falls short, nothing is paid',
  ]
  rated.topUp = true
  return rated
}

/** A real Jupiter quote for the coin of a top-up, or null when there is no top-up or no route. */
export async function fetchUsdcTopUpQuote(
  params: FetchSplitQuoteParams & { usdcBaseUnits: bigint },
): Promise<QuotedSplit | null> {
  const plan = planUsdcTopUp(params.holdings, params.marketByMint, params.requiredOutputBaseUnits, params.usdcBaseUnits)
  if (!plan) return null
  const coin = plan[1]
  const delayFn = params.delayFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  params.onPlan?.(plan)
  try {
    await delayFn(params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS)
    const quote = await quoteForToken({
      client: params.client,
      delayFn,
      inputDecimals: coin.holding.decimals,
      inputMint: coin.holding.mint,
      inputPriceUsd: coin.priceUsd,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: coin.shareBaseUnits,
      retryDelayMs: params.retryDelayMs,
      taker: params.taker,
    })
    const inputAmountUi = Number(quote.inputAmountBaseUnits) / 10 ** coin.holding.decimals
    // Re-quotes sell a little more each time; a coin with a small balance may not have that much.
    if (inputAmountUi > coin.holding.uiBalance) return null
    params.onProgress?.(1, 1)
    return rateUsdcTopUp(
      plan,
      {
        changeUsd: Number(quote.estimatedChangeBaseUnits) / USDC_SCALE,
        inputAmountBaseUnits: quote.inputAmountBaseUnits,
        inputAmountUi,
        inputValueUsd: inputAmountUi * coin.priceUsd,
      },
      params.marketByMint,
    )
  } catch {
    return null
  }
}
