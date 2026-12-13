/**
 * Shared API contract between the tailpay mobile app and the proxy.
 * Any change here MUST be reflected in docs/proxy-api.md.
 */

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'INVALID_JSON'
  | 'PAYLOAD_TOO_LARGE'
  | 'RPC_METHOD_FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'UPSTREAM_NOT_CONFIGURED'
  | 'UPSTREAM_BAD_REQUEST'
  | 'UPSTREAM_RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'INTERNAL_ERROR'

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode
    message: string
  }
}

/* -------------------------------------------------------------------------- */
/* GET /health                                                                */
/* -------------------------------------------------------------------------- */

export interface HealthResponse {
  status: 'ok'
  uptimeSeconds: number
  services: {
    coingecko: boolean
    jupiter: boolean
    rpc: boolean
  }
}

/* -------------------------------------------------------------------------- */
/* GET /cg/prices?addresses=...                                               */
/* Upstream: GET /onchain/simple/networks/solana/token_price/{addresses}      */
/* -------------------------------------------------------------------------- */

export interface CgPricesQuery {
  /** Comma-separated Solana SPL token mint addresses (base58). */
  addresses: string
}

export interface TokenPriceData {
  priceUsd: string | null
  h24VolumeUsd: string | null
  h24PriceChangePercentage: string | null
  totalReserveInUsd: string | null
}

export interface CgPricesResponse {
  network: 'solana'
  prices: Record<string, TokenPriceData>
  cached: boolean
}

/* -------------------------------------------------------------------------- */
/* GET /cg/pools?addresses=...                                                */
/* Upstream: GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools */
/* -------------------------------------------------------------------------- */

export interface CgPoolsQuery {
  /** Comma-separated Solana SPL token mint addresses (base58). */
  addresses: string
}

export interface PoolPriceChangePercentage {
  m5: string | null
  m15: string | null
  m30: string | null
  h1: string | null
  h6: string | null
  h24: string | null
  /**
   * CoinGecko Onchain API pool attributes only return up to h24.
   * Always null from this endpoint; 7d trend requires OHLCV or /coins/markets for listed tokens.
   */
  d7: null
}

export interface PoolData {
  poolAddress: string
  name: string | null
  dex: string | null
  reserveInUsd: string | null
  volume24hUsd: string | null
  poolCreatedAt: string | null
  priceChangePercentage: PoolPriceChangePercentage
}

export interface TokenPoolsData {
  address: string
  name: string | null
  symbol: string | null
  decimals: number | null
  /** HTTPS image URL from coin-images.coingecko.com or assets.coingecko.com, else null. */
  imageUrl: string | null
  coingeckoCoinId: string | null
  priceUsd: string | null
  totalReserveInUsd: string | null
  volume24hUsd: string | null
  topPools: PoolData[]
}

export interface CgPoolsResponse {
  network: 'solana'
  tokens: Record<string, TokenPoolsData>
  cached: boolean
}

/* -------------------------------------------------------------------------- */
/* GET /cg/fiat?vs=usd,eur,try                                                */
/* Upstream: GET /simple/price?ids=usd-coin&vs_currencies={vs}                */
/* -------------------------------------------------------------------------- */

export interface CgFiatQuery {
  /** Comma-separated fiat currency codes from the allowlist ("usd", "eur", "try"). Defaults to "usd,eur,try". */
  vs?: string
}

export interface CgFiatResponse {
  base: 'usd-coin'
  rates: Record<string, number>
  lastUpdatedAt: number | null
  cached: boolean
}

/* -------------------------------------------------------------------------- */
/* GET /jup/build                                                             */
/* Upstream: GET /swap/v2/build (ExactIn only, no cache)                      */
/* -------------------------------------------------------------------------- */

export interface JupBuildQuery {
  /** Wallet public key initiating the swap (base58). */
  taker: string
  /** Input token mint address (base58, must differ from outputMint). */
  inputMint: string
  /** Output token mint address (must be mainnet USDC: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v). */
  outputMint: string
  /** Input amount in base units (positive integer string <= u64 max). */
  amount: string
  /** Slippage tolerance in basis points (integer 0..500). */
  slippageBps?: string
  /** Maximum accounts for swap route (one of: 20, 30, 40, 64). */
  maxAccounts?: string
}

export interface JupAccountMeta {
  pubkey: string
  isSigner: boolean
  isWritable: boolean
}

export interface JupInstruction {
  programId: string
  accounts: JupAccountMeta[]
  data: string
}

export interface JupSwapInfo {
  ammKey: string
  label?: string
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  feeAmount?: string
  feeMint?: string
}

export interface JupRoutePlanStep {
  swapInfo: JupSwapInfo
  percent: number
  bps: number
  usdValue?: number
}

export interface JupBlockhashWithMetadata {
  blockhash: number[]
  lastValidBlockHeight: number
  fetchedAt?: {
    secs_since_epoch: number
    nanos_since_epoch: number
  }
}

export interface JupBuildResponse {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  swapMode: string
  slippageBps: number
  priceImpactPct?: string
  routePlan: JupRoutePlanStep[]
  computeBudgetInstructions: JupInstruction[]
  setupInstructions: JupInstruction[]
  swapInstruction: JupInstruction
  cleanupInstruction: JupInstruction | null
  otherInstructions: JupInstruction[]
  tipInstruction?: JupInstruction | null
  addressesByLookupTableAddress: Record<string, string[]> | null
  transactionVersion?: 0 | 1
  computeUnitPrice?: string
  blockhashWithMetadata: JupBlockhashWithMetadata
}

/* -------------------------------------------------------------------------- */
/* POST /rpc                                                                  */
/* Upstream: POST SOLANA_RPC_URL (allowlisted methods only, no cache)         */
/* -------------------------------------------------------------------------- */

/**
 * Solana JSON-RPC methods allowed by the proxy.
 * Note: Address Lookup Table (ALT) reads use `getMultipleAccounts` (capped at 10 keys).
 * Batch JSON-RPC requests are rejected; only single JSON-RPC 2.0 requests are accepted.
 */
export const ALLOWED_RPC_METHODS = [
  'getBalance',
  'getBlockHeight',
  'getTokenAccountsByOwner',
  'getLatestBlockhash',
  'simulateTransaction',
  'sendTransaction',
  'getSignaturesForAddress',
  'getTransaction',
  'getMultipleAccounts',
  'getSignatureStatuses',
] as const

export type AllowedRpcMethod = (typeof ALLOWED_RPC_METHODS)[number]

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id: string | number | null
  method: AllowedRpcMethod
  params?: unknown[]
}

export type RpcRequestBody = JsonRpcRequest

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result: unknown
}

export interface JsonRpcErrorObject {
  code: number
  message: string
  data?: unknown
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0'
  id: string | number | null
  error: JsonRpcErrorObject
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse

export type RpcResponseBody = JsonRpcResponse
