/**
 * Token evaluation engine types (docs/TECHNICAL.md "Değerlendirme motoru").
 */

export type RiskLabel = 'green' | 'yellow' | 'red'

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
}
