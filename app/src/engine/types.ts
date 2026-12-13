/**
 * Token evaluation engine types (docs/TECHNICAL.md "Değerlendirme motoru").
 */

export type RiskLabel = 'green' | 'yellow' | 'red'

export type PaymentCostSource = 'jupiter' | 'estimate'

/** Result of quoting one token on Jupiter for ranking (see `fetchJupiterCosts`). */
export type JupiterCostResult =
  | {
      ok: true
      /** Input token amount Jupiter will sell (UI units). */
      inputAmountUi: number
      /** Exact integer input token amount in base units from the Jupiter quote. */
      inputAmountBaseUnits?: string
      /** Value of the sold tokens at the CoinGecko reference price (or Jupiter's implied rate if diverged >25%). */
      inputValueUsd: number
      /** Expected USDC returned to the payer as change (quote `outAmount` minus the payment). */
      changeUsd: number
      /** What the payment really costs: sold token value minus the change that comes back. */
      netCostUsd: number
      /** Jupiter's implied USD price per input token (`expectedOutputUsd / inputAmountUi`). */
      jupiterImpliedPriceUsd?: number
      /** True when CoinGecko's reference price diverged from Jupiter's implied price by >25%. */
      priceDiverged?: boolean
    }
  | { ok: false; reason: string }

export interface TokenScore {
  mint: string
  symbol: string
  /** On-chain mint decimals of the holding (needed to convert UI amounts to base units). */
  decimals: number
  /** CoinGecko reference price in USD; `null` when no reference price is available. */
  priceUsd: number | null
  /**
   * Estimated total USD cost to complete the payment using this token
   * (quoted input token amount * CoinGecko reference price).
   * `null` when the token is locked, unquotable, or cannot fit in a single transaction.
   */
  paymentCost: number | null
  /**
   * Where `paymentCost` comes from: `jupiter` (real `/build` quote × CoinGecko price, net of change),
   * `estimate` (liquidity-based heuristic, token was not quoted), or `null` when there is no cost.
   */
  costSource: PaymentCostSource | null
  /** Confidence in the CoinGecko reference price (0..1). */
  referenceConfidence: number
  /** Traffic-light summary: green (good), yellow (caution), red (unquotable/locked/high risk). */
  riskLabel: RiskLabel
  /** Factual human-readable reasons shown on screen; the user always makes the final decision. */
  reasons: string[]
  /** Locked tokens (e.g. SOL, wSOL, SKR) are never recommended for spending. */
  locked: boolean
}

/**
 * Where the holdings/market data behind a ranked token came from.
 * `mock` data must never feed a live (real money) payment.
 */
export type TokenDataSource = 'live' | 'mock'

/** Token the user picked on the token list, carried through the pay flow to the confirm screen. */
export interface SelectedToken extends TokenScore {
  dataSource: TokenDataSource
}

export interface WalletTokenHolding {
  mint: string
  symbol: string
  name: string
  decimals: number
  /** Balance in UI units (e.g. 12.5 WIF). */
  uiBalance: number
  /** True for native SOL pseudo-entry. */
  isNativeSol?: boolean
  /** Token logo URL from CoinGecko, when it has one. */
  imageUrl?: string
}

export interface TokenMarketSnapshot {
  priceUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  priceChange24hPct: number | null
  coingeckoListed: boolean
  poolAgeDays?: number | null
}

export interface RankTokensInput {
  holdings: WalletTokenHolding[]
  /** Target payment amount in USD / USDC. */
  targetAmountUsd: number
  /** Optional CoinGecko market snapshots keyed by mint. */
  marketByMint?: Record<string, TokenMarketSnapshot>
  /** Optional Jupiter quote results keyed by mint; quoted tokens are ranked by real net cost. */
  jupiterCostByMint?: Record<string, JupiterCostResult>
}
