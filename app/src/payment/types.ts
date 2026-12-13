import { JupBuildResponse } from '@/src/api/contract'
import { ProxyClient } from '@/src/api/proxyClient'
import { SolanaPayTransferRequest } from '@/src/solanaPay/types'

/** Maximum serialized Solana v0 transaction size in bytes. */
export const MAX_TX_SIZE_BYTES = 1232

/** Retry ladder for Jupiter `maxAccounts` when a compiled v0 tx exceeds MAX_TX_SIZE_BYTES. */
export const MAX_ACCOUNTS_LADDER = [64, 40, 30, 20] as const

export type MaxAccountsStep = (typeof MAX_ACCOUNTS_LADDER)[number]

/** Mainnet USDC SPL token decimal places. */
export const USDC_DECIMALS = 6

/** Default maximum USDC amount allowed per live mainnet transaction (`EXPO_PUBLIC_MAX_LIVE_USDC`). */
export const DEFAULT_MAX_LIVE_USDC = '1.00'

/** Default interval between `getSignatureStatuses` polls and identical-byte resends (ms). */
export const DEFAULT_POLL_INTERVAL_MS = 2_000

/** Overall maximum confirmation wait duration before returning unknown status (ms). */
export const DEFAULT_CONFIRM_TIMEOUT_MS = 90_000

/** Solscan transaction explorer base URL. */
export const SOLSCAN_TX_BASE_URL = 'https://solscan.io/tx/'

/** Message shown when a live transaction was sent but its final on-chain status cannot be verified. */
export const UNKNOWN_PAYMENT_STATUS_MESSAGE = 'Payment status unknown. Check Solscan before trying again'

/**
 * Default compute unit limit inserted at position 1 when Jupiter `/swap/v2/build` omits
 * `SetComputeUnitLimit` (real Swap V2 `/build` responses only return `SetComputeUnitPrice`).
 *
 * Justified at 400,000 CU:
 * - Observed WIF/BONK/POPCAT atomic swaps + transferChecked consume ~120k–142k CU (docs/TECHNICAL.md).
 * - Cold recipient ATA creation adds ~25k CU and multi-hop CLMM routes can reach ~250k–350k CU.
 * - 400k CU gives ~2.5x–3x headroom while cutting priority-fee reservation by ~70% vs the 1.4M default.
 */
export const DEFAULT_COMPUTE_UNIT_LIMIT = 400_000

/**
 * Default compute unit limit for Transaction B (recipient ATA creation + USDC transferChecked)
 * in the two-transaction fallback. ATA creation (~25k CU) + transferChecked (~6k CU) fits with >3x headroom.
 */
export const DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT = 100_000

/** Maximum +1% buffer bump retries after the initial quote attempt in `quoteForToken`. */
export const DEFAULT_MAX_QUOTE_RETRIES = 5

/** Default spacing between sequential Jupiter `/jup/build` calls (1 req/s shared rate limit). */
export const DEFAULT_JUPITER_RETRY_DELAY_MS = 1_100

/**
 * Maximum ratio above `requiredOutputBaseUnits` (1000 bps = 10%) allowed before `quoteForToken`
 * re-sizes the ExactIn input using Jupiter's implied rate (`inAmount / outAmount`) and re-quotes once.
 */
export const MAX_QUOTE_OVER_OUTPUT_BPS = 1_000n

/**
 * Maximum acceptable Jupiter `priceImpactPct` (as a decimal ratio, where 0.05 = 5%).
 * Verified against live `/jup/build` responses (max observed in 52 fixtures: 0.000498 = 0.05%).
 */
export const MAX_PRICE_IMPACT_RATIO = 0.05

/** Maximum upward drift (500 bps = 5%) allowed in fresh input amount during sending re-quote. */
export const MAX_REQUOTE_INPUT_DRIFT_BPS = 500n

/** Safe user-facing error shown when the sending re-quote requires >5% more input than confirmed. */
export const PRICE_MOVED_REVIEW_MESSAGE = 'Price moved, please review again.'

export type DelayFn = (ms: number) => Promise<void>

export type PaymentExecutionStatus = 'confirmed' | 'failed' | 'unknown'

export type TwoTxStepStatus = 'confirmed' | 'simulated' | 'failed' | 'unknown' | 'expired' | 'skipped'

export interface TwoTxStepSummary {
  status: TwoTxStepStatus
  signature: string | null
  solscanUrl: string | null
  errorMessage?: string | null
}

export interface TwoTxFallbackSummary {
  isFallback: true
  swapStep: TwoTxStepSummary
  transferStep: TwoTxStepSummary
  /** True when Swap (Tx A) landed on-chain so the user keeps the USDC, while Transfer (Tx B) did not pay recipient. */
  userKeepsUsdc: boolean
  /** Honest explanation in simulate-only mode when Tx B cannot see Tx A's unsubmitted USDC output. */
  transferSimulationNote?: string | null
}

/** Thrown when a compiled v0 transaction cannot fit within Solana's v0 account or byte limits. */
export class TransactionTooLargeError extends Error {
  readonly byteLength?: number
  readonly maxAccounts?: MaxAccountsStep
  readonly lastQuote?: TokenPaymentQuote

  constructor(
    message: string,
    options?: {
      byteLength?: number
      cause?: unknown
      lastQuote?: TokenPaymentQuote
      maxAccounts?: MaxAccountsStep
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'TransactionTooLargeError'
    this.byteLength = options?.byteLength
    this.maxAccounts = options?.maxAccounts
    this.lastQuote = options?.lastQuote
  }
}

/**
 * Thrown ONLY when the atomic transaction still cannot fit at `maxAccounts=20`, signalling
 * that the UI may offer an explicit non-atomic two-transaction fallback (Swap then Transfer).
 */
export class TwoTxFallbackRequiredError extends Error {
  readonly byteLength?: number
  readonly lastQuote?: TokenPaymentQuote

  constructor(
    message = 'Atomic transaction exceeds Solana size limits even at maxAccounts=20; two-transaction fallback is required.',
    options?: { byteLength?: number; cause?: unknown; lastQuote?: TokenPaymentQuote },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'TwoTxFallbackRequiredError'
    this.byteLength = options?.byteLength
    this.lastQuote = options?.lastQuote
  }
}

export interface QuoteForTokenParams {
  taker: string
  inputMint: string
  inputDecimals: number
  outputMint: string
  /** Target payment amount in output token base units (e.g. USDC with 6 decimals). */
  requiredOutputBaseUnits: bigint
  /** Reference USD price of the input token from CoinGecko. */
  inputPriceUsd: number
  /** Reference USD price of the output token (defaults to 1 for USDC). */
  outputPriceUsd?: number
  /** Slippage tolerance in basis points (default 100 = 1%). */
  slippageBps?: number
  /** Initial over-quote buffer percentage (default 2 = 2%). */
  initialBufferPct?: number
  /** Maximum accounts for Jupiter route (default 64). */
  maxAccounts?: MaxAccountsStep
  /** Maximum number of +1% buffer re-quote retries after the initial attempt (default 5). */
  maxRetries?: number
  /** Delay in ms between Jupiter re-quote calls (default 1100 ms to respect 1 req/s limit). */
  retryDelayMs?: number
  /** Maximum acceptable Jupiter `priceImpactPct` ratio (default 0.05 = 5%). */
  maxPriceImpactRatio?: number
  /** Injectable delay function so automated tests run without real timers. */
  delayFn?: DelayFn
  /** Injectable clock function for deterministic freshness tests. */
  nowFn?: () => number
  client?: ProxyClient
}

export interface TokenPaymentQuote {
  inputMint: string
  outputMint: string
  inputAmountBaseUnits: string
  expectedOutputBaseUnits: string
  minOutputBaseUnits: string
  estimatedChangeBaseUnits: string
  bufferPct: number
  maxAccounts: MaxAccountsStep
  quotedAtMs: number
  jupBuild: JupBuildResponse
}

export interface BuildAtomicPayTxParams {
  payer: string
  request: SolanaPayTransferRequest
  quote: TokenPaymentQuote
  /** Exact payment amount in output token base units transferred to recipient. */
  transferAmountBaseUnits: bigint
  /**
   * Split payment only: USDC that an earlier confirmed swap is guaranteed to have delivered.
   * The swap in this transaction then only has to cover the rest of the transfer.
   */
  usdcFromEarlierSwapBaseUnits?: bigint
  /** Compute unit limit to insert at position 1 when Jupiter omits one (default 400_000). */
  defaultComputeUnitLimit?: number
}

export interface CompiledAtomicPayTx {
  /** Base64-encoded unsigned v0 wire transaction (signature slots included). */
  serializedBase64: string
  /** Real serialized wire byte length of the compiled v0 transaction. */
  byteLength: number
  /** `maxAccounts` value used to build the underlying Jupiter swap. */
  maxAccounts: MaxAccountsStep
  /** Quote snapshot embedded into this transaction. */
  quote: TokenPaymentQuote
}

export interface ShrinkIfTooLargeParams {
  /** Previously compiled tx; optional when providing `initialQuote` or letting `shrinkIfTooLarge` build. */
  tx?: CompiledAtomicPayTx
  /** Optional already-fetched quote to compile first before walking down `MAX_ACCOUNTS_LADDER`. */
  initialQuote?: TokenPaymentQuote
  quoteParams: QuoteForTokenParams
  request: SolanaPayTransferRequest
  transferAmountBaseUnits: bigint
  /** Optional payer override (defaults to `quoteParams.taker`). */
  payer?: string
  /** See `BuildAtomicPayTxParams.usdcFromEarlierSwapBaseUnits`. */
  usdcFromEarlierSwapBaseUnits?: bigint
  /** Optional compute unit limit override passed to `buildAtomicPayTx`. */
  defaultComputeUnitLimit?: number
  /** Delay in ms before each Jupiter re-quote call (defaults to `quoteParams.retryDelayMs` or 1100 ms). */
  retryDelayMs?: number
  /** Injectable delay function (defaults to `quoteParams.delayFn` or `setTimeout`). */
  delayFn?: DelayFn
}

export interface RefreshQuoteParams {
  currentQuote: TokenPaymentQuote
  quoteParams: QuoteForTokenParams
  /** Max age in milliseconds before a quote is considered stale (default 15_000 ms). */
  maxAgeMs?: number
  /** Injectable clock function for deterministic staleness tests. */
  nowFn?: () => number
}

export interface SendAndConfirmParams {
  /** Base64-encoded signed transaction ready for RPC simulation or submission. */
  signedTransactionBase64: string
  /**
   * When true, ONLY calls `simulateTransaction` via proxy `/rpc` and NEVER calls `sendTransaction`.
   * Defaults to `getDefaultSimulateOnly()` (`EXPO_PUBLIC_SIMULATE_ONLY`, default `true`).
   */
  simulateOnly?: boolean
  /** Estimated leftover USDC ("üstü") in base units for UI display / fallback. */
  estimatedChangeBaseUnits?: string
  /** Verified base58 payer signature expected to be returned by `sendTransaction`. */
  expectedSignature?: string
  /** Blockhash lifetime upper bound from Jupiter `blockhashWithMetadata.lastValidBlockHeight`. */
  lastValidBlockHeight?: bigint
  /** Payer address used to compute actual post-tx balance deltas from `getTransaction`. */
  payer?: string
  /** Input token mint address used to compute actual input spent from `getTransaction`. */
  inputMint?: string
  /** Input token decimals used to format actual/estimated input spent. */
  inputDecimals?: number
  /** Estimated input amount in base units from the quote (used if `getTransaction` is unavailable). */
  estimatedInputAmountBaseUnits?: string
  /** Invoked as soon as the signed transaction is submitted (before confirmation completes). */
  onSubmitted?: (info: { signature: string; solscanUrl: string }) => void
  /** Checked before resending; returns true when the screen unmounted so resends stop. */
  shouldStopResending?: () => boolean
  /** Status poll & identical-byte resend interval in ms (default 2000 ms). */
  pollIntervalMs?: number
  /** Overall confirmation timeout in ms (default 90_000 ms). */
  confirmTimeoutMs?: number
  /** Injectable delay function for fast offline tests. */
  delayFn?: DelayFn
  /** Injectable clock function for deterministic timeout tests. */
  nowFn?: () => number
  client?: ProxyClient
}

/** What one coin of a split payment spent, in the order the swaps run. */
export interface SplitLegResult {
  mint: string
  /** Amount spent in UI units: on-chain when known, else the quote's. */
  spentUi: string
  spentIsEstimated: boolean
}

export interface PaymentExecutionResult {
  simulated: boolean
  /** On-chain execution status (`confirmed`, `failed`, or `unknown`). */
  status: PaymentExecutionStatus
  signature: string | null
  solscanUrl: string | null
  /** Estimated leftover USDC ("üstü") formatted for display. */
  estimatedChangeUsdc: string
  /** Actual leftover USDC ("üstü") from `getTransaction` balances, or `null` when unavailable/simulated. */
  actualChangeUsdc?: string | null
  /** Actual leftover USDC in base units from `getTransaction`, or `null` when unavailable/simulated. */
  actualChangeBaseUnits?: string | null
  /** True when change displayed is an estimate rather than verified on-chain delta. */
  changeIsEstimated?: boolean
  /** Actual input token amount spent in base units from `getTransaction`, or `null` when unavailable. */
  actualInputSpentBaseUnits?: string | null
  /** Actual input token amount spent formatted in UI units, or `null` when unavailable. */
  actualInputSpentUi?: string | null
  /** Estimated input token amount in base units from the Jupiter quote. */
  estimatedInputSpentBaseUnits?: string | null
  /** Estimated input token amount formatted in UI units. */
  estimatedInputSpentUi?: string | null
  /** True when input spent displayed is an estimate rather than verified on-chain delta. */
  inputSpentIsEstimated?: boolean
  /** Human-readable detail for `failed` or `unknown` outcomes. */
  errorMessage?: string | null
  /** Populated when the payment ran via the non-atomic two-transaction fallback (Swap + Transfer). */
  twoTxFallback?: TwoTxFallbackSummary | null
  /** Populated when the payment was split over two coins (see `executeSplitPayment`). */
  split?: { legs: SplitLegResult[] } | null
  simulationResult?: unknown
}
