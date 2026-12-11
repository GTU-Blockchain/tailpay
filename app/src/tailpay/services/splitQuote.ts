/** Turns the engine's two-coin split into a tailpay quote, for live and demo wallets. */
import { planSplits, rateSplit, type QuotedLegCost, type QuotedSplit } from '@/src/engine/splitPlan'
import { swapCostRate } from '@/src/engine/rankTokens'
import { NATIVE_SOL_MINT } from '@/src/engine/constants'
import type { RiskLabel, SelectedToken, TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'
import { KNOWN_COIN_IDS, type CoinDef, type CoinId } from '../data/coins'
import { formatBalance, formatUsd, formatUsdc } from '../lib/format'
import { RISK_TEXT } from '../lib/risk'
import type { Quote, SplitQuoteLeg } from './payments'

const UNKNOWN_COIN_FORMAT = { decimals: 4, trimInt: true, trimTrailing: true }

export function quoteFromSplit(
  split: QuotedSplit,
  coins: Record<CoinId, CoinDef>,
  amountUsdc: number,
  source: 'live' | 'mock',
): Quote {
  const legs = split.legs.map((leg): SplitQuoteLeg => {
    const { mint, symbol, decimals } = leg.holding
    const coinId = KNOWN_COIN_IDS[mint] ?? mint
    const coin = coins[coinId]
    const token: SelectedToken = {
      costSource: source === 'live' ? 'jupiter' : 'estimate',
      dataSource: source,
      decimals,
      locked: false,
      mint,
      paymentCost: leg.inputValueUsd - leg.changeUsd,
      priceUsd: leg.priceUsd,
      reasons: leg.reasons,
      referenceConfidence: 1,
      riskLabel: leg.riskLabel,
      symbol,
    }
    return {
      coinId,
      name: coin?.name ?? symbol,
      payAmount: leg.inputAmountUi,
      payAmountStr: formatBalance(coin ?? UNKNOWN_COIN_FORMAT, leg.inputAmountUi),
      payUsd: leg.inputValueUsd,
      payUsdStr: formatUsd(leg.inputValueUsd),
      percent: leg.percent,
      riskLevel: leg.riskLabel,
      shareBaseUnits: leg.shareBaseUnits.toString(),
      token,
    }
  }) as [SplitQuoteLeg, SplitQuoteLeg]

  // Screens that show one card use the coin that pays more.
  const main = legs[0].percent > legs[1].percent ? legs[0] : legs[1]
  const payUsd = legs[0].payUsd + legs[1].payUsd
  return {
    changeUsdc: split.changeUsd,
    changeUsdcStr: formatUsdc(split.changeUsd),
    coinId: main.coinId,
    contextLine: 'Pay with two coins',
    listRisk: RISK_TEXT[split.riskLabel],
    name: legs.map((l) => l.name).join(' + '),
    payAmount: main.payAmount,
    payAmountStr: legs.map((l) => l.payAmountStr + ' ' + l.name).join(' + '),
    payUsd,
    payUsdStr: formatUsd(payUsd),
    reasons: split.reasons,
    recommended: true,
    risk: RISK_TEXT[split.riskLabel],
    riskHigh: split.riskLabel !== 'green',
    riskLevel: split.riskLabel,
    split: legs,
    swapCost: formatUsd(Math.max(0, split.netCostUsd - amountUsdc)),
    twoStep: false,
  }
}

const DEMO_LIQUIDITY: Record<RiskLabel, number> = { green: 12_000_000, yellow: 950_000, red: 310_000 }

/** Demo wallet: the same planner, with costs estimated from each coin's demo risk level. */
export function demoSplitQuote(
  amountUsdc: number,
  balances: Partial<Record<CoinId, number>>,
  coins: Record<CoinId, CoinDef>,
): Quote | null {
  const holdings: WalletTokenHolding[] = []
  const marketByMint: Record<string, TokenMarketSnapshot> = {}
  for (const coin of Object.values(coins)) {
    const uiBalance = balances[coin.id] ?? 0
    if (!coin.spendable || !coin.riskLevel || coin.mint === NATIVE_SOL_MINT || uiBalance <= 0 || coin.balance <= 0) {
      continue
    }
    holdings.push({ decimals: 6, mint: coin.mint, name: coin.name, symbol: coin.name, uiBalance })
    marketByMint[coin.mint] = {
      coingeckoListed: true,
      liquidityUsd: DEMO_LIQUIDITY[coin.riskLevel],
      priceChange24hPct: Number.parseFloat(coin.change24h) || 0,
      priceUsd: coin.usd / coin.balance,
      volume24hUsd: null,
    }
  }
  const [plan] = planSplits(holdings, marketByMint, BigInt(Math.round(amountUsdc * 1e6)))
  if (!plan) return null
  const costs = plan.map((leg): QuotedLegCost => {
    const share = Number(leg.shareBaseUnits) / 1e6
    const rate = swapCostRate(marketByMint[leg.holding.mint].liquidityUsd ?? 0)
    const inputValueUsd = share * 1.02
    return {
      changeUsd: share * (0.02 - rate > 0 ? 0.02 - rate : 0),
      inputAmountUi: inputValueUsd / leg.priceUsd,
      inputValueUsd,
    }
  }) as [QuotedLegCost, QuotedLegCost]
  return quoteFromSplit(rateSplit(plan, costs, marketByMint), coins, amountUsdc, 'mock')
}
