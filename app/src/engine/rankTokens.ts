import { MOCK_MINTS } from '@/src/api/mockFixtures'
import { isLockedToken, NATIVE_SOL_MINT, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import { RankTokensInput, RiskLabel, TokenMarketSnapshot, TokenScore, WalletTokenHolding } from '@/src/engine/types'

/** Minimum USD holding value required to survive dust filtering during preselection. */
export const DUST_THRESHOLD_USD = 0.05

/** Minimum pool liquidity in USD required to survive illiquid filtering during preselection. */
export const MIN_LIQUIDITY_USD = 5_000

/** Mock wallet holdings used by the app skeleton UI and default mock ranking. */
export const MOCK_WALLET_HOLDINGS: WalletTokenHolding[] = [
  {
    decimals: 6,
    mint: MOCK_MINTS.WIF,
    name: 'dogwifhat',
    symbol: 'WIF',
    uiBalance: 18.5,
  },
  {
    decimals: 5,
    mint: MOCK_MINTS.BONK,
    name: 'Bonk',
    symbol: 'BONK',
    uiBalance: 1_250_000,
  },
  {
    decimals: 9,
    mint: MOCK_MINTS.POPCAT,
    name: 'Popcat',
    symbol: 'POPCAT',
    uiBalance: 42,
  },
  {
    decimals: 9,
    isNativeSol: true,
    mint: NATIVE_SOL_MINT,
    name: 'Solana',
    symbol: 'SOL',
    uiBalance: 1.45,
  },
  {
    decimals: 9,
    mint: WSOL_MINT,
    name: 'Wrapped SOL',
    symbol: 'wSOL',
    uiBalance: 0.25,
  },
  {
    decimals: 6,
    mint: SKR_MINT,
    name: 'Seeker',
    symbol: 'SKR',
    uiBalance: 500,
  },
]

export const MOCK_MARKET_SNAPSHOTS: Record<string, TokenMarketSnapshot> = {
  [MOCK_MINTS.WIF]: {
    coingeckoListed: true,
    liquidityUsd: 8_500_000,
    poolAgeDays: 420,
    priceChange24hPct: 4.75,
    priceUsd: 2.45,
    volume24hUsd: 15_000_000,
  },
  [MOCK_MINTS.BONK]: {
    coingeckoListed: true,
    liquidityUsd: 12_400_000,
    poolAgeDays: 720,
    priceChange24hPct: -1.8,
    priceUsd: 0.000028,
    volume24hUsd: 24_000_000,
  },
  [MOCK_MINTS.POPCAT]: {
    coingeckoListed: true,
    liquidityUsd: 950_000,
    poolAgeDays: 280,
    priceChange24hPct: -8.4,
    priceUsd: 0.72,
    volume24hUsd: 3_200_000,
  },
  [NATIVE_SOL_MINT]: {
    coingeckoListed: true,
    liquidityUsd: 600_000_000,
    poolAgeDays: 1500,
    priceChange24hPct: 2.1,
    priceUsd: 185,
    volume24hUsd: 900_000_000,
  },
  [WSOL_MINT]: {
    coingeckoListed: true,
    liquidityUsd: 600_000_000,
    poolAgeDays: 1500,
    priceChange24hPct: 2.1,
    priceUsd: 185,
    volume24hUsd: 900_000_000,
  },
  [SKR_MINT]: {
    coingeckoListed: true,
    liquidityUsd: 2_100_000,
    poolAgeDays: 180,
    priceChange24hPct: 1.25,
    priceUsd: 0.42,
    volume24hUsd: 1_200_000,
  },
}

/**
 * Jupiter free tier is rate-limited to 1 request/second (shared on the deployed proxy).
 *
 * Pre-filter wallet tokens with batch CoinGecko data (drop locked tokens, illiquid pools,
 * and dust balances) and only request Jupiter `/jup/build` quotes for the top `max` candidates.
 *
 * STUB: Drops locked tokens, non-positive / dust balances, and illiquid snapshots, then returns
 * up to `max` holdings ordered by estimated USD value.
 */
export function preselectCandidates(
  tokens: WalletTokenHolding[],
  max = 5,
  marketByMint: Record<string, TokenMarketSnapshot> = MOCK_MARKET_SNAPSHOTS,
): WalletTokenHolding[] {
  if (max <= 0) {
    return []
  }

  const eligible = tokens.filter((token) => {
    if (token.isNativeSol || isLockedToken(token.mint)) {
      return false
    }
    if (!Number.isFinite(token.uiBalance) || token.uiBalance <= 0) {
      return false
    }
    const market = marketByMint[token.mint]
    if (!market) {
      return true
    }
    if (market.liquidityUsd !== null && market.liquidityUsd < MIN_LIQUIDITY_USD) {
      return false
    }
    if (market.priceUsd !== null && token.uiBalance * market.priceUsd < DUST_THRESHOLD_USD) {
      return false
    }
    return true
  })

  return eligible
    .sort((a, b) => {
      const aVal = a.uiBalance * (marketByMint[a.mint]?.priceUsd ?? 0)
      const bVal = b.uiBalance * (marketByMint[b.mint]?.priceUsd ?? 0)
      return bVal - aVal
    })
    .slice(0, max)
}

/** Net cost above the payment amount (%) that turns the label yellow. `[Açık]`: tune with mainnet data. */
export const COST_OVERHEAD_YELLOW_PCT = 3

/** Net cost above the payment amount (%) that turns the label red. `[Açık]`: tune with mainnet data. */
export const COST_OVERHEAD_RED_PCT = 10

/** Divergence threshold (25%) between CoinGecko price and Jupiter's implied price. */
const PRICE_DIVERGENCE_THRESHOLD = 0.25

const RISK_ORDER: Record<RiskLabel, number> = { green: 0, red: 2, yellow: 1 }

export function worseRisk(a: RiskLabel, b: RiskLabel): RiskLabel {
  return RISK_ORDER[a] >= RISK_ORDER[b] ? a : b
}

export function formatTokenAmount(amount: number): string {
  if (amount >= 1_000) return Math.round(amount).toLocaleString('en-US')
  if (amount >= 1) return amount.toFixed(2)
  return amount.toPrecision(3)
}

/** "+4.2%", "-1.8%", "0.0%". Values that round to zero never show a minus sign. */
export function formatSignedPct(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  const fixed = pct.toFixed(1)
  if (Number(fixed) === 0) return '0.0%'
  return `${pct > 0 ? '+' : ''}${fixed}%`
}

/**
 * Pool liquidity (CoinGecko total reserve) at or above which a coin counts as easy to swap: green.
 * Measured on mainnet in Dec 2026, coins like BONK and POPCAT sit at $1–5M, so a higher bar
 * labelled well-traded coins "Medium risk". `[Açık]`: tune with more mainnet data.
 */
export const DEEP_LIQUIDITY_USD = 1_000_000

/** Below this, a coin is hard to swap: red. Between the two: yellow. */
export const MODERATE_LIQUIDITY_USD = 500_000

/** "$1.2B", "$4.1M", "$310k" or "$950": short enough for a reason line. */
export function formatUsdAmount(usd: number, kSuffix: 'k' | 'K' = 'k'): string {
  if (!Number.isFinite(usd) || usd < 0) return '—'
  if (usd >= 999_950_000) return `$${(usd / 1_000_000_000).toFixed(1)}B`
  if (usd >= 999_500) return `$${(usd / 1_000_000).toFixed(1)}M`
  if (usd >= 999.5) return `$${Math.round(usd / 1_000)}${kSuffix}`
  return `$${Math.round(usd) || 0}`
}

/** Factual holding-risk signals from CoinGecko market data (liquidity, volume, 24h move, listing). */
export function assessMarketRisk(market: TokenMarketSnapshot | undefined): { reasons: string[]; riskLabel: RiskLabel } {
  const liquidityUsd = market?.liquidityUsd ?? 0
  const volume24hUsd = market?.volume24hUsd ?? 0
  const change24h = market?.priceChange24hPct ?? 0

  const reasons: string[] = []
  let riskLabel: RiskLabel = 'green'

  if (liquidityUsd >= DEEP_LIQUIDITY_USD) {
    reasons.push(`Deep liquidity (${formatUsdAmount(liquidityUsd)})`)
  } else if (liquidityUsd >= MODERATE_LIQUIDITY_USD) {
    reasons.push(`Moderate liquidity (${formatUsdAmount(liquidityUsd)})`)
    riskLabel = 'yellow'
  } else {
    reasons.push(`Low liquidity (${formatUsdAmount(liquidityUsd)})`)
    riskLabel = 'red'
  }

  if (volume24hUsd > 0) {
    reasons.push(`24h volume ${formatUsdAmount(volume24hUsd)}`)
  }

  if (Math.abs(change24h) >= 7) {
    reasons.push(`Volatile 24h move (${formatSignedPct(change24h)})`)
    riskLabel = worseRisk(riskLabel, 'yellow')
  } else {
    reasons.push(`24h change ${formatSignedPct(change24h)}`)
  }

  if (market?.coingeckoListed) {
    reasons.push('Listed on CoinGecko')
  } else {
    reasons.push('Unlisted on CoinGecko (DEX-only pool)')
    riskLabel = worseRisk(riskLabel, 'yellow')
  }

  return { reasons, riskLabel }
}

/** Share of the amount a swap is expected to cost, guessed from pool liquidity. */
export function swapCostRate(liquidityUsd: number): number {
  return liquidityUsd >= DEEP_LIQUIDITY_USD ? 0.004 : liquidityUsd >= MODERATE_LIQUIDITY_USD ? 0.012 : 0.035
}

/** Risk label for what a payment costs above its amount. */
export function costRiskLabel(netCostUsd: number, targetAmountUsd: number): RiskLabel {
  const overheadPct = ((netCostUsd - targetAmountUsd) / targetAmountUsd) * 100
  return overheadPct > COST_OVERHEAD_RED_PCT ? 'red' : overheadPct > COST_OVERHEAD_YELLOW_PCT ? 'yellow' : 'green'
}

/** Liquidity-based cost guess for tokens that were not quoted on Jupiter. */
function estimateCostFromLiquidity(targetAmountUsd: number, liquidityUsd: number): number {
  return Number((targetAmountUsd * (1 + swapCostRate(liquidityUsd))).toFixed(4))
}

/**
 * Ranks wallet tokens by payment cost + factual holding-risk signals (docs/TECHNICAL.md
 * "Değerlendirme motoru").
 *
 * Payment cost:
 * - Quoted tokens (`jupiterCostByMint`): real Jupiter `/build` quote × CoinGecko price, net of the
 *   change returned to the payer. Overhead above the payment drives the label
 *   (> `COST_OVERHEAD_YELLOW_PCT` yellow, > `COST_OVERHEAD_RED_PCT` red).
 * - Tokens without a Jupiter route are red and not selectable.
 * - Tokens that were not quoted keep a liquidity-based estimate, marked as such in `costSource`.
 *
 * Product rules:
 * - Locked tokens (SOL, wSOL, SKR) are always marked `locked: true` and never recommended first.
 * - Every token includes visible `reasons` so the user makes the final decision.
 */
export function rankTokens(input: RankTokensInput): TokenScore[] {
  const marketMap = input.marketByMint ?? MOCK_MARKET_SNAPSHOTS
  const divergedMints = new Set<string>()

  const scores: TokenScore[] = input.holdings.map((holding) => {
    const locked = Boolean(holding.isNativeSol) || isLockedToken(holding.mint)
    const market = marketMap[holding.mint]
    // Carried to the confirm screen so the payment flow can size the swap (see `getLiveTokenMetadata`).
    const tokenData = { decimals: holding.decimals, priceUsd: market?.priceUsd ?? null }

    if (locked) {
      return {
        ...tokenData,
        costSource: null,
        locked: true,
        mint: holding.mint,
        paymentCost: null,
        reasons: [
          holding.mint === SKR_MINT
            ? 'Locked: turn on "Pay with SKR" in Settings to spend it'
            : 'Locked: kept for network fees, never spent',
        ],
        referenceConfidence: 1,
        riskLabel: 'red',
        symbol: holding.symbol,
      }
    }

    const priceUsd = market?.priceUsd ?? null
    const balanceUsd = priceUsd !== null ? holding.uiBalance * priceUsd : null

    if (priceUsd === null || balanceUsd === null) {
      return {
        ...tokenData,
        costSource: null,
        locked: false,
        mint: holding.mint,
        paymentCost: null,
        reasons: ['No CoinGecko reference price available'],
        referenceConfidence: 0.1,
        riskLabel: 'red',
        symbol: holding.symbol,
      }
    }

    if (balanceUsd < input.targetAmountUsd) {
      return {
        ...tokenData,
        costSource: null,
        locked: false,
        mint: holding.mint,
        paymentCost: null,
        reasons: [
          `Insufficient balance (~$${balanceUsd.toFixed(2)} available vs $${input.targetAmountUsd.toFixed(2)})`,
        ],
        referenceConfidence: market?.coingeckoListed ? 0.9 : 0.5,
        riskLabel: 'red',
        symbol: holding.symbol,
      }
    }

    const marketRisk = assessMarketRisk(market)
    const referenceConfidence = market?.coingeckoListed ? 0.95 : 0.55
    const jupiterCost = input.jupiterCostByMint?.[holding.mint]

    if (jupiterCost && !jupiterCost.ok) {
      return {
        ...tokenData,
        costSource: null,
        locked: false,
        mint: holding.mint,
        paymentCost: null,
        reasons: [jupiterCost.reason, ...marketRisk.reasons],
        referenceConfidence,
        riskLabel: 'red',
        symbol: holding.symbol,
      }
    }

    if (jupiterCost && jupiterCost.ok) {
      const impliedPrice = jupiterCost.jupiterImpliedPriceUsd
      const computedDiverged =
        impliedPrice !== undefined &&
        Number.isFinite(impliedPrice) &&
        impliedPrice > 0 &&
        Math.abs(priceUsd - impliedPrice) / impliedPrice > PRICE_DIVERGENCE_THRESHOLD
      const staleNegativeCost = !Number.isFinite(jupiterCost.netCostUsd) || jupiterCost.netCostUsd < 0
      const priceDiverged = Boolean(jupiterCost.priceDiverged) || computedDiverged || staleNegativeCost

      let effectiveNetCostUsd = jupiterCost.netCostUsd
      if (priceDiverged) {
        divergedMints.add(holding.mint)
        const jupRateNet =
          impliedPrice !== undefined && Number.isFinite(impliedPrice) && impliedPrice > 0
            ? jupiterCost.inputAmountUi * impliedPrice - jupiterCost.changeUsd
            : input.targetAmountUsd
        const floorCost = Math.max(input.targetAmountUsd, jupRateNet)
        effectiveNetCostUsd =
          Number.isFinite(jupiterCost.netCostUsd) && jupiterCost.netCostUsd >= floorCost
            ? jupiterCost.netCostUsd
            : floorCost
      }

      const overheadPct = ((effectiveNetCostUsd - input.targetAmountUsd) / input.targetAmountUsd) * 100
      const costRisk = costRiskLabel(effectiveNetCostUsd, input.targetAmountUsd)
      const baseRisk = worseRisk(marketRisk.riskLabel, costRisk)
      const finalRisk = priceDiverged ? worseRisk(baseRisk, 'yellow') : baseRisk
      const reasons = [
        `Jupiter quote: sells ${formatTokenAmount(jupiterCost.inputAmountUi)} ${holding.symbol} ≈ $${effectiveNetCostUsd.toFixed(4)} after change (${formatSignedPct(overheadPct)} vs payment)`,
        ...(priceDiverged ? ['CoinGecko price differs from Jupiter quote by >25%; cost based on Jupiter rate'] : []),
        ...marketRisk.reasons,
      ]
      return {
        ...tokenData,
        costSource: 'jupiter',
        locked: false,
        mint: holding.mint,
        paymentCost: Number(effectiveNetCostUsd.toFixed(4)),
        reasons,
        referenceConfidence: priceDiverged ? Math.min(referenceConfidence, 0.4) : referenceConfidence,
        riskLabel: finalRisk,
        symbol: holding.symbol,
      }
    }

    return {
      ...tokenData,
      costSource: 'estimate',
      locked: false,
      mint: holding.mint,
      paymentCost: estimateCostFromLiquidity(input.targetAmountUsd, market?.liquidityUsd ?? 0),
      reasons: ['Estimated cost from liquidity (no Jupiter quote yet)', ...marketRisk.reasons],
      referenceConfidence,
      riskLabel: marketRisk.riskLabel,
      symbol: holding.symbol,
    }
  })

  // Sort: clean Jupiter-quoted by cost, then price-diverged Jupiter-quoted by cost, then estimates, then unselectable, then locked last.
  const group = (token: TokenScore): number =>
    token.locked
      ? 4
      : token.costSource === 'jupiter'
        ? divergedMints.has(token.mint)
          ? 1
          : 0
        : token.costSource === 'estimate'
          ? 2
          : 3

  return scores.sort((a, b) => {
    const groupDiff = group(a) - group(b)
    if (groupDiff !== 0) return groupDiff
    if (a.paymentCost !== null && b.paymentCost !== null && a.paymentCost !== b.paymentCost) {
      return a.paymentCost - b.paymentCost
    }
    return a.symbol.localeCompare(b.symbol)
  })
}
