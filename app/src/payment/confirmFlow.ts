import { address, assertIsBlockhash, getBase58Encoder, type Address } from '@solana/kit'
import type { JupBlockhashWithMetadata } from '@/src/api/contract'
import { proxyClient, ProxyClient } from '@/src/api/proxyClient'
import { MOCK_MARKET_SNAPSHOTS, MOCK_WALLET_HOLDINGS } from '@/src/engine'
import { isLockedToken } from '@/src/engine/constants'
import { formatBaseUnitsDecimal } from '@/src/payment/balanceMath'
import {
  assertWithinLiveUsdcCap,
  buildTransferOnlyTx,
  getDefaultSimulateOnly,
  quoteForToken,
  refreshQuoteBeforeSign,
  sendAndConfirm,
  shrinkIfTooLarge,
  shrinkSwapOnlyIfTooLarge,
} from '@/src/payment/paymentFlow'
import {
  CompiledAtomicPayTx,
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  DelayFn,
  MAX_REQUOTE_INPUT_DRIFT_BPS,
  MaxAccountsStep,
  PaymentExecutionResult,
  PRICE_MOVED_REVIEW_MESSAGE,
  QuoteForTokenParams,
  TokenPaymentQuote,
  TransactionTooLargeError,
  TwoTxFallbackRequiredError,
  TwoTxStepSummary,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
  USDC_DECIMALS,
} from '@/src/payment/types'
import { assertValidAddress, assertValidTransferAmount, parseDecimalToBaseUnits } from '@/src/payment/validation'
import {
  assertSimulationSucceeded,
  isExpectedSimulateOnlyTransferInsufficientFunds,
  verifyCompiledAtomicPayTx,
  verifyCompiledSwapOnlyTx,
  verifyCompiledTransferOnlyTx,
  VerifiedCompiledAtomicPayTx,
  verifySignedAtomicPayTx,
} from '@/src/payment/verifyTx'
import { SolanaPayTransferRequest, USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { assertMainnetWalletReady, formatWalletError, WalletAccount, WalletReadinessSnapshot } from '@/src/wallet'

/** Default USDC payment amount when a bare Solana Pay request omits `amount`. */
export const DEFAULT_PAYMENT_AMOUNT_USDC = '0.10'

/** Maximum age of a Jupiter quote right before opening the wallet for signing. */
export const DEFAULT_MAX_QUOTE_AGE_MS = 15_000

/** Maximum bounded attempts to produce a fresh quote + pre-checked tx before signing. */
export const DEFAULT_MAX_FRESHNESS_ATTEMPTS = 3

export type ConfirmPaymentStage = 'quoting' | 'checking' | 'signing' | 'simulating' | 'sending' | 'confirming'

export const CONFIRM_STAGE_LABELS: Record<ConfirmPaymentStage, string> = {
  checking: 'Checking transaction...',
  confirming: 'Confirming on-chain...',
  quoting: 'Getting quote...',
  sending: 'Sending transaction...',
  signing: 'Waiting for wallet...',
  simulating: 'Simulating...',
}

export interface SubmittedLiveTransaction {
  signature: string
  solscanUrl: string
  submittedAtMs: number
}

let lastSubmittedLiveTx: SubmittedLiveTransaction | null = null

/** Returns the most recently submitted live transaction signature so status is not lost if a screen unmounts. */
export function getLastSubmittedLiveTx(): SubmittedLiveTransaction | null {
  return lastSubmittedLiveTx
}

/** Clears the cached last submitted live transaction (for reset/tests). */
export function clearLastSubmittedLiveTx(): void {
  lastSubmittedLiveTx = null
}

/** Thrown when the confirm payment flow is abandoned (e.g. screen unmounted) before completion. */
export class PaymentFlowAbortedError extends Error {
  constructor(message = 'Payment confirmation flow was cancelled.') {
    super(message)
    this.name = 'PaymentFlowAbortedError'
  }
}

export interface ResolvedUsdcPaymentRequest {
  recipient: Address
  outputMint: Address
  amountUsdc: string
  amountDisplay: string
  isDefaultAmount: boolean
  transferAmountBaseUnits: bigint
  references: Address[]
  normalizedRequest: SolanaPayTransferRequest
}

export interface ResolvedTokenMetadata {
  decimals: number
  priceUsd: number
}

export interface ConfirmWalletSigner {
  account?: WalletAccount | null
  chain: string
  signTransactions: (transactions: Uint8Array[]) => Promise<Uint8Array[]>
}

export const SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE =
  "Practice mode doesn't send the swap (Tx 1), so the payment (Tx 2) was checked but not signed: it needs the swap's USDC."

export interface ExecuteTwoTxFallbackParams extends ExecuteConfirmPaymentParams {
  /** Optional fresh quote from the failed atomic attempt (e.g. `TwoTxFallbackRequiredError.lastQuote`). */
  initialQuote?: TokenPaymentQuote
}

/** True when a `simulateTransaction` result succeeded in full. */
function simulationSucceeded(simulationResult: unknown): boolean {
  try {
    assertSimulationSucceeded(simulationResult)
    return true
  } catch {
    return false
  }
}

/** Converts a `getLatestBlockhash` RPC result into the Jupiter blockhash shape the builders take. */
export function parseLatestBlockhash(response: unknown): JupBlockhashWithMetadata {
  const value = response !== null && typeof response === 'object' ? (response as { value?: unknown }).value : undefined
  const { blockhash, lastValidBlockHeight } =
    value !== null && typeof value === 'object'
      ? (value as { blockhash?: unknown; lastValidBlockHeight?: unknown })
      : { blockhash: undefined, lastValidBlockHeight: undefined }
  if (typeof blockhash !== 'string') {
    throw new Error('getLatestBlockhash returned no blockhash.')
  }
  assertIsBlockhash(blockhash)
  const height = typeof lastValidBlockHeight === 'bigint' ? Number(lastValidBlockHeight) : lastValidBlockHeight
  if (typeof height !== 'number' || !Number.isSafeInteger(height) || height < 0) {
    throw new Error(`getLatestBlockhash returned an invalid lastValidBlockHeight: ${String(lastValidBlockHeight)}`)
  }
  return { blockhash: Array.from(getBase58Encoder().encode(blockhash)), lastValidBlockHeight: height }
}

/** Reads total confirmed USDC balance in base units across the payer's token accounts. */
export async function readPayerUsdcBalanceBaseUnits(client: ProxyClient, payer: Address): Promise<bigint> {
  const response = await client.rpc('getTokenAccountsByOwner', [
    payer,
    { mint: USDC_MAINNET_MINT },
    { commitment: 'confirmed', encoding: 'jsonParsed' },
  ])

  if (!response || typeof response !== 'object') {
    throw new Error('Failed to read payer USDC balance: empty RPC response')
  }
  const value = (response as { value?: unknown }).value
  if (!Array.isArray(value)) {
    throw new Error('Failed to read payer USDC balance: invalid getTokenAccountsByOwner response')
  }

  let total = 0n
  for (const item of value) {
    const amountRaw = (
      item as {
        account?: { data?: { parsed?: { info?: { tokenAmount?: { amount?: unknown } } } } }
      }
    )?.account?.data?.parsed?.info?.tokenAmount?.amount
    if (typeof amountRaw === 'string' && /^\d+$/.test(amountRaw)) {
      total += BigInt(amountRaw)
    }
  }
  return total
}
export interface ExecuteConfirmPaymentParams {
  request: SolanaPayTransferRequest
  selectedTokenMint: string
  wallet: ConfirmWalletSigner
  /** Live getter checked before/after async steps to detect disconnect, account switch, or network change. */
  getCurrentWallet?: () => WalletReadinessSnapshot
  /** Checked before opening wallet and across async steps to stop abandoned/unmounted flows. */
  isAborted?: () => boolean
  /** Progress stage callback for thin UI status text. */
  onProgress?: (stage: ConfirmPaymentStage) => void
  /** Called immediately once a live transaction is submitted so the signature is preserved even on unmount. */
  onSubmitted?: (info: { signature: string; solscanUrl: string }) => void
  /** Explicit simulate-only flag (defaults to `getDefaultSimulateOnly()`, which defaults to `true`). */
  simulateOnly?: boolean
  /** Override for `EXPO_PUBLIC_MAX_LIVE_USDC` safety cap (live mode only; ignored in simulate mode). */
  maxLiveUsdc?: string
  /** Live token metadata (real decimals and USD price) from the wallet's holdings. */
  tokenMetadata?: { decimals?: number | null; priceUsd?: number | null }
  /**
   * Confirmed input token amount (in base units) shown to the user before sending.
   * If a fresh sending re-quote requires >5% more input, the flow fails safely so the user can review.
   */
  confirmedInputAmountBaseUnits?: bigint
  /** Override for `EXPO_PUBLIC_USE_MOCKS` check in `resolveSelectedTokenMetadata`. */
  useMocks?: boolean
  client?: ProxyClient
  maxAccounts?: MaxAccountsStep
  slippageBps?: number
  maxQuoteAgeMs?: number
  maxFreshnessAttempts?: number
  retryDelayMs?: number
  pollIntervalMs?: number
  confirmTimeoutMs?: number
  delayFn?: DelayFn
  nowFn?: () => number
}

function defaultDelay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Fails safely if a fresh sending re-quote requires more than 5% more input token base units
 * than the amount the user reviewed and confirmed.
 */
export function assertInputAmountWithinDrift(freshInputBaseUnits: bigint, confirmedInputBaseUnits: bigint): void {
  if (confirmedInputBaseUnits <= 0n) {
    return
  }
  if (freshInputBaseUnits * 10_000n > confirmedInputBaseUnits * (10_000n + MAX_REQUOTE_INPUT_DRIFT_BPS)) {
    throw new Error(PRICE_MOVED_REVIEW_MESSAGE)
  }
}

export function isUseMocksEnabled(rawEnv: string | undefined = process.env.EXPO_PUBLIC_USE_MOCKS): boolean {
  return rawEnv?.trim().toLowerCase() === 'true'
}

/**
 * Validates a parsed Solana Pay transfer request for mainnet USDC payments and computes the
 * single source of truth for both display text and `transferAmountBaseUnits` using exact
 * string/BigInt decimal parsing (no floating point).
 *
 * Per Solana Pay spec, an `amount` without `spl-token` means native SOL and MUST be rejected
 * rather than silently reinterpreted as USDC. A bare request with no `amount` and no `spl-token`
 * may still use the default `0.10 USDC`.
 */
export function resolveUsdcPaymentRequest(request: SolanaPayTransferRequest): ResolvedUsdcPaymentRequest {
  const recipient = assertValidAddress(request.recipient, 'recipient')
  const references = request.references.map((ref, idx) => assertValidAddress(ref, `request.references[${idx}]`))
  const usdcMint = address(USDC_MAINNET_MINT)

  if (request.splToken !== undefined) {
    const splToken = assertValidAddress(request.splToken, 'request.splToken')
    if (splToken !== usdcMint) {
      throw new Error(`Only mainnet USDC payments are supported; received unsupported token mint (${splToken}).`)
    }
  } else if (request.amount !== undefined) {
    throw new Error(
      'Native SOL payment requests (amount without spl-token) are not supported; scan a USDC Solana Pay request instead.',
    )
  }

  const isDefaultAmount = request.amount === undefined
  const amountUsdc = request.amount ?? DEFAULT_PAYMENT_AMOUNT_USDC
  const transferAmountBaseUnits = parseDecimalToBaseUnits(amountUsdc, USDC_DECIMALS)
  assertValidTransferAmount(transferAmountBaseUnits)

  return {
    amountDisplay: isDefaultAmount ? `${amountUsdc} USDC (default)` : `${amountUsdc} USDC`,
    amountUsdc,
    isDefaultAmount,
    normalizedRequest: {
      ...request,
      recipient,
      references,
    },
    outputMint: usdcMint,
    recipient,
    references,
    transferAmountBaseUnits,
  }
}

function assertValidTokenMetadata(
  mint: string,
  decimals: number | null | undefined,
  priceUsd: number | null | undefined,
): ResolvedTokenMetadata {
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Missing or invalid token decimals for ${mint}.`)
  }
  if (typeof priceUsd !== 'number' || !Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new Error(`Missing or invalid USD price for ${mint}.`)
  }
  return { decimals, priceUsd }
}

/**
 * Token metadata adapter: uses the live `decimals` and `priceUsd` it is given. Never falls back to
 * arbitrary defaults like `?? 6` or `?? 1`.
 * Mock holdings/snapshots are only allowed when `EXPO_PUBLIC_USE_MOCKS=true`.
 */
export function resolveSelectedTokenMetadata(
  mint: string,
  options?: {
    liveMetadata?: { decimals?: number | null; priceUsd?: number | null }
    useMocks?: boolean
  },
): ResolvedTokenMetadata {
  assertValidAddress(mint, 'selectedTokenMint')

  if (options?.liveMetadata) {
    return assertValidTokenMetadata(mint, options.liveMetadata.decimals, options.liveMetadata.priceUsd)
  }

  const useMocks = options?.useMocks ?? isUseMocksEnabled()
  if (!useMocks) {
    throw new Error('Token data not available yet for live mode (missing decimals and USD price).')
  }

  const holding = MOCK_WALLET_HOLDINGS.find((item) => item.mint === mint)
  const market = MOCK_MARKET_SNAPSHOTS[mint]
  return assertValidTokenMetadata(mint, holding?.decimals, market?.priceUsd)
}

/**
 * Orchestrates the full confirm-screen payment pipeline:
 * 1. Guard live mode (throws before touching the wallet) + require connected `solana:mainnet` wallet.
 * 2. Validate USDC Solana Pay request & resolve token metadata (no silent defaults).
 * 3. Quote -> refresh if stale -> `shrinkIfTooLarge({ initialQuote })` with bounded freshness rebuilds.
 * 4. Pre-sign unsigned `simulateTransaction` (`sigVerify: false`) via proxy `/rpc`.
 * 5. Decode and verify compiled v0 transaction matches the on-screen payment request.
 * 6. Request exactly one MWA signature via `wallet.signTransactions` (never `sendTransactions`).
 * 7. Verify returned message bytes are identical and Ed25519 signature is valid for payer.
 * 8. Pass signed bytes to `sendAndConfirm` (`simulateTransaction` with `sigVerify: true` in simulate mode).
 */
export async function executeConfirmPayment(params: ExecuteConfirmPaymentParams): Promise<PaymentExecutionResult> {
  const simulateOnly = params.simulateOnly ?? getDefaultSimulateOnly()
  const client = params.client ?? proxyClient
  const delayFn = params.delayFn ?? defaultDelay
  const nowFn = params.nowFn ?? Date.now
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const maxQuoteAgeMs = params.maxQuoteAgeMs ?? DEFAULT_MAX_QUOTE_AGE_MS
  const maxFreshnessAttempts = params.maxFreshnessAttempts ?? DEFAULT_MAX_FRESHNESS_ATTEMPTS

  if (!Number.isInteger(maxFreshnessAttempts) || maxFreshnessAttempts < 1) {
    throw new Error(`maxFreshnessAttempts must be an integer >= 1, got ${maxFreshnessAttempts}`)
  }

  const readWalletSnapshot = (): WalletReadinessSnapshot =>
    params.getCurrentWallet ? params.getCurrentWallet() : { account: params.wallet.account, chain: params.wallet.chain }

  const assertActive = (expectedPayer?: Address): void => {
    if (params.isAborted?.()) {
      throw new PaymentFlowAbortedError()
    }
    if (expectedPayer !== undefined) {
      const current = assertMainnetWalletReady(readWalletSnapshot())
      if (current.address !== expectedPayer) {
        throw new Error('Connected wallet account changed mid-flow. Please review and confirm again.')
      }
    }
  }

  assertActive()
  const initialAccount = assertMainnetWalletReady(readWalletSnapshot())
  const payer = assertValidAddress(initialAccount.address, 'payer')

  const resolvedRequest = resolveUsdcPaymentRequest(params.request)
  if (!simulateOnly) {
    assertWithinLiveUsdcCap(resolvedRequest.transferAmountBaseUnits, params.maxLiveUsdc)
  }

  if (isLockedToken(params.selectedTokenMint)) {
    throw new Error(`${params.selectedTokenMint} is locked and cannot be spent.`)
  }

  const tokenMeta = resolveSelectedTokenMetadata(params.selectedTokenMint, {
    liveMetadata: params.tokenMetadata,
    useMocks: params.useMocks,
  })

  const baseQuoteParams: QuoteForTokenParams = {
    client,
    delayFn,
    inputDecimals: tokenMeta.decimals,
    inputMint: params.selectedTokenMint,
    inputPriceUsd: tokenMeta.priceUsd,
    nowFn,
    outputMint: resolvedRequest.outputMint,
    requiredOutputBaseUnits: resolvedRequest.transferAmountBaseUnits,
    retryDelayMs,
    slippageBps: params.slippageBps,
    taker: payer,
  }

  let nextMaxAccounts: MaxAccountsStep = params.maxAccounts ?? 64
  let hasQuotedBefore = false
  let baselineInputBaseUnits: bigint | null = params.confirmedInputAmountBaseUnits ?? null
  let readyTx: CompiledAtomicPayTx | null = null
  let verifiedUnsigned: VerifiedCompiledAtomicPayTx | null = null

  const checkQuoteDrift = (quote: TokenPaymentQuote): void => {
    const freshInput = BigInt(quote.inputAmountBaseUnits)
    if (baselineInputBaseUnits !== null) {
      assertInputAmountWithinDrift(freshInput, baselineInputBaseUnits)
    } else {
      baselineInputBaseUnits = freshInput
    }
  }

  for (let attempt = 1; attempt <= maxFreshnessAttempts; attempt++) {
    assertActive(payer)
    params.onProgress?.('quoting')

    if (hasQuotedBefore) {
      await delayFn(retryDelayMs)
      assertActive(payer)
    }

    const attemptQuoteParams: QuoteForTokenParams = {
      ...baseQuoteParams,
      maxAccounts: nextMaxAccounts,
    }

    const initialQuote = await quoteForToken(attemptQuoteParams)
    hasQuotedBefore = true
    assertActive(payer)
    checkQuoteDrift(initialQuote)

    if (nowFn() - initialQuote.quotedAtMs >= maxQuoteAgeMs) {
      await delayFn(retryDelayMs)
      assertActive(payer)
    }

    const freshQuote = await refreshQuoteBeforeSign({
      currentQuote: initialQuote,
      maxAgeMs: maxQuoteAgeMs,
      nowFn,
      quoteParams: attemptQuoteParams,
    })
    assertActive(payer)
    checkQuoteDrift(freshQuote)

    let fittedTx: CompiledAtomicPayTx
    try {
      fittedTx = await shrinkIfTooLarge({
        delayFn,
        initialQuote: freshQuote,
        payer,
        quoteParams: {
          ...baseQuoteParams,
          maxAccounts: freshQuote.maxAccounts,
        },
        request: resolvedRequest.normalizedRequest,
        retryDelayMs,
        transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
      })
    } catch (error) {
      if (error instanceof TransactionTooLargeError && error.maxAccounts === 20) {
        throw new TwoTxFallbackRequiredError(error.message, {
          byteLength: error.byteLength,
          cause: error,
          lastQuote: error.lastQuote,
        })
      }
      throw error
    }
    nextMaxAccounts = fittedTx.maxAccounts
    assertActive(payer)
    checkQuoteDrift(fittedTx.quote)

    if (nowFn() - fittedTx.quote.quotedAtMs >= maxQuoteAgeMs) {
      if (attempt < maxFreshnessAttempts) {
        continue
      }
      throw new Error(`Quote expired before wallet signing after ${maxFreshnessAttempts} attempts; please try again.`)
    }

    params.onProgress?.('checking')
    const preSignSim = await client.rpc('simulateTransaction', [
      fittedTx.serializedBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
    ])
    assertActive(payer)
    assertSimulationSucceeded(preSignSim, 'Pre-sign simulation')

    const verified = await verifyCompiledAtomicPayTx(fittedTx, {
      outputMint: resolvedRequest.outputMint,
      payer,
      recipient: resolvedRequest.recipient,
      references: resolvedRequest.references,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })
    assertActive(payer)

    if (nowFn() - fittedTx.quote.quotedAtMs >= maxQuoteAgeMs) {
      if (attempt < maxFreshnessAttempts) {
        continue
      }
      throw new Error(`Quote expired before wallet signing after ${maxFreshnessAttempts} attempts; please try again.`)
    }

    readyTx = fittedTx
    verifiedUnsigned = verified
    break
  }

  if (!readyTx || !verifiedUnsigned) {
    throw new Error('Failed to prepare a verified payment transaction.')
  }

  assertActive(payer)
  params.onProgress?.('signing')

  let signedPayloads: Uint8Array[]
  try {
    signedPayloads = await params.wallet.signTransactions([verifiedUnsigned.wireBytes])
  } catch (error) {
    if (params.isAborted?.()) {
      throw new PaymentFlowAbortedError()
    }
    throw new Error(formatWalletError(error), { cause: error })
  }

  assertActive(payer)

  const verifiedSigned = await verifySignedAtomicPayTx({
    expectedMessageBytes: verifiedUnsigned.messageBytes,
    payer,
    signedPayloads,
  })

  assertActive(payer)
  params.onProgress?.(simulateOnly ? 'simulating' : 'sending')

  let submitted = false
  const result = await sendAndConfirm({
    client,
    confirmTimeoutMs: params.confirmTimeoutMs,
    delayFn,
    estimatedChangeBaseUnits: readyTx.quote.estimatedChangeBaseUnits,
    estimatedInputAmountBaseUnits: readyTx.quote.inputAmountBaseUnits,
    expectedSignature: verifiedSigned.signatureBase58,
    inputDecimals: tokenMeta.decimals,
    inputMint: params.selectedTokenMint,
    lastValidBlockHeight: BigInt(readyTx.quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight),
    nowFn,
    onSubmitted: (info) => {
      submitted = true
      lastSubmittedLiveTx = {
        signature: info.signature,
        solscanUrl: info.solscanUrl,
        submittedAtMs: nowFn(),
      }
      params.onSubmitted?.(info)
      params.onProgress?.('confirming')
    },
    payer,
    pollIntervalMs: params.pollIntervalMs,
    shouldStopResending: () => Boolean(params.isAborted?.()),
    signedTransactionBase64: verifiedSigned.signedTransactionBase64,
    simulateOnly,
  })

  if (!submitted) {
    assertActive(payer)
  }
  return result
}

/**
 * Two-transaction fallback flow (docs/TECHNICAL.md "Two-transaction fallback"):
 * Used ONLY after the atomic transaction fails to fit at `maxAccounts=20` and the user
 * explicitly confirms the non-atomic two-transaction warning.
 *
 * 1. Builds Tx A (Swap only, fitted via `64 -> 40 -> 30 -> 20`) and Tx B (Transfer only + references).
 * 2. Pre-simulates Tx A unsigned (`sigVerify: false`) and decodes/verifies BOTH A and B.
 * 3. Requests ONE wallet prompt via `wallet.signTransactions([A, B])` and verifies both signatures & bytes.
 * 4. Simulate-only: simulates signed A (`sigVerify: true`) and B (`replaceRecentBlockhash: true, sigVerify: false`),
 *    reporting honestly when B fails only due to missing A output.
 * 5. Live: sends & confirms A; only if A confirms, re-reads payer USDC balance (`getTokenAccountsByOwner`),
 *    checks B's blockhash expiry (`getBlockHeight`), simulates signed B, and sends & confirms B.
 *    Never builds/signs a new B automatically if B expires; if A lands and B does not, user keeps the USDC.
 */
export async function executeTwoTxFallbackPayment(params: ExecuteTwoTxFallbackParams): Promise<PaymentExecutionResult> {
  const simulateOnly = params.simulateOnly ?? getDefaultSimulateOnly()
  const client = params.client ?? proxyClient
  const delayFn = params.delayFn ?? defaultDelay
  const nowFn = params.nowFn ?? Date.now
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const maxQuoteAgeMs = params.maxQuoteAgeMs ?? DEFAULT_MAX_QUOTE_AGE_MS
  const maxFreshnessAttempts = params.maxFreshnessAttempts ?? DEFAULT_MAX_FRESHNESS_ATTEMPTS

  if (!Number.isInteger(maxFreshnessAttempts) || maxFreshnessAttempts < 1) {
    throw new Error(`maxFreshnessAttempts must be an integer >= 1, got ${maxFreshnessAttempts}`)
  }

  const readWalletSnapshot = (): WalletReadinessSnapshot =>
    params.getCurrentWallet ? params.getCurrentWallet() : { account: params.wallet.account, chain: params.wallet.chain }

  const assertActive = (expectedPayer?: Address): void => {
    if (params.isAborted?.()) {
      throw new PaymentFlowAbortedError()
    }
    if (expectedPayer !== undefined) {
      const current = assertMainnetWalletReady(readWalletSnapshot())
      if (current.address !== expectedPayer) {
        throw new Error('Connected wallet account changed mid-flow. Please review and confirm again.')
      }
    }
  }

  assertActive()
  const initialAccount = assertMainnetWalletReady(readWalletSnapshot())
  const payer = assertValidAddress(initialAccount.address, 'payer')

  const resolvedRequest = resolveUsdcPaymentRequest(params.request)
  if (!simulateOnly) {
    assertWithinLiveUsdcCap(resolvedRequest.transferAmountBaseUnits, params.maxLiveUsdc)
  }

  if (isLockedToken(params.selectedTokenMint)) {
    throw new Error(`${params.selectedTokenMint} is locked and cannot be spent.`)
  }

  const tokenMeta = resolveSelectedTokenMetadata(params.selectedTokenMint, {
    liveMetadata: params.tokenMetadata,
    useMocks: params.useMocks,
  })

  const baseQuoteParams: QuoteForTokenParams = {
    client,
    delayFn,
    inputDecimals: tokenMeta.decimals,
    inputMint: params.selectedTokenMint,
    inputPriceUsd: tokenMeta.priceUsd,
    nowFn,
    outputMint: resolvedRequest.outputMint,
    requiredOutputBaseUnits: resolvedRequest.transferAmountBaseUnits,
    retryDelayMs,
    slippageBps: params.slippageBps,
    taker: payer,
  }

  let nextMaxAccounts: MaxAccountsStep = params.initialQuote?.maxAccounts ?? params.maxAccounts ?? 20
  let reuseInitialQuote: TokenPaymentQuote | undefined = params.initialQuote
  let hasQuotedBefore = false
  let baselineInputBaseUnits: bigint | null =
    params.confirmedInputAmountBaseUnits ??
    (params.initialQuote ? BigInt(params.initialQuote.inputAmountBaseUnits) : null)

  let readySwapTx: CompiledAtomicPayTx | null = null
  let verifiedA: VerifiedCompiledAtomicPayTx | null = null
  let verifiedB: VerifiedCompiledAtomicPayTx | null = null

  const checkQuoteDrift = (quote: TokenPaymentQuote): void => {
    const freshInput = BigInt(quote.inputAmountBaseUnits)
    if (baselineInputBaseUnits !== null) {
      assertInputAmountWithinDrift(freshInput, baselineInputBaseUnits)
    } else {
      baselineInputBaseUnits = freshInput
    }
  }

  for (let attempt = 1; attempt <= maxFreshnessAttempts; attempt++) {
    assertActive(payer)
    params.onProgress?.('quoting')

    let startingQuote: TokenPaymentQuote
    if (reuseInitialQuote && nowFn() - reuseInitialQuote.quotedAtMs < maxQuoteAgeMs) {
      startingQuote = reuseInitialQuote
      reuseInitialQuote = undefined
      hasQuotedBefore = true
    } else {
      reuseInitialQuote = undefined
      if (hasQuotedBefore) {
        await delayFn(retryDelayMs)
        assertActive(payer)
      }
      startingQuote = await quoteForToken({
        ...baseQuoteParams,
        maxAccounts: nextMaxAccounts,
      })
      hasQuotedBefore = true
      assertActive(payer)
    }
    checkQuoteDrift(startingQuote)

    if (nowFn() - startingQuote.quotedAtMs >= maxQuoteAgeMs) {
      await delayFn(retryDelayMs)
      assertActive(payer)
    }

    const freshQuote = await refreshQuoteBeforeSign({
      currentQuote: startingQuote,
      maxAgeMs: maxQuoteAgeMs,
      nowFn,
      quoteParams: { ...baseQuoteParams, maxAccounts: startingQuote.maxAccounts },
    })
    assertActive(payer)
    checkQuoteDrift(freshQuote)

    const fittedSwapTx = await shrinkSwapOnlyIfTooLarge({
      delayFn,
      initialQuote: freshQuote,
      payer,
      quoteParams: { ...baseQuoteParams, maxAccounts: freshQuote.maxAccounts },
      request: resolvedRequest.normalizedRequest,
      retryDelayMs,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })
    nextMaxAccounts = fittedSwapTx.maxAccounts
    assertActive(payer)
    checkQuoteDrift(fittedSwapTx.quote)

    const transferTx = await buildTransferOnlyTx({
      payer,
      quote: fittedSwapTx.quote,
      request: resolvedRequest.normalizedRequest,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })

    if (nowFn() - fittedSwapTx.quote.quotedAtMs >= maxQuoteAgeMs) {
      if (attempt < maxFreshnessAttempts) {
        continue
      }
      throw new Error(`Quote expired before wallet signing after ${maxFreshnessAttempts} attempts; please try again.`)
    }

    params.onProgress?.('checking')
    // Simulate Tx A unsigned before opening the wallet.
    const preSimA = await client.rpc('simulateTransaction', [
      fittedSwapTx.serializedBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
    ])
    assertActive(payer)
    assertSimulationSucceeded(preSimA, 'Pre-sign swap (Tx 1) simulation')

    const checkedA = await verifyCompiledSwapOnlyTx(fittedSwapTx, { payer })
    const checkedB = await verifyCompiledTransferOnlyTx(transferTx, {
      outputMint: resolvedRequest.outputMint,
      payer,
      recipient: resolvedRequest.recipient,
      references: resolvedRequest.references,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })
    assertActive(payer)

    if (nowFn() - fittedSwapTx.quote.quotedAtMs >= maxQuoteAgeMs) {
      if (attempt < maxFreshnessAttempts) {
        continue
      }
      throw new Error(`Quote expired before wallet signing after ${maxFreshnessAttempts} attempts; please try again.`)
    }

    readySwapTx = fittedSwapTx
    verifiedA = checkedA
    verifiedB = checkedB
    break
  }

  if (!readySwapTx || !verifiedA || !verifiedB) {
    throw new Error('Failed to prepare verified two-transaction fallback payloads.')
  }
  const swapTx = readySwapTx

  /** One wallet prompt for exactly one transaction, whose unsigned simulation already succeeded. */
  const signAlone = async (tx: VerifiedCompiledAtomicPayTx, label: string) => {
    params.onProgress?.('signing')
    let signedPayloads: Uint8Array[]
    try {
      signedPayloads = await params.wallet.signTransactions([tx.wireBytes])
    } catch (error) {
      if (params.isAborted?.()) {
        throw new PaymentFlowAbortedError()
      }
      throw new Error(formatWalletError(error), { cause: error })
    }
    return verifySignedAtomicPayTx({ expectedMessageBytes: tx.messageBytes, label, payer, signedPayloads })
  }

  /**
   * Builds Transaction B again with a fresh blockhash (B has no swap, so no new quote is needed),
   * verifies it and simulates it unsigned. The caller decides what a failed simulation means.
   */
  const buildFreshTransferTx = async () => {
    const latest = await client.rpc<unknown>('getLatestBlockhash', [{ commitment: 'confirmed' }])
    const quote: TokenPaymentQuote = {
      ...swapTx.quote,
      jupBuild: { ...swapTx.quote.jupBuild, blockhashWithMetadata: parseLatestBlockhash(latest) },
    }
    const tx = await buildTransferOnlyTx({
      payer,
      quote,
      request: resolvedRequest.normalizedRequest,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })
    const verified = await verifyCompiledTransferOnlyTx(tx, {
      outputMint: resolvedRequest.outputMint,
      payer,
      recipient: resolvedRequest.recipient,
      references: resolvedRequest.references,
      transferAmountBaseUnits: resolvedRequest.transferAmountBaseUnits,
    })
    const simulation = await client.rpc('simulateTransaction', [
      tx.serializedBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
    ])
    return { simulation, tx, verified }
  }

  assertActive(payer)
  // Transaction A gets its own prompt. B is never signed together with A: until A lands, B cannot
  // succeed, and the wallet must never be asked to sign a transaction that is expected to fail.
  const signedA = await signAlone(verifiedA, 'swap (Tx 1)')
  assertActive(payer)

  const estimatedChangeBaseUnits = swapTx.quote.estimatedChangeBaseUnits
  const estimatedChangeUsdc =
    /^\d+$/.test(estimatedChangeBaseUnits) && BigInt(estimatedChangeBaseUnits) > 0n
      ? formatBaseUnitsDecimal(BigInt(estimatedChangeBaseUnits), USDC_DECIMALS, { minFractionDigits: 4 })
      : '0.00'
  const estimatedInputSpentBaseUnits = swapTx.quote.inputAmountBaseUnits
  const estimatedInputSpentUi = /^\d+$/.test(estimatedInputSpentBaseUnits)
    ? formatBaseUnitsDecimal(BigInt(estimatedInputSpentBaseUnits), tokenMeta.decimals)
    : null
  const lastValidBlockHeight = BigInt(swapTx.quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight)

  // Simulate-only mode: simulate signed A (sigVerify: true). B is built fresh and simulated unsigned;
  // it is signed only if that simulation succeeds in full, which it can't while A's USDC is missing.
  if (simulateOnly) {
    assertActive(payer)
    params.onProgress?.('simulating')

    const simA = await client.rpc('simulateTransaction', [
      signedA.signedTransactionBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    assertActive(payer)
    assertSimulationSucceeded(simA, 'Signed swap (Tx 1) simulation')

    const freshB = await buildFreshTransferTx()
    assertActive(payer)

    let transferSimulationNote: string | null = null
    let simB: unknown = freshB.simulation
    if (simulationSucceeded(freshB.simulation)) {
      const signedB = await signAlone(freshB.verified, 'transfer (Tx 2)')
      assertActive(payer)
      params.onProgress?.('simulating')
      simB = await client.rpc('simulateTransaction', [
        signedB.signedTransactionBase64,
        { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
      ])
      assertActive(payer)
      assertSimulationSucceeded(simB, 'Signed transfer (Tx 2) simulation')
    } else if (isExpectedSimulateOnlyTransferInsufficientFunds(freshB.simulation)) {
      // Expected: A was not sent. Never ask the wallet to sign B in this state.
      transferSimulationNote = SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE
    } else {
      assertSimulationSucceeded(freshB.simulation, 'Pre-sign transfer (Tx 2) simulation')
    }

    return {
      actualChangeBaseUnits: null,
      actualChangeUsdc: null,
      actualInputSpentBaseUnits: null,
      actualInputSpentUi: null,
      changeIsEstimated: true,
      estimatedChangeUsdc,
      estimatedInputSpentBaseUnits,
      estimatedInputSpentUi,
      inputSpentIsEstimated: true,
      signature: null,
      simulated: true,
      simulationResult: { swap: simA, transfer: simB },
      solscanUrl: null,
      status: 'confirmed',
      twoTxFallback: {
        isFallback: true,
        swapStep: {
          signature: null,
          solscanUrl: null,
          status: 'simulated',
        },
        transferSimulationNote,
        transferStep: {
          errorMessage: transferSimulationNote,
          signature: null,
          solscanUrl: null,
          status: 'simulated',
        },
        userKeepsUsdc: false,
      },
    }
  }

  // Live mode: Step 1 — Send and confirm Transaction A (Swap).
  assertActive(payer)
  params.onProgress?.('sending')

  const resultA = await sendAndConfirm({
    client,
    confirmTimeoutMs: params.confirmTimeoutMs,
    delayFn,
    estimatedChangeBaseUnits,
    estimatedInputAmountBaseUnits: estimatedInputSpentBaseUnits,
    expectedSignature: signedA.signatureBase58,
    inputDecimals: tokenMeta.decimals,
    inputMint: params.selectedTokenMint,
    lastValidBlockHeight,
    nowFn,
    onSubmitted: (info) => {
      lastSubmittedLiveTx = {
        signature: info.signature,
        solscanUrl: info.solscanUrl,
        submittedAtMs: nowFn(),
      }
      params.onSubmitted?.(info)
      params.onProgress?.('confirming')
    },
    payer,
    pollIntervalMs: params.pollIntervalMs,
    shouldStopResending: () => Boolean(params.isAborted?.()),
    signedTransactionBase64: signedA.signedTransactionBase64,
    simulateOnly: false,
  })

  // Never send Transaction B if Transaction A failed or is unknown!
  if (resultA.status !== 'confirmed') {
    return {
      ...resultA,
      twoTxFallback: {
        isFallback: true,
        swapStep: {
          errorMessage: resultA.errorMessage,
          signature: resultA.signature,
          solscanUrl: resultA.solscanUrl,
          status: resultA.status,
        },
        transferStep: {
          errorMessage:
            resultA.status === 'unknown'
              ? 'Transfer (Tx 2) was not sent because Swap (Tx 1) status is unknown.'
              : 'Transfer (Tx 2) was not sent because Swap (Tx 1) failed.',
          signature: null,
          solscanUrl: null,
          status: 'skipped',
        },
        userKeepsUsdc: false,
      },
    }
  }

  const swapStepConfirmed = {
    signature: resultA.signature,
    solscanUrl: resultA.solscanUrl,
    status: 'confirmed' as const,
  }
  /** A confirmed but B did not run or failed: the user keeps the USDC from A, the recipient is not paid. */
  const keepsUsdc = (
    msg: string,
    status: TwoTxStepSummary['status'],
    stepErrorMessage: string = msg,
  ): PaymentExecutionResult => ({
    ...resultA,
    errorMessage: msg,
    status: 'failed',
    twoTxFallback: {
      isFallback: true,
      swapStep: swapStepConfirmed,
      transferStep: {
        errorMessage: stepErrorMessage,
        signature: null,
        solscanUrl: null,
        status,
      },
      userKeepsUsdc: true,
    },
  })
  const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

  // Transaction A confirmed! From here on, if Tx B does not run or fails, the user keeps the USDC from A.
  if (params.isAborted?.()) {
    return keepsUsdc(
      'Swap (Tx 1) confirmed so you keep the USDC, but confirmation screen was closed before sending Transfer (Tx 2). The recipient was not paid.',
      'skipped',
    )
  }

  // Re-read payer's USDC balance before building Transaction B.
  let payerUsdcBalance: bigint
  try {
    payerUsdcBalance = await readPayerUsdcBalanceBaseUnits(client, payer)
  } catch (error) {
    return keepsUsdc(
      `Swap (Tx 1) confirmed so you keep the USDC, but verifying your USDC balance before Transfer (Tx 2) failed (${errorText(error)}). The recipient was not paid.`,
      'skipped',
    )
  }

  if (payerUsdcBalance < resolvedRequest.transferAmountBaseUnits) {
    const haveUsdc = formatBaseUnitsDecimal(payerUsdcBalance, USDC_DECIMALS, { minFractionDigits: 2 })
    return keepsUsdc(
      `Swap (Tx 1) confirmed so you keep your ${haveUsdc} USDC, which is below the required ${resolvedRequest.amountUsdc} USDC. Transfer (Tx 2) was not sent and the recipient was not paid.`,
      'skipped',
    )
  }

  // Step 2 — Build Transaction B now that A's USDC is in the wallet: a fresh blockhash, and an unsigned
  // simulation that must succeed in full before the wallet is asked to sign it.
  params.onProgress?.('checking')
  let freshB: Awaited<ReturnType<typeof buildFreshTransferTx>>
  try {
    freshB = await buildFreshTransferTx()
    assertSimulationSucceeded(freshB.simulation, 'Pre-sign transfer (Tx 2) simulation')
  } catch (error) {
    return keepsUsdc(
      `Swap (Tx 1) confirmed so you keep the USDC, but Transfer (Tx 2) could not be prepared (${errorText(error)}). The recipient was not paid.`,
      'skipped',
    )
  }
  if (params.isAborted?.()) {
    return keepsUsdc(
      'Swap (Tx 1) confirmed so you keep the USDC, but confirmation screen was closed before sending Transfer (Tx 2). The recipient was not paid.',
      'skipped',
    )
  }

  // Step 3 — Transaction B gets its own wallet prompt.
  let signedB: Awaited<ReturnType<typeof signAlone>>
  try {
    signedB = await signAlone(freshB.verified, 'transfer (Tx 2)')
  } catch (error) {
    return keepsUsdc(
      `Swap (Tx 1) confirmed so you keep the USDC, but Transfer (Tx 2) was not signed (${errorText(error)}). The recipient was not paid.`,
      'skipped',
    )
  }
  const lastValidBlockHeightB = BigInt(freshB.tx.quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight)

  // Check that B's blockhash has not expired while the wallet was open — never rebuild/sign a new B automatically.
  try {
    const currentBlockHeight = await client.rpc<unknown>('getBlockHeight', [{ commitment: 'confirmed' }])
    if (
      typeof currentBlockHeight === 'number' &&
      Number.isFinite(currentBlockHeight) &&
      currentBlockHeight >= 0 &&
      BigInt(Math.floor(currentBlockHeight)) > lastValidBlockHeightB
    ) {
      return keepsUsdc(
        'Swap (Tx 1) confirmed and you keep the USDC, but the payment transaction (Tx 2) blockhash expired before sending. The recipient was not paid.',
        'expired',
      )
    }
  } catch {
    // Ignore transient getBlockHeight error here; sendAndConfirm will check signed simulation & expiry.
  }

  // Step 4 — Simulate signed Tx B (`sigVerify: true`), then send & confirm Tx B.
  params.onProgress?.('sending')
  let resultB: PaymentExecutionResult
  try {
    resultB = await sendAndConfirm({
      client,
      confirmTimeoutMs: params.confirmTimeoutMs,
      delayFn,
      estimatedChangeBaseUnits,
      estimatedInputAmountBaseUnits: estimatedInputSpentBaseUnits,
      expectedSignature: signedB.signatureBase58,
      lastValidBlockHeight: lastValidBlockHeightB,
      nowFn,
      onSubmitted: (info) => {
        lastSubmittedLiveTx = {
          signature: info.signature,
          solscanUrl: info.solscanUrl,
          submittedAtMs: nowFn(),
        }
        params.onSubmitted?.(info)
        params.onProgress?.('confirming')
      },
      payer,
      pollIntervalMs: params.pollIntervalMs,
      shouldStopResending: () => Boolean(params.isAborted?.()),
      signedTransactionBase64: signedB.signedTransactionBase64,
      simulateOnly: false,
    })
  } catch (error) {
    const reason = errorText(error)
    return keepsUsdc(
      `Swap (Tx 1) confirmed and you keep the USDC, but Transfer (Tx 2) could not be sent: ${reason}. The recipient was not paid.`,
      'failed',
      reason,
    )
  }

  // Compute actual leftover USDC change: (USDC received in Tx A) - (exact transferAmountBaseUnits sent in Tx B).
  let actualChangeBaseUnits: string | null = null
  let actualChangeUsdc: string | null = null
  if (resultA.actualChangeBaseUnits !== null && resultA.actualChangeBaseUnits !== undefined) {
    const swapReceived = BigInt(resultA.actualChangeBaseUnits)
    const leftover =
      swapReceived > resolvedRequest.transferAmountBaseUnits
        ? swapReceived - resolvedRequest.transferAmountBaseUnits
        : 0n
    actualChangeBaseUnits = leftover.toString()
    actualChangeUsdc = formatBaseUnitsDecimal(leftover, USDC_DECIMALS, { minFractionDigits: 4 })
  }

  if (resultB.status === 'confirmed') {
    return {
      actualChangeBaseUnits,
      actualChangeUsdc,
      actualInputSpentBaseUnits: resultA.actualInputSpentBaseUnits ?? null,
      actualInputSpentUi: resultA.actualInputSpentUi ?? null,
      changeIsEstimated: actualChangeUsdc === null,
      errorMessage: null,
      estimatedChangeUsdc,
      estimatedInputSpentBaseUnits,
      estimatedInputSpentUi,
      inputSpentIsEstimated: resultA.inputSpentIsEstimated ?? true,
      signature: resultB.signature,
      simulated: false,
      solscanUrl: resultB.solscanUrl,
      status: 'confirmed',
      twoTxFallback: {
        isFallback: true,
        swapStep: swapStepConfirmed,
        transferStep: {
          signature: resultB.signature,
          solscanUrl: resultB.solscanUrl,
          status: 'confirmed',
        },
        userKeepsUsdc: false,
      },
    }
  }

  if (resultB.status === 'failed') {
    const msg = `Swap (Tx 1) confirmed and you keep the USDC, but Transfer (Tx 2) failed on-chain: ${resultB.errorMessage ?? 'unknown error'}. The recipient was not paid.`
    return {
      actualChangeBaseUnits: null,
      actualChangeUsdc: null,
      actualInputSpentBaseUnits: resultA.actualInputSpentBaseUnits ?? null,
      actualInputSpentUi: resultA.actualInputSpentUi ?? null,
      changeIsEstimated: true,
      errorMessage: msg,
      estimatedChangeUsdc,
      estimatedInputSpentBaseUnits,
      estimatedInputSpentUi,
      inputSpentIsEstimated: resultA.inputSpentIsEstimated ?? true,
      signature: resultB.signature,
      simulated: false,
      solscanUrl: resultB.solscanUrl,
      status: 'failed',
      twoTxFallback: {
        isFallback: true,
        swapStep: swapStepConfirmed,
        transferStep: {
          errorMessage: resultB.errorMessage,
          signature: resultB.signature,
          solscanUrl: resultB.solscanUrl,
          status: 'failed',
        },
        userKeepsUsdc: true,
      },
    }
  }

  // resultB.status === 'unknown' (blockhash expired during confirmation / 90s timeout / unmounted).
  return {
    actualChangeBaseUnits: null,
    actualChangeUsdc: null,
    actualInputSpentBaseUnits: resultA.actualInputSpentBaseUnits ?? null,
    actualInputSpentUi: resultA.actualInputSpentUi ?? null,
    changeIsEstimated: true,
    errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
    estimatedChangeUsdc,
    estimatedInputSpentBaseUnits,
    estimatedInputSpentUi,
    inputSpentIsEstimated: resultA.inputSpentIsEstimated ?? true,
    signature: resultB.signature,
    simulated: false,
    solscanUrl: resultB.solscanUrl,
    status: 'unknown',
    twoTxFallback: {
      isFallback: true,
      swapStep: swapStepConfirmed,
      transferStep: {
        errorMessage: resultB.errorMessage ?? UNKNOWN_PAYMENT_STATUS_MESSAGE,
        signature: resultB.signature,
        solscanUrl: resultB.solscanUrl,
        status: 'unknown',
      },
      userKeepsUsdc: false,
    },
  }
}
