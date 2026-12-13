/**
 * Payments that use the payer's own USDC (docs/TECHNICAL.md "Paying with USDC"). Both are one atomic
 * transaction, so a failure never leaves a payment half done.
 *
 * - Direct: the wallet holds enough USDC; a plain transfer, no swap.
 * - Top-up: the wallet's USDC covers part of the payment and one coin is swapped for the rest, in the
 *   same transaction as the transfer.
 */
import {
  appendTransactionMessageInstructions,
  address,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase64Decoder,
  getTransactionEncoder,
  type Instruction,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
} from '@solana/kit'
import { proxyClient } from '@/src/api/proxyClient'
import { isLockedToken } from '@/src/engine/constants'
import { formatBaseUnitsDecimal } from '@/src/payment/balanceMath'
import {
  assertInputAmountWithinDrift,
  DEFAULT_MAX_FRESHNESS_ATTEMPTS,
  DEFAULT_MAX_QUOTE_AGE_MS,
  PaymentFlowAbortedError,
  readPayerUsdcBalanceBaseUnits,
  resolveSelectedTokenMetadata,
  resolveUsdcPaymentRequest,
  type ExecuteConfirmPaymentParams,
} from '@/src/payment/confirmFlow'
import {
  assertWithinLiveUsdcCap,
  buildRecipientTransferInstructions,
  getDefaultSimulateOnly,
  getSolscanTxUrl,
  quoteForToken,
  sendAndConfirm,
  shrinkIfTooLarge,
} from '@/src/payment/paymentFlow'
import {
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
  USDC_DECIMALS,
  type CompiledAtomicPayTx,
  type MaxAccountsStep,
  type PaymentExecutionResult,
} from '@/src/payment/types'
import { assertValidAddress } from '@/src/payment/validation'
import {
  assertSimulationSucceeded,
  verifyCompiledAtomicPayTx,
  verifyCompiledDirectUsdcTx,
  verifySignedAtomicPayTx,
  type VerifiedCompiledAtomicPayTx,
} from '@/src/payment/verifyTx'
import { mayHaveLanded } from '@/src/payment/splitFlow'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { assertMainnetWalletReady, formatWalletError, type WalletReadinessSnapshot } from '@/src/wallet'

/** Priority fee for a direct transfer: 100k CU × 0.1 lamport ≈ 0.00001 SOL. */
export const DIRECT_TRANSFER_MICRO_LAMPORTS_PER_CU = 100_000n

const COMPUTE_BUDGET_PROGRAM = address('ComputeBudget111111111111111111111111111111')
const base64Decoder = getBase64Decoder()
const transactionEncoder = getTransactionEncoder()

/** ComputeBudget SetComputeUnitPrice: discriminator 3, then the price as a little-endian u64. */
function computeUnitPriceInstruction(microLamports: bigint): Instruction {
  const data = new Uint8Array(9)
  data[0] = 3
  new DataView(data.buffer).setBigUint64(1, microLamports, true)
  return { accounts: [], data, programAddress: COMPUTE_BUDGET_PROGRAM }
}

export interface UsdcTopUp {
  /** The coin swapped for the part the USDC doesn't cover. */
  mint: string
  tokenMetadata?: { decimals?: number | null; priceUsd?: number | null }
  /** USDC base units the coin pays for; the payer's USDC pays the rest. */
  shareBaseUnits: bigint
  /** Confirmed input base units from the quote shown to the user before sending. */
  confirmedInputAmountBaseUnits?: bigint
}

export interface ExecuteUsdcPaymentParams extends Omit<
  ExecuteConfirmPaymentParams,
  'selectedTokenMint' | 'tokenMetadata' | 'maxAccounts'
> {
  /** Omitted: pay entirely from USDC. */
  topUp?: UsdcTopUp
}

export async function executeUsdcPayment(params: ExecuteUsdcPaymentParams): Promise<PaymentExecutionResult> {
  const simulateOnly = params.simulateOnly ?? getDefaultSimulateOnly()
  const client = params.client ?? proxyClient
  const delayFn = params.delayFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const nowFn = params.nowFn ?? Date.now
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const maxQuoteAgeMs = params.maxQuoteAgeMs ?? DEFAULT_MAX_QUOTE_AGE_MS
  const maxAttempts = params.maxFreshnessAttempts ?? DEFAULT_MAX_FRESHNESS_ATTEMPTS

  const readWallet = (): WalletReadinessSnapshot =>
    params.getCurrentWallet ? params.getCurrentWallet() : { account: params.wallet.account, chain: params.wallet.chain }
  const assertActive = (expectedPayer?: Address): void => {
    if (params.isAborted?.()) throw new PaymentFlowAbortedError()
    if (expectedPayer !== undefined && assertMainnetWalletReady(readWallet()).address !== expectedPayer) {
      throw new Error('Connected wallet account changed mid-flow. Please review and confirm again.')
    }
  }

  assertActive()
  const payer = assertValidAddress(assertMainnetWalletReady(readWallet()).address, 'payer')
  const request = resolveUsdcPaymentRequest(params.request)
  const total = request.transferAmountBaseUnits
  if (!simulateOnly) assertWithinLiveUsdcCap(total, params.maxLiveUsdc)
  const expected = {
    outputMint: request.outputMint,
    payer,
    recipient: request.recipient,
    references: request.references,
    transferAmountBaseUnits: total,
  }

  const { topUp } = params
  if (topUp && (isLockedToken(topUp.mint) || topUp.mint === USDC_MAINNET_MINT)) {
    throw new Error(`${topUp.mint} can't top up a payment: it is locked or already USDC.`)
  }
  if (topUp && (topUp.shareBaseUnits <= 0n || topUp.shareBaseUnits >= total)) {
    throw new Error(`The coin's share (${topUp.shareBaseUnits}) must be above 0 and below the payment (${total}).`)
  }
  const fromUsdc = topUp ? total - topUp.shareBaseUnits : total

  params.onProgress?.('checking')
  const usdcBalance = await readPayerUsdcBalanceBaseUnits(client, payer)
  if (usdcBalance < fromUsdc) {
    const have = formatBaseUnitsDecimal(usdcBalance, USDC_DECIMALS, { minFractionDigits: 2 })
    const need = formatBaseUnitsDecimal(fromUsdc, USDC_DECIMALS, { minFractionDigits: 2 })
    throw new Error(`Your wallet has ${have} USDC; this payment needs ${need} USDC from it.`)
  }
  assertActive(payer)

  let ready: {
    tx: CompiledAtomicPayTx | null
    verified: VerifiedCompiledAtomicPayTx
    lastValidBlockHeight: bigint
  } | null = null
  const meta = topUp
    ? resolveSelectedTokenMetadata(topUp.mint, { liveMetadata: topUp.tokenMetadata, useMocks: params.useMocks })
    : null

  if (!topUp) {
    const latest = await client.rpc<{ value?: { blockhash?: unknown; lastValidBlockHeight?: unknown } }>(
      'getLatestBlockhash',
      [{ commitment: 'confirmed' }],
    )
    const hash = latest?.value?.blockhash
    const height = latest?.value?.lastValidBlockHeight
    if (typeof hash !== 'string' || typeof height !== 'number' || !Number.isSafeInteger(height)) {
      throw new Error('Could not get a recent blockhash for the payment.')
    }
    const [createAta, transfer] = await buildRecipientTransferInstructions({
      payer,
      recipient: request.recipient,
      references: request.references,
      transferAmountBaseUnits: total,
    })
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(payer, m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: blockhash(hash), lastValidBlockHeight: BigInt(height) },
          m,
        ),
      (m) => setTransactionMessageComputeUnitLimit(DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT, m),
      (m) =>
        appendTransactionMessageInstructions(
          [computeUnitPriceInstruction(DIRECT_TRANSFER_MICRO_LAMPORTS_PER_CU), createAta, transfer],
          m,
        ),
    )
    const wire = transactionEncoder.encode(compileTransaction(message))
    const compiled = { byteLength: wire.byteLength, serializedBase64: base64Decoder.decode(wire) }
    const verified = await verifyCompiledDirectUsdcTx(compiled, expected)
    assertSimulationSucceeded(
      await client.rpc('simulateTransaction', [
        compiled.serializedBase64,
        { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
      ]),
      'Pre-sign USDC payment simulation',
    )
    ready = { lastValidBlockHeight: BigInt(height), tx: null, verified }
  } else {
    let maxAccounts: MaxAccountsStep = 64
    let baselineInput: bigint | null = topUp.confirmedInputAmountBaseUnits ?? null
    for (let attempt = 1; attempt <= maxAttempts && !ready; attempt++) {
      assertActive(payer)
      params.onProgress?.('quoting')
      if (attempt > 1) await delayFn(retryDelayMs)
      const quoteParams = {
        client,
        delayFn,
        inputDecimals: meta!.decimals,
        inputMint: topUp.mint,
        inputPriceUsd: meta!.priceUsd,
        maxAccounts,
        nowFn,
        outputMint: request.outputMint,
        requiredOutputBaseUnits: topUp.shareBaseUnits,
        retryDelayMs,
        slippageBps: params.slippageBps,
        taker: payer,
      }
      const initialQuote = await quoteForToken(quoteParams)
      const initialIn = BigInt(initialQuote.inputAmountBaseUnits)
      if (baselineInput !== null) assertInputAmountWithinDrift(initialIn, baselineInput)
      else baselineInput = initialIn
      const tx = await shrinkIfTooLarge({
        delayFn,
        initialQuote,
        payer,
        quoteParams,
        request: request.normalizedRequest,
        retryDelayMs,
        transferAmountBaseUnits: total,
        usdcFromEarlierSwapBaseUnits: fromUsdc,
      })
      assertInputAmountWithinDrift(BigInt(tx.quote.inputAmountBaseUnits), baselineInput)
      maxAccounts = tx.maxAccounts
      if (nowFn() - tx.quote.quotedAtMs >= maxQuoteAgeMs) continue
      params.onProgress?.('checking')
      const verified = await verifyCompiledAtomicPayTx(tx, expected)
      // The USDC is already in the wallet, so the whole transaction must simulate cleanly.
      assertSimulationSucceeded(
        await client.rpc('simulateTransaction', [
          tx.serializedBase64,
          { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
        ]),
        'Pre-sign swap and payment simulation',
      )
      assertActive(payer)
      if (nowFn() - tx.quote.quotedAtMs < maxQuoteAgeMs) {
        ready = {
          lastValidBlockHeight: BigInt(tx.quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight),
          tx,
          verified,
        }
      }
    }
  }
  if (!ready) throw new Error(`Quotes expired before wallet signing after ${maxAttempts} attempts; please try again.`)

  assertActive(payer)
  params.onProgress?.('signing')
  let signedPayloads: Uint8Array[]
  try {
    signedPayloads = await params.wallet.signTransactions([ready.verified.wireBytes])
  } catch (error) {
    if (params.isAborted?.()) throw new PaymentFlowAbortedError()
    throw new Error(formatWalletError(error), { cause: error })
  }
  assertActive(payer)
  const signed = await verifySignedAtomicPayTx({
    expectedMessageBytes: ready.verified.messageBytes,
    payer,
    signedPayloads,
  })

  params.onProgress?.(simulateOnly ? 'simulating' : 'sending')
  const quote = ready.tx?.quote
  const { lastValidBlockHeight } = ready
  let result: PaymentExecutionResult
  try {
    result = await sendAndConfirm({
      client,
      confirmTimeoutMs: params.confirmTimeoutMs,
      delayFn,
      estimatedChangeBaseUnits: quote?.estimatedChangeBaseUnits ?? '0',
      // Direct: what leaves the wallet is the USDC itself. Top-up: the coin that was swapped.
      estimatedInputAmountBaseUnits: quote?.inputAmountBaseUnits ?? total.toString(),
      expectedSignature: signed.signatureBase58,
      inputDecimals: meta?.decimals ?? USDC_DECIMALS,
      inputMint: topUp?.mint ?? USDC_MAINNET_MINT,
      lastValidBlockHeight,
      nowFn,
      onSubmitted: (info) => {
        params.onSubmitted?.(info)
        params.onProgress?.('confirming')
      },
      payer,
      pollIntervalMs: params.pollIntervalMs,
      shouldStopResending: () => Boolean(params.isAborted?.()),
      signedTransactionBase64: signed.signedTransactionBase64,
      simulateOnly,
    })
  } catch (error) {
    // Rejected before sending: nothing left the wallet, so it fails like any payment.
    if (!mayHaveLanded(error)) throw error
    // It may be on-chain: never report "nothing was spent" and offer a retry that could pay twice.
    return {
      errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
      estimatedChangeUsdc: formatBaseUnitsDecimal(BigInt(quote?.estimatedChangeBaseUnits ?? '0'), USDC_DECIMALS, {
        minFractionDigits: 2,
      }),
      signature: signed.signatureBase58,
      simulated: false,
      solscanUrl: getSolscanTxUrl(signed.signatureBase58),
      status: 'unknown',
    }
  }
  // The on-chain USDC change also includes the USDC this payment used, so for a top-up it can't show
  // the swap's change: keep the quote's estimate instead. A direct payment has no change.
  return topUp ? { ...result, actualChangeBaseUnits: null, actualChangeUsdc: null, changeIsEstimated: true } : result
}
