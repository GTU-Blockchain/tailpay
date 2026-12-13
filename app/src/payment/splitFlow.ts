/**
 * Pays one request with two or three coins (docs/TECHNICAL.md "Bölünmüş ödeme").
 *
 * - Every coin but the last: a swap to USDC, into the payer's own account.
 * - The last coin: its swap AND the full payment to the recipient, atomically.
 *
 * All are signed in one wallet prompt and sent one at a time, each only after the one before it is
 * confirmed. If the first swap fails, nothing was spent. If a later step fails, the recipient is not
 * paid, the coins not yet swapped are not spent, and the payer keeps the USDC from the swaps that
 * landed. The UI must explain this and ask before calling it.
 */
import { getCompiledTransactionMessageDecoder, type Address } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS, TRANSFER_CHECKED_DISCRIMINATOR } from '@solana-program/token'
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
  verifySignedTransactions,
  type VerifiedCompiledAtomicPayTx,
} from '@/src/payment/verifyTx'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { assertMainnetWalletReady, formatWalletError, type WalletReadinessSnapshot } from '@/src/wallet'

/** Coins one payment can be split over: each one is a transaction. */
export const MAX_SPLIT_LEGS = 3

export const SIMULATE_ONLY_SPLIT_NOTE =
  "The second transaction needs the first swap's USDC, which is not sent in simulate-only mode, so its transfer reports insufficient funds."

export interface SplitPaymentLeg {
  mint: string
  tokenMetadata?: { decimals?: number | null; priceUsd?: number | null }
  /** USDC base units this coin pays for. */
  shareBaseUnits: bigint
  /** Confirmed input base units from the quote shown to the user before sending. */
  confirmedInputAmountBaseUnits?: bigint
}

export interface ExecuteSplitPaymentParams extends Omit<
  ExecuteConfirmPaymentParams,
  'selectedTokenMint' | 'tokenMetadata' | 'maxAccounts'
> {
  /** Two or three coins, in the order their swaps run. Shares must add up to the payment. */
  legs: SplitPaymentLeg[]
}

const messageDecoder = getCompiledTransactionMessageDecoder()

/**
 * True when a simulation of the paying transaction failed only because the earlier swaps' USDC is not
 * there yet: insufficient funds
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

  const { legs } = params
  if (legs.length < 2 || legs.length > MAX_SPLIT_LEGS) {
    throw new Error(`A split payment needs 2 to ${MAX_SPLIT_LEGS} coins, got ${legs.length}.`)
  }
  // The screens never offer these, but this function must not spend them whoever calls it.
  const notSwappable = legs.find((l) => isLockedToken(l.mint) || l.mint === USDC_MAINNET_MINT)
  if (notSwappable) {
    throw new Error(`${notSwappable.mint} can't be part of a split payment: it is locked or already USDC.`)
  }
  if (new Set(legs.map((l) => l.mint)).size !== legs.length) {
    throw new Error('A split payment needs different coins.')
  }
  const shareSum = legs.reduce((sum, l) => sum + l.shareBaseUnits, 0n)
  if (legs.some((l) => l.shareBaseUnits <= 0n) || shareSum !== total) {
    throw new Error(
      `Split shares (${legs.map((l) => l.shareBaseUnits).join(' + ')}) do not add up to the payment (${total}).`,
    )
  }
  const last = legs.length - 1
  // USDC the swap-only transactions deliver before the last one pays.
  const earlierUsdc = total - legs[last].shareBaseUnits
  const meta = legs.map((leg) =>
    resolveSelectedTokenMetadata(leg.mint, { liveMetadata: leg.tokenMetadata, useMocks: params.useMocks }),
  )
  const quoteParams = legs.map((leg, i): QuoteForTokenParams => ({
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

  let ready: { txs: CompiledAtomicPayTx[]; verified: VerifiedCompiledAtomicPayTx[] } | null = null
  // A route size that fitted once is where the next attempt starts, so a retry needs fewer quotes.
  const maxAccounts: MaxAccountsStep[] = legs.map(() => 64)
  const baselineInputs: (bigint | null)[] = legs.map((leg) => leg.confirmedInputAmountBaseUnits ?? null)

  for (let attempt = 1; attempt <= maxAttempts && !ready; attempt++) {
    assertActive(payer)
    params.onProgress?.('quoting')
    const txs: CompiledAtomicPayTx[] = []
    for (let i = 0; i <= last; i++) {
      if (attempt > 1 || i > 0) await delayFn(retryDelayMs)
      const legParams = { ...quoteParams[i], maxAccounts: maxAccounts[i] }
      const initialQuote = await quoteForToken(legParams)
      const initialIn = BigInt(initialQuote.inputAmountBaseUnits)
      if (baselineInputs[i] !== null) assertInputAmountWithinDrift(initialIn, baselineInputs[i]!)
      else baselineInputs[i] = initialIn
      const tx =
        i < last
          ? await shrinkSwapOnlyIfTooLarge({
              delayFn,
              initialQuote,
              payer,
              quoteParams: legParams,
              // A swap-only transaction pays nobody: the amount check against the request belongs to the last one.
              request: { ...request.normalizedRequest, amount: undefined },
              retryDelayMs,
              transferAmountBaseUnits: legs[i].shareBaseUnits,
            })
          : await shrinkIfTooLarge({
              delayFn,
              initialQuote,
              payer,
              quoteParams: legParams,
              request: request.normalizedRequest,
              retryDelayMs,
              transferAmountBaseUnits: total,
              usdcFromEarlierSwapBaseUnits: earlierUsdc,
            })
      assertInputAmountWithinDrift(BigInt(tx.quote.inputAmountBaseUnits), baselineInputs[i]!)
      maxAccounts[i] = tx.maxAccounts
      txs.push(tx)
      assertActive(payer)
    }

    const isFresh = () => nowFn() - Math.min(...txs.map((tx) => tx.quote.quotedAtMs)) < maxQuoteAgeMs
    if (!isFresh()) continue

    params.onProgress?.('checking')
    const verified = await Promise.all(txs.slice(0, last).map((tx) => verifyCompiledSwapOnlyTx(tx, { payer })))
    verified.push(
      await verifyCompiledAtomicPayTx(txs[last], {
        outputMint: request.outputMint,
        payer,
        recipient: request.recipient,
        references: request.references,
        transferAmountBaseUnits: total,
      }),
    )
    const simulateUnsigned = (tx: CompiledAtomicPayTx) =>
      client.rpc('simulateTransaction', [
        tx.serializedBase64,
        { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
      ])
    for (let i = 0; i < last; i++) {
      assertSimulationSucceeded(await simulateUnsigned(txs[i]), `Pre-sign swap ${i + 1} simulation`)
    }
    const paySimulation = await simulateUnsigned(txs[last])
    if (!failedOnlyAtTransfer(paySimulation, verified[last].messageBytes)) {
      assertSimulationSucceeded(paySimulation, 'Pre-sign last swap and payment simulation')
    }
    assertActive(payer)
    if (isFresh()) ready = { txs, verified }
  }
  if (!ready) {
    throw new Error(`Quotes expired before wallet signing after ${maxAttempts} attempts; please try again.`)
  }
  const { txs, verified } = ready

  params.onProgress?.('signing')
  let signedPayloads: Uint8Array[]
  try {
    signedPayloads = await params.wallet.signTransactions(verified.map((v) => v.wireBytes))
  } catch (error) {
    if (params.isAborted?.()) throw new PaymentFlowAbortedError()
    throw new Error(formatWalletError(error), { cause: error })
  }
  assertActive(payer)
  const signed = await verifySignedTransactions({
    expectedMessageBytes: verified.map((v) => v.messageBytes),
    payer,
    signedPayloads,
  })

  const estimatedChange = txs.reduce((sum, tx) => sum + BigInt(tx.quote.estimatedChangeBaseUnits), 0n)
  const legResult = (i: number, sent?: PaymentExecutionResult): SplitLegResult => {
    const actual = sent?.actualInputSpentUi
    return {
      mint: legs[i].mint,
      spentIsEstimated: actual == null,
      spentUi: actual ?? formatBaseUnitsDecimal(BigInt(txs[i].quote.inputAmountBaseUnits), meta[i].decimals),
    }
  }
  /** Builds the result; `spent` are the coins that were (or would be) spent. */
  const finish = (
    outcome: Pick<PaymentExecutionResult, 'status' | 'simulated'> & Partial<PaymentExecutionResult>,
    spent: SplitLegResult[],
    steps: Omit<TwoTxFallbackSummary, 'isFallback'>,
  ): PaymentExecutionResult => ({
    actualChangeBaseUnits: null,
    actualChangeUsdc: null,
    changeIsEstimated: true,
    errorMessage: null,
    estimatedChangeUsdc: formatBaseUnitsDecimal(estimatedChange, USDC_DECIMALS, { minFractionDigits: 4 }),
    signature: null,
    solscanUrl: null,
    split: { legs: spent },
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
    const simulations: unknown[] = []
    for (let i = 0; i <= last; i++) {
      simulations.push(
        await client.rpc('simulateTransaction', [
          signed[i].signedTransactionBase64,
          { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
        ]),
      )
      if (i < last) assertSimulationSucceeded(simulations[i], `Signed swap ${i + 1} simulation`)
    }
    const needsEarlierSwaps = failedOnlyAtTransfer(simulations[last], verified[last].messageBytes)
    if (!needsEarlierSwaps) assertSimulationSucceeded(simulations[last], 'Signed last swap and payment simulation')
    assertActive(payer)
    return finish(
      { simulated: true, simulationResult: simulations, status: 'confirmed' },
      legs.map((_, i) => legResult(i)),
      {
        swapStep: step('simulated'),
        transferSimulationNote: needsEarlierSwaps ? SIMULATE_ONLY_SPLIT_NOTE : null,
        transferStep: step('simulated'),
        userKeepsUsdc: false,
      },
    )
  }

  const send = (i: number) => {
    const { quote } = txs[i]
    params.onProgress?.('sending')
    return sendAndConfirm({
      client,
      confirmTimeoutMs: params.confirmTimeoutMs,
      delayFn,
      estimatedChangeBaseUnits: quote.estimatedChangeBaseUnits,
      estimatedInputAmountBaseUnits: quote.inputAmountBaseUnits,
      expectedSignature: signed[i].signatureBase58,
      inputDecimals: meta[i].decimals,
      inputMint: legs[i].mint,
      lastValidBlockHeight: BigInt(quote.jupBuild.blockhashWithMetadata.lastValidBlockHeight),
      nowFn,
      onSubmitted: (info) => {
        params.onSubmitted?.(info)
        params.onProgress?.('confirming')
      },
      payer,
      pollIntervalMs: params.pollIntervalMs,
      shouldStopResending: () => Boolean(params.isAborted?.()),
      signedTransactionBase64: signed[i].signedTransactionBase64,
      simulateOnly: false,
    })
  }

  // The swap-only transactions, one at a time: each waits for the one before it to be confirmed.
  const swapped: PaymentExecutionResult[] = []
  const spentSoFar = () => swapped.map((sent, i) => legResult(i, sent))
  /** Some swaps landed but the recipient was not paid: the payer keeps that USDC and the coins not swapped. */
  const keptUsdc = (
    reason: string,
    status: TwoTxStepSummary['status'],
    sent?: PaymentExecutionResult,
    spent = spentSoFar(),
  ) =>
    finish(
      {
        errorMessage: `Swapped coins stay in your wallet as USDC, but the payment was not made: ${reason}`,
        signature: sent?.signature ?? swapped[swapped.length - 1]?.signature ?? null,
        simulated: false,
        solscanUrl: sent?.solscanUrl ?? swapped[swapped.length - 1]?.solscanUrl ?? null,
        status: 'failed',
      },
      spent,
      {
        swapStep: step('confirmed', swapped[swapped.length - 1]),
        transferStep: step(status, sent, reason),
        userKeepsUsdc: true,
      },
    )

  for (let i = 0; i < last; i++) {
    if (i === 0) {
      // Nothing is on-chain yet: stopping here, or on a wallet switch, spends nothing.
      assertActive(payer)
    } else if (params.isAborted?.()) {
      // A swap already landed: never throw (that would show "Failed" and offer a retry). The
      // transactions are signed, so a wallet switch from here on changes nothing either.
      return keptUsdc('the screen was closed before the payment was sent.', 'skipped')
    }
    let result: PaymentExecutionResult
    try {
      result = await send(i)
    } catch (error) {
      if (mayHaveLanded(error)) {
        // Never report "nothing was spent" (and so offer a retry) for a swap that may be on-chain.
        const sent = { signature: signed[i].signatureBase58, solscanUrl: getSolscanTxUrl(signed[i].signatureBase58) }
        return finish(
          { ...sent, errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE, simulated: false, status: 'unknown' },
          [...spentSoFar(), legResult(i)],
          {
            swapStep: { ...sent, errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE, status: 'unknown' },
            transferStep: step('skipped', undefined, `Not sent because swap ${i + 1} could not be confirmed.`),
            userKeepsUsdc: false,
          },
        )
      }
      // Rejected before it was sent. The first swap: nothing was spent, so the payment simply failed.
      if (i === 0) throw error
      return keptUsdc(`swap ${i + 1} was rejected before it was sent (${errorText(error)}).`, 'skipped')
    }
    if (result.status === 'confirmed') {
      swapped.push(result)
      continue
    }
    // Never go on after a swap that failed or might still land.
    if (i === 0) {
      const { errorMessage, signature, solscanUrl, status } = result
      return finish(
        { errorMessage, signature, simulated: false, solscanUrl, status },
        status === 'unknown' ? [legResult(0, result)] : [],
        {
          swapStep: step(status, result),
          transferStep: step('skipped', undefined, 'Not sent because the first swap was not confirmed.'),
          userKeepsUsdc: false,
        },
      )
    }
    if (result.status === 'unknown') {
      // This swap may still land: report unknown (Solscan, no retry), never "the rest was not spent".
      const { errorMessage, signature, solscanUrl } = result
      return finish(
        { errorMessage, signature, simulated: false, solscanUrl, status: 'unknown' },
        [...spentSoFar(), legResult(i, result)],
        {
          swapStep: step('unknown', result),
          transferStep: step('skipped', undefined, `Not sent because swap ${i + 1} could not be confirmed.`),
          userKeepsUsdc: false,
        },
      )
    }
    return keptUsdc(`swap ${i + 1} failed.`, 'skipped', result, spentSoFar())
  }

  const pay = txs[last]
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
    paid = await send(last)
  } catch (error) {
    if (mayHaveLanded(error)) {
      return finish(
        {
          errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
          signature: signed[last].signatureBase58,
          simulated: false,
          solscanUrl: getSolscanTxUrl(signed[last].signatureBase58),
          status: 'unknown',
        },
        [...spentSoFar(), legResult(last)],
        {
          swapStep: step('confirmed', swapped[swapped.length - 1]),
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
    [...spentSoFar(), legResult(last, paid)],
    {
      swapStep: step('confirmed', swapped[swapped.length - 1]),
      transferStep: step(status, paid),
      userKeepsUsdc: false,
    },
  )
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * `sendAndConfirm` throws only before a transaction reaches the chain (the signed simulation failed,
 * or the RPC rejected it in preflight); an odd RPC answer after sending is tracked by our own
 * signature instead. This stays as a safety net: should a send ever throw after broadcasting with
 * this message, the payment is reported as unknown, never as "nothing was spent".
 */
export function mayHaveLanded(error: unknown): boolean {
  return errorText(error).includes('unexpected signature')
}
