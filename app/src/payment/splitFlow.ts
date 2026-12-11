/**
 * Pays one request with two coins (docs/TECHNICAL.md "Bölünmüş ödeme").
 *
 * - Tx 1: swaps the first coin to USDC, into the payer's own account.
 * - Tx 2: swaps the second coin AND pays the recipient the full amount, atomically.
 *
 * Both are signed in one wallet prompt. Tx 2 is only sent after Tx 1 is confirmed. If Tx 1 fails,
 * nothing was spent. If Tx 2 fails, the recipient is not paid, the second coin is not spent, and the
 * payer keeps the USDC from Tx 1. The UI must explain this and ask before calling it.
 */
import { getCompiledTransactionMessageDecoder, type Address } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS, TRANSFER_CHECKED_DISCRIMINATOR } from '@solana-program/token'
import { proxyClient } from '@/src/api/proxyClient'
import { formatBaseUnitsDecimal } from '@/src/payment/balanceMath'
import {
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
  getDefaultSimulateOnly,
  getSolscanTxUrl,
  quoteForToken,
  sendAndConfirm,
  shrinkIfTooLarge,
  shrinkSwapOnlyIfTooLarge,
} from '@/src/payment/paymentFlow'
import {
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
  USDC_DECIMALS,
  type CompiledAtomicPayTx,
  type MaxAccountsStep,
  type PaymentExecutionResult,
  type QuoteForTokenParams,
  type SplitLegResult,
  type TwoTxFallbackSummary,
  type TwoTxStepSummary,
} from '@/src/payment/types'
import { assertValidAddress } from '@/src/payment/validation'
import {
  assertSimulationSucceeded,
  isExpectedSimulateOnlyTransferInsufficientFunds,
  verifyCompiledAtomicPayTx,
  verifyCompiledSwapOnlyTx,
  verifySignedTwoTxFallback,
  type VerifiedCompiledAtomicPayTx,
} from '@/src/payment/verifyTx'
import { assertMainnetWalletReady, formatWalletError, type WalletReadinessSnapshot } from '@/src/wallet'

export const SIMULATE_ONLY_SPLIT_NOTE =
  "The second transaction needs the first swap's USDC, which is not sent in simulate-only mode, so its transfer reports insufficient funds."

export interface SplitPaymentLeg {
  mint: string
  tokenMetadata?: { decimals?: number | null; priceUsd?: number | null }
  /** USDC base units this coin pays for. */
  shareBaseUnits: bigint
}

export interface ExecuteSplitPaymentParams extends Omit<
  ExecuteConfirmPaymentParams,
  'selectedTokenMint' | 'tokenMetadata' | 'maxAccounts'
> {
  /** The two coins, in the order their swaps run. Shares must add up to the payment. */
  legs: [SplitPaymentLeg, SplitPaymentLeg]
}

const messageDecoder = getCompiledTransactionMessageDecoder()

/**
 * True when a simulation of Tx 2 failed only because Tx 1's USDC is not there yet: insufficient funds
 * at the transfer itself. The same error from any other instruction (e.g. the swap) is a real failure.
 */
export function failedOnlyAtTransfer(simulation: unknown, messageBytes: Uint8Array): boolean {
  if (!isExpectedSimulateOnlyTransferInsufficientFunds(simulation)) return false
  const err = (simulation as { value: { err: unknown } }).value.err
  const ixErr =
    typeof err === 'object' && err !== null ? (err as { InstructionError?: unknown }).InstructionError : undefined
  if (!Array.isArray(ixErr)) return false
  const message = messageDecoder.decode(messageBytes)
  if (!('instructions' in message)) return false
  const transferIndex = message.instructions.findIndex(
    (ix) =>
      message.staticAccounts[ix.programAddressIndex] === TOKEN_PROGRAM_ADDRESS &&
      ix.data?.[0] === TRANSFER_CHECKED_DISCRIMINATOR,
  )
  return transferIndex >= 0 && Number(ixErr[0]) === transferIndex
}

export async function executeSplitPayment(params: ExecuteSplitPaymentParams): Promise<PaymentExecutionResult> {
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

  const [first, second] = params.legs
  if (first.mint === second.mint) throw new Error('A split payment needs two different coins.')
  if (
    first.shareBaseUnits <= 0n ||
    second.shareBaseUnits <= 0n ||
    first.shareBaseUnits + second.shareBaseUnits !== total
  ) {
    throw new Error(
      `Split shares (${first.shareBaseUnits} + ${second.shareBaseUnits}) do not add up to the payment (${total}).`,
    )
  }
  const meta = params.legs.map((leg) =>
    resolveSelectedTokenMetadata(leg.mint, { liveMetadata: leg.tokenMetadata, useMocks: params.useMocks }),
  )
  const quoteParams = params.legs.map((leg, i): QuoteForTokenParams => ({
    client,
    delayFn,
    inputDecimals: meta[i].decimals,
    inputMint: leg.mint,
    inputPriceUsd: meta[i].priceUsd,
    nowFn,
    outputMint: request.outputMint,
    requiredOutputBaseUnits: leg.shareBaseUnits,
    retryDelayMs,
    slippageBps: params.slippageBps,
    taker: payer,
  }))

  let ready: {
    swap: CompiledAtomicPayTx
    pay: CompiledAtomicPayTx
    verifiedSwap: VerifiedCompiledAtomicPayTx
    verifiedPay: VerifiedCompiledAtomicPayTx
  } | null = null
  // A route size that fitted once is where the next attempt starts, so a retry needs fewer quotes.
  const maxAccounts: MaxAccountsStep[] = [64, 64]

  for (let attempt = 1; attempt <= maxAttempts && !ready; attempt++) {
    assertActive(payer)
    params.onProgress?.('quoting')
    if (attempt > 1) await delayFn(retryDelayMs)

    const swapParams = { ...quoteParams[0], maxAccounts: maxAccounts[0] }
    const swap = await shrinkSwapOnlyIfTooLarge({
      delayFn,
      initialQuote: await quoteForToken(swapParams),
      payer,
      quoteParams: swapParams,
      // Tx 1 pays nobody: the amount check against the request belongs to Tx 2.
      request: { ...request.normalizedRequest, amount: undefined },
      retryDelayMs,
      transferAmountBaseUnits: first.shareBaseUnits,
    })
    maxAccounts[0] = swap.maxAccounts
    assertActive(payer)

    await delayFn(retryDelayMs)
    const payParams = { ...quoteParams[1], maxAccounts: maxAccounts[1] }
    const pay = await shrinkIfTooLarge({
      delayFn,
      initialQuote: await quoteForToken(payParams),
      payer,
      quoteParams: payParams,
      request: request.normalizedRequest,
      retryDelayMs,
      transferAmountBaseUnits: total,
      usdcFromEarlierSwapBaseUnits: first.shareBaseUnits,
    })
    maxAccounts[1] = pay.maxAccounts
    assertActive(payer)

    const isFresh = () => nowFn() - Math.min(swap.quote.quotedAtMs, pay.quote.quotedAtMs) < maxQuoteAgeMs
    if (!isFresh()) continue

    params.onProgress?.('checking')
    const verifiedSwap = verifyCompiledSwapOnlyTx(swap, { payer })
    const verifiedPay = await verifyCompiledAtomicPayTx(pay, {
      outputMint: request.outputMint,
      payer,
      recipient: request.recipient,
      references: request.references,
      transferAmountBaseUnits: total,
    })
    const simulateUnsigned = (tx: CompiledAtomicPayTx) =>
      client.rpc('simulateTransaction', [
        tx.serializedBase64,
        { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
      ])
    assertSimulationSucceeded(await simulateUnsigned(swap), 'Pre-sign first swap simulation')
    const paySimulation = await simulateUnsigned(pay)
    if (!failedOnlyAtTransfer(paySimulation, verifiedPay.messageBytes)) {
      assertSimulationSucceeded(paySimulation, 'Pre-sign second swap and payment simulation')
    }
    assertActive(payer)
    if (isFresh()) ready = { pay, swap, verifiedPay, verifiedSwap }
  }
  if (!ready) {
    throw new Error(`Quotes expired before wallet signing after ${maxAttempts} attempts; please try again.`)
  }
  const { pay, swap, verifiedPay, verifiedSwap } = ready

  params.onProgress?.('signing')
  let signedPayloads: Uint8Array[]
  try {
    signedPayloads = await params.wallet.signTransactions([verifiedSwap.wireBytes, verifiedPay.wireBytes])
  } catch (error) {
    if (params.isAborted?.()) throw new PaymentFlowAbortedError()
    throw new Error(formatWalletError(error), { cause: error })
  }
  assertActive(payer)
  const signed = await verifySignedTwoTxFallback({
    expectedMessageBytesA: verifiedSwap.messageBytes,
    expectedMessageBytesB: verifiedPay.messageBytes,
    payer,
    signedPayloads,
  })

  const txs = [swap, pay]
  const estimatedChange = txs.reduce((sum, tx) => sum + BigInt(tx.quote.estimatedChangeBaseUnits), 0n)
  const legResult = (i: 0 | 1, sent?: PaymentExecutionResult): SplitLegResult => {
    const actual = sent?.actualInputSpentUi
    return {
      mint: params.legs[i].mint,
      spentIsEstimated: actual == null,
      spentUi: actual ?? formatBaseUnitsDecimal(BigInt(txs[i].quote.inputAmountBaseUnits), meta[i].decimals),
    }
  }
  /** Builds the result; `legs` are the coins that were (or would be) spent. */
  const finish = (
    outcome: Pick<PaymentExecutionResult, 'status' | 'simulated'> & Partial<PaymentExecutionResult>,
    legs: SplitLegResult[],
    steps: Omit<TwoTxFallbackSummary, 'isFallback'>,
  ): PaymentExecutionResult => ({
    actualChangeBaseUnits: null,
    actualChangeUsdc: null,
    changeIsEstimated: true,
    errorMessage: null,
    estimatedChangeUsdc: formatBaseUnitsDecimal(estimatedChange, USDC_DECIMALS, { minFractionDigits: 4 }),
    signature: null,
    solscanUrl: null,
    split: { legs },
    twoTxFallback: { isFallback: true, ...steps },
    ...outcome,
  })
  const step = (status: TwoTxStepSummary['status'], sent?: PaymentExecutionResult, errorMessage?: string | null) => ({
    errorMessage: errorMessage ?? sent?.errorMessage ?? null,
    signature: sent?.signature ?? null,
    solscanUrl: sent?.solscanUrl ?? null,
    status,
  })

  if (simulateOnly) {
    params.onProgress?.('simulating')
    const swapSimulation = await client.rpc('simulateTransaction', [
      signed.swap.signedTransactionBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    assertSimulationSucceeded(swapSimulation, 'Signed first swap simulation')
    const paySimulation = await client.rpc('simulateTransaction', [
      signed.transfer.signedTransactionBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    const needsFirstSwap = failedOnlyAtTransfer(paySimulation, verifiedPay.messageBytes)
    if (!needsFirstSwap) assertSimulationSucceeded(paySimulation, 'Signed second swap and payment simulation')
    assertActive(payer)
    return finish(
      { simulated: true, simulationResult: { swap: swapSimulation, transfer: paySimulation }, status: 'confirmed' },
      [legResult(0), legResult(1)],
      {
        swapStep: step('simulated'),
        transferSimulationNote: needsFirstSwap ? SIMULATE_ONLY_SPLIT_NOTE : null,
        transferStep: step('simulated'),
        userKeepsUsdc: false,
      },
    )
  }

  const send = (i: 0 | 1) => {
    const { quote } = txs[i]
    const payload = i === 0 ? signed.swap : signed.transfer
    params.onProgress?.('sending')
    return sendAndConfirm({
      client,
      confirmTimeoutMs: params.confirmTimeoutMs,
      delayFn,
      estimatedChangeBaseUnits: quote.estimatedChangeBaseUnits,
      estimatedInputAmountBaseUnits: quote.inputAmountBaseUnits,
      expectedSignature: payload.signatureBase58,
      inputDecimals: meta[i].decimals,
      inputMint: params.legs[i].mint,
      lastValidBlockHeight: BigInt(quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight),
      nowFn,
      onSubmitted: (info) => {
        params.onSubmitted?.(info)
        params.onProgress?.('confirming')
      },
      payer,
      pollIntervalMs: params.pollIntervalMs,
      shouldStopResending: () => Boolean(params.isAborted?.()),
      signedTransactionBase64: payload.signedTransactionBase64,
      simulateOnly: false,
    })
  }

  assertActive(payer)
  const swapped = await send(0)
  if (swapped.status !== 'confirmed') {
    // Never send the payment on top of a swap that failed or might still land.
    const { errorMessage, signature, solscanUrl, status } = swapped
    return finish(
      { errorMessage, signature, simulated: false, solscanUrl, status },
      status === 'unknown' ? [legResult(0, swapped)] : [],
      {
        swapStep: step(status, swapped),
        transferStep: step('skipped', undefined, 'Not sent because the first swap was not confirmed.'),
        userKeepsUsdc: false,
      },
    )
  }

  /** The first swap landed but the recipient was not paid: the payer keeps its USDC and the second coin. */
  const keptUsdc = (reason: string, status: 'failed' | 'expired' | 'skipped', sent?: PaymentExecutionResult) =>
    finish(
      {
        errorMessage: `The first swap is confirmed and you keep its USDC, but the payment was not made: ${reason}`,
        signature: sent?.signature ?? swapped.signature,
        simulated: false,
        solscanUrl: sent?.solscanUrl ?? swapped.solscanUrl,
        status: 'failed',
      },
      [legResult(0, swapped)],
      { swapStep: step('confirmed', swapped), transferStep: step(status, sent, reason), userKeepsUsdc: true },
    )

  if (params.isAborted?.()) return keptUsdc('the screen was closed before the payment was sent.', 'skipped')
  try {
    const balance = await readPayerUsdcBalanceBaseUnits(client, payer)
    if (balance + BigInt(pay.quote.minOutputBaseUnits) < total) {
      return keptUsdc('the USDC in your wallet is below what the payment needs.', 'skipped')
    }
  } catch (error) {
    return keptUsdc(`your USDC balance could not be checked (${errorText(error)}).`, 'skipped')
  }
  try {
    const height = await client.rpc<unknown>('getBlockHeight', [{ commitment: 'confirmed' }])
    if (typeof height === 'number' && height > pay.quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight) {
      return keptUsdc('the signed payment expired before it could be sent.', 'expired')
    }
  } catch {
    // Not fatal: sendAndConfirm simulates the signed payment and tracks its expiry.
  }

  let paid: PaymentExecutionResult
  try {
    paid = await send(1)
  } catch (error) {
    if (errorText(error).includes('unexpected signature')) {
      // The RPC took the transaction but answered oddly: it may have landed, so don't call it failed.
      return finish(
        {
          errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
          signature: signed.transfer.signatureBase58,
          simulated: false,
          solscanUrl: getSolscanTxUrl(signed.transfer.signatureBase58),
          status: 'unknown',
        },
        [legResult(0, swapped), legResult(1)],
        {
          swapStep: step('confirmed', swapped),
          transferStep: step('unknown', undefined, UNKNOWN_PAYMENT_STATUS_MESSAGE),
          userKeepsUsdc: false,
        },
      )
    }
    // Any other error here means the transaction was rejected before it was sent.
    return keptUsdc(errorText(error), 'failed')
  }
  if (paid.status === 'failed') return keptUsdc(paid.errorMessage ?? 'it failed on-chain.', 'failed', paid)

  const { errorMessage, signature, solscanUrl, status } = paid
  return finish(
    { errorMessage, signature, simulated: false, solscanUrl, status },
    [legResult(0, swapped), legResult(1, paid)],
    { swapStep: step('confirmed', swapped), transferStep: step(status, paid), userKeepsUsdc: false },
  )
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
