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

/** Maximum +1% buffer bump retries after the initial quote attempt in `quoteForToken`. */
export const DEFAULT_MAX_QUOTE_RETRIES = 5

/** Default spacing between sequential Jupiter `/jup/build` calls (1 req/s shared rate limit). */
export const DEFAULT_JUPITER_RETRY_DELAY_MS = 1_100

export type DelayFn = (ms: number) => Promise<void>

/** Thrown when a compiled v0 transaction cannot fit within Solana's v0 account or byte limits. */
export class TransactionTooLargeError extends Error {
  readonly byteLength?: number
  readonly maxAccounts?: MaxAccountsStep

  constructor(message: string, options?: { byteLength?: number; cause?: unknown; maxAccounts?: MaxAccountsStep }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'TransactionTooLargeError'
    this.byteLength = options?.byteLength
    this.maxAccounts = options?.maxAccounts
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
  /** Estimated leftover USDC ("üstü") in base units for UI display. */
  estimatedChangeBaseUnits?: string
  client?: ProxyClient
}

export interface PaymentExecutionResult {
  simulated: boolean
  signature: string | null
  solscanUrl: string | null
  estimatedChangeUsdc: string
  simulationResult?: unknown
}
