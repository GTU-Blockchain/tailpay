/**
 * Pays one request with two or three coins (docs/TECHNICAL.md "Split payment").
 *
 * - Every coin but the last: a swap to USDC, into the payer's own account.
 * - The last coin: its swap AND the full payment to the recipient, atomically.
 *
 * Every transaction is built, verified and simulated before the wallet opens. Then each one gets its
 * own wallet prompt, in order: a swap is signed only after the one before it is confirmed, and the
 * paying transaction is built again once the earlier swaps' USDC is in the wallet, so its simulation
 * must succeed in full before it is signed. The wallet is never asked to sign a transaction that is
 * expected to fail. In practice mode nothing is sent, so the paying transaction is signed only if the
 * wallet already holds the USDC it needs; otherwise it is checked and reported, never signed.
 *
 * If the first swap fails or is not signed, nothing was spent. If a later step fails or is not signed,
 * the recipient is not paid, the coins not yet swapped are not spent, and the payer keeps the USDC
 * from the swaps that landed. The UI must explain this and ask before calling it.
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
  type VerifiedSignedAtomicPayTx,
} from '@/src/payment/verifyTx'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { assertMainnetWalletReady, formatWalletError, type WalletReadinessSnapshot } from '@/src/wallet'

/** Coins one payment can be split over: each one is a transaction. */
export const MAX_SPLIT_LEGS = 3

export const SIMULATE_ONLY_SPLIT_NOTE =
  "Practice mode doesn't send the earlier swaps, so the final payment was checked but not signed: it needs their USDC."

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

/** One leg built, verified and simulated unsigned, ready for its own wallet prompt. */
interface PreparedLeg {
  tx: CompiledAtomicPayTx
  verified: VerifiedCompiledAtomicPayTx
  /** The unsigned (`sigVerify: false`) simulation result. */
  simulation: unknown
  /** The last leg only: its simulation failed only at the transfer, so it must not be signed yet. */
  needsEarlierSwaps: boolean
}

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

  // A route size that fitted once is where the next attempt starts, so a retry needs fewer quotes.
  const maxAccounts: MaxAccountsStep[] = legs.map(() => 64)
  const baselineInputs: (bigint | null)[] = legs.map((leg) => leg.confirmedInputAmountBaseUnits ?? null)

  /** Quotes and fits one leg: a swap-only transaction, or (the last) the swap and the payment. */
  const buildLeg = async (i: number): Promise<CompiledAtomicPayTx> => {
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
    return tx
  }

  const verifyLeg = (i: number, tx: CompiledAtomicPayTx): Promise<VerifiedCompiledAtomicPayTx> =>
    i < last
      ? verifyCompiledSwapOnlyTx(tx, { payer })
      : verifyCompiledAtomicPayTx(tx, {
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

  /**
   * Builds, verifies and simulates (unsigned) the given legs from fresh quotes, retrying while quotes go
   * stale. Every simulation must succeed fully, except that with `allowLastNeedsEarlierSwaps` the last
   * leg may fail only at its transfer (it needs the earlier swaps' USDC): it is then marked
   * `needsEarlierSwaps` and must never be signed.
   */
  const buildFresh = async (
    indexes: number[],
    { allowLastNeedsEarlierSwaps }: { allowLastNeedsEarlierSwaps: boolean },
  ): Promise<PreparedLeg[]> => {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      assertActive(payer)
      params.onProgress?.('quoting')
      const built: CompiledAtomicPayTx[] = []
      for (const [k, i] of indexes.entries()) {
        if (attempt > 1 || k > 0) await delayFn(retryDelayMs)
        built.push(await buildLeg(i))
        assertActive(payer)
      }

      const isFresh = () => nowFn() - Math.min(...built.map((tx) => tx.quote.quotedAtMs)) < maxQuoteAgeMs
      if (!isFresh()) continue

      params.onProgress?.('checking')
      const verified = await Promise.all(indexes.map((i, k) => verifyLeg(i, built[k])))
      const prepared: PreparedLeg[] = []
      for (const [k, i] of indexes.entries()) {
        const simulation = await simulateUnsigned(built[k])
        let needsEarlierSwaps = false
        if (i < last) {
          assertSimulationSucceeded(simulation, `Pre-sign swap ${i + 1} simulation`)
        } else if (allowLastNeedsEarlierSwaps && failedOnlyAtTransfer(simulation, verified[k].messageBytes)) {
          needsEarlierSwaps = true
        } else {
          assertSimulationSucceeded(simulation, 'Pre-sign last swap and payment simulation')
        }
        prepared.push({ needsEarlierSwaps, simulation, tx: built[k], verified: verified[k] })
      }
      assertActive(payer)
      if (isFresh()) return prepared
    }
    throw new Error(`Quotes expired before wallet signing after ${maxAttempts} attempts; please try again.`)
  }

  /** Asks the wallet to sign exactly one transaction, and checks what it returns. */
  const signAlone = async (leg: PreparedLeg): Promise<VerifiedSignedAtomicPayTx> => {
    params.onProgress?.('signing')
    let signedPayloads: Uint8Array[]
    try {
      signedPayloads = await params.wallet.signTransactions([leg.verified.wireBytes])
    } catch (error) {
      if (params.isAborted?.()) throw new PaymentFlowAbortedError()
      throw new Error(formatWalletError(error), { cause: error })
    }
    const [signedTx] = await verifySignedTransactions({
      expectedMessageBytes: [leg.verified.messageBytes],
      payer,
      signedPayloads,
    })
    return signedTx
  }

  // Preflight, nothing signed: every leg is built, verified and simulated before the first prompt, so a
  // missing route, an oversized transaction or a price move stops the payment before anything is spent.
  // The paying transaction may fail here only at its transfer, because the earlier swaps' USDC is not
  // there yet; it is rebuilt (and must then simulate cleanly) before it is ever signed.
  const preflight = await buildFresh(
    legs.map((_, i) => i),
    { allowLastNeedsEarlierSwaps: true },
  )
  /** The transactions as last built: a rebuilt leg replaces its entry, so results use what was signed. */
  const txs: CompiledAtomicPayTx[] = preflight.map((leg) => leg.tx)
  const signed: VerifiedSignedAtomicPayTx[] = []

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
    estimatedChangeUsdc: formatBaseUnitsDecimal(
      txs.reduce((sum, tx) => sum + BigInt(tx.quote.estimatedChangeBaseUnits), 0n),
      USDC_DECIMALS,
      { minFractionDigits: 4 },
    ),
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
    // Practice: each swap is signed alone and its signed copy simulated. Nothing is sent, so the
    // earlier swaps' USDC never arrives and the paying transaction is signed only if it simulates
    // cleanly without it (the wallet already holds enough USDC).
    const simulations: unknown[] = []
    for (let i = 0; i < last; i++) {
      const leg = i === 0 ? preflight[0] : (await buildFresh([i], { allowLastNeedsEarlierSwaps: false }))[0]
      txs[i] = leg.tx
      signed[i] = await signAlone(leg)
      assertActive(payer)
      params.onProgress?.('simulating')
      simulations.push(
        await client.rpc('simulateTransaction', [
          signed[i].signedTransactionBase64,
          { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
        ]),
      )
      assertSimulationSucceeded(simulations[i], `Signed swap ${i + 1} simulation`)
    }
    const payLeg = (await buildFresh([last], { allowLastNeedsEarlierSwaps: true }))[0]
    txs[last] = payLeg.tx
    if (payLeg.needsEarlierSwaps) {
      // Never ask the wallet to sign a transaction expected to fail: report the unsigned check instead.
      simulations.push(payLeg.simulation)
    } else {
      signed[last] = await signAlone(payLeg)
      assertActive(payer)
      params.onProgress?.('simulating')
      simulations.push(
        await client.rpc('simulateTransaction', [
          signed[last].signedTransactionBase64,
          { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
        ]),
      )
      assertSimulationSucceeded(simulations[last], 'Signed last swap and payment simulation')
    }
    assertActive(payer)
    return finish(
      { simulated: true, simulationResult: simulations, status: 'confirmed' },
      legs.map((_, i) => legResult(i)),
      {
        swapStep: step('simulated'),
        transferSimulationNote: payLeg.needsEarlierSwaps ? SIMULATE_ONLY_SPLIT_NOTE : null,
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
  const closedMessage = 'the screen was closed before the payment was sent.'
  /** Rebuilds a later leg after a swap landed; never throws, since throwing would offer a retry. */
  const rebuildAfterSwap = async (
    i: number,
    what: string,
  ): Promise<{ leg: PreparedLeg } | { result: PaymentExecutionResult }> => {
    try {
      const [leg] = await buildFresh([i], { allowLastNeedsEarlierSwaps: false })
      txs[i] = leg.tx
      return { leg }
    } catch (error) {
      if (error instanceof PaymentFlowAbortedError) return { result: keptUsdc(closedMessage, 'skipped') }
      return { result: keptUsdc(`${what} could not be prepared (${errorText(error)}).`, 'skipped') }
    }
  }

  for (let i = 0; i < last; i++) {
    if (i === 0) {
      // Nothing is on-chain yet: stopping here, a rejected prompt or a wallet switch spends nothing.
      assertActive(payer)
      signed[0] = await signAlone(preflight[0])
      assertActive(payer)
    } else {
      // A swap already landed: never throw (that would show "Failed" and offer a retry).
      if (params.isAborted?.()) return keptUsdc(closedMessage, 'skipped')
      // Built again from a fresh quote, so its blockhash and price are current when it is signed.
      const rebuilt = await rebuildAfterSwap(i, `swap ${i + 1}`)
      if ('result' in rebuilt) return rebuilt.result
      try {
        signed[i] = await signAlone(rebuilt.leg)
      } catch (error) {
        if (params.isAborted?.()) return keptUsdc(closedMessage, 'skipped')
        return keptUsdc(`swap ${i + 1} was not signed (${errorText(error)}).`, 'skipped')
      }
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

  // The earlier swaps are confirmed: the paying transaction is built again now that their USDC is in
  // the wallet, so its unsigned simulation must succeed in full before the wallet is asked to sign it.
  if (params.isAborted?.()) return keptUsdc(closedMessage, 'skipped')
  const rebuiltPay = await rebuildAfterSwap(last, 'the payment')
  if ('result' in rebuiltPay) return rebuiltPay.result
  const pay = rebuiltPay.leg.tx
  try {
    const balance = await readPayerUsdcBalanceBaseUnits(client, payer)
    if (balance + BigInt(pay.quote.minOutputBaseUnits) < total) {
      return keptUsdc('the USDC in your wallet is below what the payment needs.', 'skipped')
    }
  } catch (error) {
    return keptUsdc(`your USDC balance could not be checked (${errorText(error)}).`, 'skipped')
  }
  try {
    signed[last] = await signAlone(rebuiltPay.leg)
  } catch (error) {
    if (params.isAborted?.()) return keptUsdc(closedMessage, 'skipped')
    return keptUsdc(`the payment was not signed (${errorText(error)}).`, 'skipped')
  }
  if (params.isAborted?.()) return keptUsdc(closedMessage, 'skipped')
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
