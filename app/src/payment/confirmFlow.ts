import { address, type Address } from '@solana/kit'
import { proxyClient, ProxyClient } from '@/src/api/proxyClient'
import { MOCK_MARKET_SNAPSHOTS, MOCK_WALLET_HOLDINGS } from '@/src/engine'
import {
  assertWithinLiveUsdcCap,
  getDefaultSimulateOnly,
  quoteForToken,
  refreshQuoteBeforeSign,
  sendAndConfirm,
  shrinkIfTooLarge,
} from '@/src/payment/paymentFlow'
import {
  CompiledAtomicPayTx,
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  DelayFn,
  MaxAccountsStep,
  PaymentExecutionResult,
  QuoteForTokenParams,
  USDC_DECIMALS,
} from '@/src/payment/types'
import { assertValidAddress, assertValidTransferAmount, parseDecimalToBaseUnits } from '@/src/payment/validation'
import {
  assertSimulationSucceeded,
  verifyCompiledAtomicPayTx,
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
  /** Optional live token metadata (for when pay-flow-context carries real decimals/priceUsd). */
  tokenMetadata?: { decimals?: number | null; priceUsd?: number | null }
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
 * Isolated token metadata adapter (easy to swap once `pay-flow-context.tsx` carries live
 * `decimals` and `priceUsd`). Never falls back to arbitrary defaults like `?? 6` or `?? 1`.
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
  let readyTx: CompiledAtomicPayTx | null = null
  let verifiedUnsigned: VerifiedCompiledAtomicPayTx | null = null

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

    const fittedTx = await shrinkIfTooLarge({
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
    nextMaxAccounts = fittedTx.maxAccounts
    assertActive(payer)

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
