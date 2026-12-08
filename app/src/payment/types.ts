import { JupBuildResponse } from '@/src/api/contract'
import { ProxyClient } from '@/src/api/proxyClient'
import { SolanaPayTransferRequest } from '@/src/solanaPay/types'

/** Maximum serialized Solana transaction size in bytes. */
export const MAX_TX_SIZE_BYTES = 1232

/** Retry ladder for Jupiter `maxAccounts` when a compiled v0 tx exceeds MAX_TX_SIZE_BYTES. */
export const MAX_ACCOUNTS_LADDER = [64, 40, 30, 20] as const

export type MaxAccountsStep = (typeof MAX_ACCOUNTS_LADDER)[number]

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
}

export interface CompiledAtomicPayTx {
  /** Base64-encoded unsigned v0 transaction (stub payload in skeleton). */
  serializedBase64: string
  /** Serialized byte length of the compiled v0 transaction. */
  byteLength: number
  /** `maxAccounts` value used to build the underlying Jupiter swap. */
  maxAccounts: MaxAccountsStep
  /** Quote snapshot embedded into this transaction. */
  quote: TokenPaymentQuote
}

export interface ShrinkIfTooLargeParams {
  tx: CompiledAtomicPayTx
  quoteParams: QuoteForTokenParams
  request: SolanaPayTransferRequest
  transferAmountBaseUnits: bigint
}

export interface RefreshQuoteParams {
  currentQuote: TokenPaymentQuote
  quoteParams: QuoteForTokenParams
  /** Max age in milliseconds before a quote is considered stale (default 15_000 ms). */
  maxAgeMs?: number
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
