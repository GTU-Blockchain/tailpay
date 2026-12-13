import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createNoopSigner,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  getTransactionEncoder,
  type Instruction,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'
import { ProxyApiError, proxyClient } from '@/src/api/proxyClient'
import { WSOL_MINT } from '@/src/engine/constants'
import { extractActualBalanceDeltasFromTransaction, formatBaseUnitsDecimal } from '@/src/payment/balanceMath'
import {
  BuildAtomicPayTxParams,
  CompiledAtomicPayTx,
  DEFAULT_COMPUTE_UNIT_LIMIT,
  DEFAULT_CONFIRM_TIMEOUT_MS,
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  DEFAULT_MAX_LIVE_USDC,
  DEFAULT_MAX_QUOTE_RETRIES,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT,
  MAX_ACCOUNTS_LADDER,
  MAX_PRICE_IMPACT_RATIO,
  MAX_QUOTE_OVER_OUTPUT_BPS,
  MAX_TX_SIZE_BYTES,
  MaxAccountsStep,
  PaymentExecutionResult,
  QuoteForTokenParams,
  RefreshQuoteParams,
  SendAndConfirmParams,
  ShrinkIfTooLargeParams,
  SOLSCAN_TX_BASE_URL,
  TokenPaymentQuote,
  TransactionTooLargeError,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
  USDC_DECIMALS,
} from '@/src/payment/types'
import {
  assertValidAddress,
  assertValidComputeBudgetInstruction,
  assertValidTransferAmount,
  ceilDivBigInt,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  convertJupInstruction,
  convertLookupTables,
  decodeBlockhashWithMetadata,
  excludeAddressesFromLookupTables,
  isOversizedTransactionError,
  MAX_COMPUTE_UNIT_LIMIT,
  MAX_U64,
  numberToRational,
  parseDecimalToBaseUnits,
  parseUnsignedBigInt,
  SYSTEM_PROGRAM_ADDRESS,
  validateJupiterInstructions,
} from '@/src/payment/validation'
import { assertSimulationSucceeded } from '@/src/payment/verifyTx'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const base64Encoder = getBase64Encoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()

const DEFINITIVE_PRE_SEND_RPC_ERROR_CODES = new Set([
  'BAD_REQUEST',
  'INVALID_JSON',
  'RPC_ERROR',
  'RPC_METHOD_FORBIDDEN',
  'UPSTREAM_BAD_REQUEST',
  'UPSTREAM_NOT_CONFIGURED',
])

function defaultDelay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function assertValidComputeUnitLimit(units: number, label: string): void {
  if (!Number.isInteger(units) || units <= 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
    throw new Error(`${label} must be an integer between 1 and ${MAX_COMPUTE_UNIT_LIMIT}, got ${units}`)
  }
}

/**
 * Reads `EXPO_PUBLIC_SIMULATE_ONLY` and defaults to `true` (safe mode) unless explicitly set to `'false'`.
 */
export function getDefaultSimulateOnly(): boolean {
  const raw = process.env.EXPO_PUBLIC_SIMULATE_ONLY?.trim().toLowerCase()
  if (raw === 'false') {
    return false
  }
  return true
}

/** Builds a Solscan mainnet transaction link for the given base58 signature. */
export function getSolscanTxUrl(signature: string): string {
  return `${SOLSCAN_TX_BASE_URL}${encodeURIComponent(signature)}`
}

/**
 * Parses `EXPO_PUBLIC_MAX_LIVE_USDC` (default `1.00`) using exact BigInt decimal parsing.
 * Throws a clear error if the configured value is blank, non-positive, or malformed.
 */
export function resolveMaxLiveUsdcCap(rawCap: string | undefined = process.env.EXPO_PUBLIC_MAX_LIVE_USDC): {
  capUsdc: string
  capBaseUnits: bigint
} {
  const capUsdc = rawCap === undefined ? DEFAULT_MAX_LIVE_USDC : rawCap.trim()
  if (!capUsdc) {
    throw new Error('Invalid EXPO_PUBLIC_MAX_LIVE_USDC cap: value cannot be empty.')
  }

  let capBaseUnits: bigint
  try {
    capBaseUnits = parseDecimalToBaseUnits(capUsdc, USDC_DECIMALS)
  } catch (error) {
    throw new Error(
      `Invalid EXPO_PUBLIC_MAX_LIVE_USDC cap "${capUsdc}": ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (capBaseUnits <= 0n) {
    throw new Error(`Invalid EXPO_PUBLIC_MAX_LIVE_USDC cap "${capUsdc}": must be greater than 0.`)
  }

  return { capBaseUnits, capUsdc }
}

/**
 * Verifies that a live payment amount does not exceed `EXPO_PUBLIC_MAX_LIVE_USDC`.
 * Only enforced in live mode; simulate mode has no cap.
 */
export function assertWithinLiveUsdcCap(
  transferAmountBaseUnits: bigint,
  rawCap: string | undefined = process.env.EXPO_PUBLIC_MAX_LIVE_USDC,
): { capUsdc: string; capBaseUnits: bigint } {
  const cap = resolveMaxLiveUsdcCap(rawCap)
  if (transferAmountBaseUnits > cap.capBaseUnits) {
    const requestedUsdc = formatBaseUnitsDecimal(transferAmountBaseUnits, USDC_DECIMALS, { minFractionDigits: 2 })
    throw new Error(`Live payment amount (${requestedUsdc} USDC) exceeds the live safety cap of ${cap.capUsdc} USDC.`)
  }
  return cap
}

function assertAcceptablePriceImpact(priceImpactPct: string | undefined, maxPriceImpactRatio: number): void {
  if (priceImpactPct === undefined || priceImpactPct.trim() === '') {
    return
  }
  const impact = Number(priceImpactPct)
  if (!Number.isFinite(impact)) {
    throw new Error(`Invalid Jupiter priceImpactPct: "${priceImpactPct}"`)
  }
  if (Math.abs(impact) > maxPriceImpactRatio) {
    throw new Error(
      `Jupiter quote price impact (${(Math.abs(impact) * 100).toFixed(2)}%) exceeds maximum allowed (${(maxPriceImpactRatio * 100).toFixed(2)}%).`,
    )
  }
}

function computeImpliedInputBaseUnits(
  requiredOutputBaseUnits: bigint,
  inBig: bigint,
  outBig: bigint,
  slippageBps: number,
): bigint {
  // Keep the slippage margin plus a 1% headroom so otherAmountThreshold stays >= requiredOutputBaseUnits.
  if (slippageBps < 10_000) {
    const numerator = requiredOutputBaseUnits * inBig * 101n * 10_000n
    const denominator = outBig * 100n * (10_000n - BigInt(slippageBps))
    return ceilDivBigInt(numerator, denominator)
  }
  return ceilDivBigInt(requiredOutputBaseUnits * inBig, outBig)
}

/**
 * Payment flow — docs/TECHNICAL.md "Payment flow" steps 2, 3, and 4:
 * 2. Input amount: compute the required token amount using the CoinGecko price and add a 2% buffer.
 * 3. Quote: `GET /swap/v2/build` through the proxy (`taker`, `slippageBps`, `maxAccounts=64`).
 * 4. Threshold check: if `otherAmountThreshold` is below the payment amount, raise the buffer by 1% and re-quote.
 *
 * Stale-price guards:
 * - If `outAmount` exceeds `requiredOutputBaseUnits` by >10%, re-sizes input using Jupiter's implied
 *   rate (`inAmount / outAmount`, rounding UP with the existing slippage margin) and re-quotes once.
 * - Rejects quotes whose `priceImpactPct` exceeds `maxPriceImpactRatio` (default 5%).
 */
export async function quoteForToken(params: QuoteForTokenParams): Promise<TokenPaymentQuote> {
  assertValidAddress(params.taker, 'taker')
  assertValidAddress(params.inputMint, 'inputMint')
  assertValidAddress(params.outputMint, 'outputMint')

  if (!Number.isFinite(params.inputPriceUsd) || params.inputPriceUsd <= 0) {
    throw new Error(`inputPriceUsd must be a positive finite number, got ${params.inputPriceUsd}`)
  }

  const outputPriceUsd = params.outputPriceUsd ?? 1
  if (!Number.isFinite(outputPriceUsd) || outputPriceUsd <= 0) {
    throw new Error(`outputPriceUsd must be a positive finite number, got ${outputPriceUsd}`)
  }

  if (params.requiredOutputBaseUnits <= 0n) {
    throw new Error(`requiredOutputBaseUnits must be greater than 0, got ${params.requiredOutputBaseUnits.toString()}`)
  }

  if (!Number.isInteger(params.inputDecimals) || params.inputDecimals < 0 || params.inputDecimals > 18) {
    throw new Error(`inputDecimals must be an integer between 0 and 18, got ${params.inputDecimals}`)
  }

  const initialBufferPct = params.initialBufferPct ?? 2
  if (!Number.isFinite(initialBufferPct) || initialBufferPct < 0) {
    throw new Error(`initialBufferPct must be a non-negative finite number, got ${initialBufferPct}`)
  }

  const slippageBps = params.slippageBps ?? 100
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new Error(`slippageBps must be an integer between 0 and 10000, got ${slippageBps}`)
  }

  const maxRetries = params.maxRetries ?? DEFAULT_MAX_QUOTE_RETRIES
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new Error(`maxRetries must be a non-negative integer, got ${maxRetries}`)
  }

  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  if (!Number.isFinite(retryDelayMs) || retryDelayMs < 0) {
    throw new Error(`retryDelayMs must be a non-negative finite number, got ${retryDelayMs}`)
  }

  const maxPriceImpactRatio = params.maxPriceImpactRatio ?? MAX_PRICE_IMPACT_RATIO
  if (!Number.isFinite(maxPriceImpactRatio) || maxPriceImpactRatio <= 0 || maxPriceImpactRatio > 1) {
    throw new Error(`maxPriceImpactRatio must be between 0 and 1, got ${maxPriceImpactRatio}`)
  }

  const client = params.client ?? proxyClient
  const delayFn = params.delayFn ?? defaultDelay
  const nowFn = params.nowFn ?? Date.now
  const maxAccounts = params.maxAccounts ?? 64
  const outputScale = 10n ** BigInt(USDC_DECIMALS)
  const inputScale = 10n ** BigInt(params.inputDecimals)
  const inputPrice = numberToRational(params.inputPriceUsd, 'inputPriceUsd')
  const outputPrice = numberToRational(outputPriceUsd, 'outputPriceUsd')
  const baseBuffer = numberToRational(initialBufferPct, 'initialBufferPct')

  const fetchAndValidateBuild = async (inputUnits: bigint) => {
    const requestedAmount = inputUnits.toString()
    const jupBuild = await client.buildSwap({
      amount: requestedAmount,
      inputMint: params.inputMint,
      maxAccounts: String(maxAccounts),
      outputMint: params.outputMint,
      slippageBps: String(slippageBps),
      taker: params.taker,
    })

    if (jupBuild.inputMint !== params.inputMint || jupBuild.outputMint !== params.outputMint) {
      throw new Error(
        `Jupiter build mint mismatch: expected ${params.inputMint} -> ${params.outputMint}, got ${jupBuild.inputMint} -> ${jupBuild.outputMint}`,
      )
    }

    const inBig = parseUnsignedBigInt(jupBuild.inAmount, 'jupBuild.inAmount')
    if (jupBuild.inAmount !== requestedAmount || inBig !== inputUnits) {
      throw new Error(`Jupiter build inAmount mismatch: requested ${requestedAmount}, got ${jupBuild.inAmount}`)
    }

    const outBig = parseUnsignedBigInt(jupBuild.outAmount, 'jupBuild.outAmount')
    const thresholdBig = parseUnsignedBigInt(jupBuild.otherAmountThreshold, 'jupBuild.otherAmountThreshold')
    return { inBig, jupBuild, outBig, thresholdBig }
  }

  const isOversizedOutput = (outBig: bigint): boolean =>
    outBig * 10_000n > params.requiredOutputBaseUnits * (10_000n + MAX_QUOTE_OVER_OUTPUT_BPS)

  let previousInputUnits = 0n
  let lastFailedInputUnits = 0n
  let lastThreshold = 0n
  let lastBufferPct = initialBufferPct

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      await delayFn(retryDelayMs)
    }

    const bufferNumerator = baseBuffer.numerator + BigInt(attempt) * baseBuffer.denominator
    const bufferDenominator = baseBuffer.denominator
    const bufferRatio = Number(bufferNumerator) / Number(bufferDenominator)
    const currentBufferPct = Number.isFinite(bufferRatio) ? bufferRatio : initialBufferPct + attempt
    lastBufferPct = currentBufferPct

    const bufferFactorNumerator = 100n * bufferDenominator + bufferNumerator
    const bufferFactorDenominator = 100n * bufferDenominator

    const numerator =
      params.requiredOutputBaseUnits *
      outputPrice.numerator *
      bufferFactorNumerator *
      inputPrice.denominator *
      inputScale
    const denominator = outputScale * outputPrice.denominator * bufferFactorDenominator * inputPrice.numerator

    let rawInputUnits = ceilDivBigInt(numerator, denominator)
    if (rawInputUnits <= previousInputUnits) {
      // Ensure each +1% retry requests strictly more input units even for very small amounts.
      rawInputUnits = previousInputUnits + 1n
    }
    if (rawInputUnits > MAX_U64) {
      throw new Error(
        `Computed input token amount (${rawInputUnits.toString()}) exceeds u64 maximum (${MAX_U64.toString()}) for bufferPct=${currentBufferPct}`,
      )
    }
    previousInputUnits = rawInputUnits

    const first = await fetchAndValidateBuild(rawInputUnits)
    lastThreshold = first.thresholdBig

    if (first.thresholdBig >= params.requiredOutputBaseUnits) {
      // Stale CoinGecko price too low -> outAmount > +10% above required: resize once via Jupiter's implied rate.
      // Never shrink back to an input amount that already failed the threshold check on an earlier attempt.
      if (first.outBig > 0n && isOversizedOutput(first.outBig)) {
        const resizedInputUnits = computeImpliedInputBaseUnits(
          params.requiredOutputBaseUnits,
          first.inBig,
          first.outBig,
          slippageBps,
        )
        if (resizedInputUnits > lastFailedInputUnits && resizedInputUnits < first.inBig) {
          await delayFn(retryDelayMs)
          const resized = await fetchAndValidateBuild(resizedInputUnits)
          assertAcceptablePriceImpact(resized.jupBuild.priceImpactPct, maxPriceImpactRatio)
          if (resized.thresholdBig < params.requiredOutputBaseUnits) {
            throw new Error(
              `Jupiter resized quote minimum output (${resized.thresholdBig.toString()}) fell below required output (${params.requiredOutputBaseUnits.toString()})`,
            )
          }
          if (resizedInputUnits > 1n && isOversizedOutput(resized.outBig)) {
            throw new Error(
              `Jupiter resized quote output (${resized.outBig.toString()}) still exceeds required output (${params.requiredOutputBaseUnits.toString()}) by more than 10%`,
            )
          }
          const changeBig =
            resized.outBig > params.requiredOutputBaseUnits ? resized.outBig - params.requiredOutputBaseUnits : 0n
          return {
            bufferPct: currentBufferPct,
            estimatedChangeBaseUnits: changeBig.toString(),
            expectedOutputBaseUnits: resized.jupBuild.outAmount,
            inputAmountBaseUnits: resized.jupBuild.inAmount,
            inputMint: params.inputMint,
            jupBuild: resized.jupBuild,
            maxAccounts,
            minOutputBaseUnits: resized.jupBuild.otherAmountThreshold,
            outputMint: params.outputMint,
            quotedAtMs: nowFn(),
          }
        }
      }

      assertAcceptablePriceImpact(first.jupBuild.priceImpactPct, maxPriceImpactRatio)
      const changeBig =
        first.outBig > params.requiredOutputBaseUnits ? first.outBig - params.requiredOutputBaseUnits : 0n
      return {
        bufferPct: currentBufferPct,
        estimatedChangeBaseUnits: changeBig.toString(),
        expectedOutputBaseUnits: first.jupBuild.outAmount,
        inputAmountBaseUnits: first.jupBuild.inAmount,
        inputMint: params.inputMint,
        jupBuild: first.jupBuild,
        maxAccounts,
        minOutputBaseUnits: first.jupBuild.otherAmountThreshold,
        outputMint: params.outputMint,
        quotedAtMs: nowFn(),
      }
    }

    lastFailedInputUnits = rawInputUnits
    // Abort immediately if price impact is already above the cap; larger buffers will only worsen it.
    assertAcceptablePriceImpact(first.jupBuild.priceImpactPct, maxPriceImpactRatio)
  }

  throw new Error(
    `Jupiter quote minimum output (${lastThreshold.toString()}) remained below required output (${params.requiredOutputBaseUnits.toString()}) after ${maxRetries + 1} attempts (max bufferPct=${lastBufferPct}%)`,
  )
}

async function validateAndExtractSwapParts(params: BuildAtomicPayTxParams) {
  const { quote, request, transferAmountBaseUnits } = params
  const { jupBuild } = quote

  const payer = assertValidAddress(params.payer, 'payer')
  const recipient = assertValidAddress(request.recipient, 'recipient')
  const quoteInputMint = assertValidAddress(quote.inputMint, 'quote.inputMint')
  const quoteOutputMint = assertValidAddress(quote.outputMint, 'quote.outputMint')
  const buildInputMint = assertValidAddress(jupBuild.inputMint, 'jupBuild.inputMint')
  const buildOutputMint = assertValidAddress(jupBuild.outputMint, 'jupBuild.outputMint')

  if (quoteOutputMint !== USDC_MAINNET_MINT || buildOutputMint !== USDC_MAINNET_MINT) {
    throw new Error(
      `Output mint must be mainnet USDC (${USDC_MAINNET_MINT}), got quote=${quoteOutputMint} build=${buildOutputMint}`,
    )
  }

  if (request.splToken !== undefined) {
    const requestSplToken = assertValidAddress(request.splToken, 'request.splToken')
    if (requestSplToken !== quoteOutputMint) {
      throw new Error(
        `Payment request splToken (${requestSplToken}) does not match quote outputMint (${quoteOutputMint})`,
      )
    }
  }

  if (quoteInputMint !== buildInputMint || quoteOutputMint !== buildOutputMint) {
    throw new Error(
      `Quote and Jupiter build mints disagree: quote=${quoteInputMint}->${quoteOutputMint}, build=${buildInputMint}->${buildOutputMint}`,
    )
  }

  if (jupBuild.swapMode !== 'ExactIn') {
    throw new Error(`Only ExactIn swaps are supported, got swapMode=${jupBuild.swapMode}`)
  }

  if (jupBuild.transactionVersion !== undefined && jupBuild.transactionVersion !== 0) {
    throw new Error(`Only v0 transactions are supported, got transactionVersion=${jupBuild.transactionVersion}`)
  }

  const quoteInAmount = parseUnsignedBigInt(quote.inputAmountBaseUnits, 'quote.inputAmountBaseUnits')
  const buildInAmount = parseUnsignedBigInt(jupBuild.inAmount, 'jupBuild.inAmount')
  const quoteOutAmount = parseUnsignedBigInt(quote.expectedOutputBaseUnits, 'quote.expectedOutputBaseUnits')
  const buildOutAmount = parseUnsignedBigInt(jupBuild.outAmount, 'jupBuild.outAmount')
  const quoteMinOutput = parseUnsignedBigInt(quote.minOutputBaseUnits, 'quote.minOutputBaseUnits')
  const buildMinOutput = parseUnsignedBigInt(jupBuild.otherAmountThreshold, 'jupBuild.otherAmountThreshold')

  if (quoteInAmount !== buildInAmount || quoteOutAmount !== buildOutAmount || quoteMinOutput !== buildMinOutput) {
    throw new Error(
      `Quote and Jupiter build amounts disagree: in(${quoteInAmount}/${buildInAmount}), out(${quoteOutAmount}/${buildOutAmount}), minOut(${quoteMinOutput}/${buildMinOutput})`,
    )
  }

  if (buildInAmount <= 0n) {
    throw new Error(`Jupiter build inAmount must be greater than 0, got ${jupBuild.inAmount}`)
  }

  assertValidTransferAmount(transferAmountBaseUnits)

  const earlierUsdc = params.usdcFromEarlierSwapBaseUnits ?? 0n
  if (earlierUsdc < 0n || (earlierUsdc > 0n && earlierUsdc >= transferAmountBaseUnits)) {
    throw new Error(
      `Earlier swap output (${earlierUsdc}) must be below the transfer amount (${transferAmountBaseUnits})`,
    )
  }
  if (buildMinOutput + earlierUsdc < transferAmountBaseUnits) {
    throw new Error(
      `Quote minimum output (${buildMinOutput.toString()}${earlierUsdc > 0n ? ` + ${earlierUsdc} from the earlier swap` : ''}) is below required transfer amount (${transferAmountBaseUnits.toString()})`,
    )
  }

  if (request.amount !== undefined) {
    const requestAmountBaseUnits = parseDecimalToBaseUnits(request.amount, USDC_DECIMALS)
    if (requestAmountBaseUnits !== transferAmountBaseUnits) {
      throw new Error(
        `Payment request amount "${request.amount}" (${requestAmountBaseUnits.toString()} base units) does not match transferAmountBaseUnits (${transferAmountBaseUnits.toString()})`,
      )
    }
  }

  const references = request.references.map((ref, idx) => assertValidAddress(ref, `request.references[${idx}]`))

  const defaultComputeUnitLimit = params.defaultComputeUnitLimit ?? DEFAULT_COMPUTE_UNIT_LIMIT
  assertValidComputeUnitLimit(defaultComputeUnitLimit, 'defaultComputeUnitLimit')

  if (!Array.isArray(jupBuild.computeBudgetInstructions)) {
    throw new Error('Jupiter build computeBudgetInstructions must be an array')
  }
  if (!Array.isArray(jupBuild.setupInstructions)) {
    throw new Error('Jupiter build setupInstructions must be an array')
  }
  if (!Array.isArray(jupBuild.otherInstructions)) {
    throw new Error('Jupiter build otherInstructions must be an array')
  }

  const rawComputeBudgetIxs = jupBuild.computeBudgetInstructions.map((ix, idx) => {
    const converted = convertJupInstruction(ix, `computeBudget[${idx}]`, payer)
    if (converted.programAddress !== COMPUTE_BUDGET_PROGRAM_ADDRESS) {
      throw new Error(`Unexpected program ${converted.programAddress} inside computeBudgetInstructions[${idx}]`)
    }
    return converted
  })

  let jupiterLimitIx: Instruction | null = null
  let jupiterPriceIx: Instruction | null = null
  const extraComputeBudgetIxs: Instruction[] = []

  for (let idx = 0; idx < rawComputeBudgetIxs.length; idx++) {
    const ix = rawComputeBudgetIxs[idx]
    const parsed = assertValidComputeBudgetInstruction(ix, `Jupiter computeBudget[${idx}]`)
    if (parsed.kind === 'limit') {
      if (jupiterLimitIx === null) {
        jupiterLimitIx = ix
      }
    } else if (parsed.kind === 'price') {
      if (jupiterPriceIx === null) {
        jupiterPriceIx = ix
      }
    } else {
      extraComputeBudgetIxs.push(ix)
    }
  }

  const setupInstructions = jupBuild.setupInstructions.map((ix, idx) =>
    convertJupInstruction(ix, `setup[${idx}]`, payer),
  )
  const swapInstruction = convertJupInstruction(jupBuild.swapInstruction, 'swap', payer)
  const cleanupInstruction = jupBuild.cleanupInstruction
    ? convertJupInstruction(jupBuild.cleanupInstruction, 'cleanup', payer)
    : null
  const otherInstructions = jupBuild.otherInstructions.map((ix, idx) =>
    convertJupInstruction(ix, `other[${idx}]`, payer),
  )
  const tipInstruction = jupBuild.tipInstruction ? convertJupInstruction(jupBuild.tipInstruction, 'tip', payer) : null

  await validateJupiterInstructions({
    inputMint: quoteInputMint,
    instructions: [
      ...setupInstructions.map((ix, idx) => ({ ix, section: `setup[${idx}]` })),
      { isSwap: true, ix: swapInstruction, section: 'swap' },
      ...(cleanupInstruction ? [{ ix: cleanupInstruction, section: 'cleanup' }] : []),
      ...otherInstructions.map((ix, idx) => ({ ix, section: `other[${idx}]` })),
      ...(tipInstruction ? [{ ix: tipInstruction, section: 'tip' }] : []),
    ],
    payer,
  })

  const lookupTables = convertLookupTables(jupBuild.addressesByLookupTableAddress)
  const lifetime = decodeBlockhashWithMetadata(jupBuild.blockhashWithMetadata)

  return {
    cleanupInstruction,
    defaultComputeUnitLimit,
    extraComputeBudgetIxs,
    jupiterLimitIx,
    jupiterPriceIx,
    lifetime,
    lookupTables,
    otherInstructions,
    payer,
    quote,
    recipient,
    references,
    setupInstructions,
    swapInstruction,
    tipInstruction,
    transferAmountBaseUnits,
  }
}

export async function buildRecipientTransferInstructions(params: {
  payer: ReturnType<typeof address>
  recipient: ReturnType<typeof address>
  references: ReturnType<typeof address>[]
  transferAmountBaseUnits: bigint
}): Promise<[Instruction, Instruction]> {
  const usdcMint = address(USDC_MAINNET_MINT)
  const [[payerUsdcAta], [recipientUsdcAta]] = await Promise.all([
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: params.payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: params.recipient,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
  ])

  const payerSigner = createNoopSigner(params.payer)

  const createRecipientAtaIx = getCreateAssociatedTokenIdempotentInstruction({
    ata: recipientUsdcAta,
    mint: usdcMint,
    owner: params.recipient,
    payer: payerSigner,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })

  const baseTransferIx = getTransferCheckedInstruction({
    amount: params.transferAmountBaseUnits,
    authority: payerSigner,
    decimals: USDC_DECIMALS,
    destination: recipientUsdcAta,
    mint: usdcMint,
    source: payerUsdcAta,
  })

  const transferWithReferencesIx: Instruction = {
    ...baseTransferIx,
    accounts: [
      ...baseTransferIx.accounts,
      ...params.references.map((ref) => ({
        address: ref,
        role: AccountRole.READONLY,
      })),
    ],
  }

  return [createRecipientAtaIx, transferWithReferencesIx]
}

function compileAndEncodeV0Message(params: {
  payer: ReturnType<typeof address>
  lifetime: ReturnType<typeof decodeBlockhashWithMetadata>
  limitIx: Instruction | null
  defaultComputeUnitLimit: number
  trailingInstructions: Instruction[]
  lookupTables: ReturnType<typeof convertLookupTables>
  quote: TokenPaymentQuote
}): CompiledAtomicPayTx {
  const baseMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(params.payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(params.lifetime, m),
    (m) =>
      params.limitIx
        ? appendTransactionMessageInstructions([params.limitIx], m)
        : setTransactionMessageComputeUnitLimit(params.defaultComputeUnitLimit, m),
    (m) => appendTransactionMessageInstructions(params.trailingInstructions, m),
  )

  const message =
    Object.keys(params.lookupTables).length > 0
      ? compressTransactionMessageUsingAddressLookupTables(baseMessage, params.lookupTables)
      : baseMessage

  try {
    const compiledTx = compileTransaction(message)
    const requiredSigners = Object.keys(compiledTx.signatures)
    if (requiredSigners.length !== 1 || requiredSigners[0] !== params.payer) {
      throw new Error(
        `Compiled transaction must require only payer (${params.payer}) as signer, got [${requiredSigners.join(', ')}]`,
      )
    }

    const wireBytes = transactionEncoder.encode(compiledTx)
    const serializedBase64 = base64Decoder.decode(wireBytes)

    return {
      byteLength: wireBytes.byteLength,
      maxAccounts: params.quote.maxAccounts,
      quote: params.quote,
      serializedBase64,
    }
  } catch (error) {
    if (isOversizedTransactionError(error)) {
      throw new TransactionTooLargeError(
        `Compiled transaction exceeded Solana v0 limits at maxAccounts=${params.quote.maxAccounts}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error, lastQuote: params.quote, maxAccounts: params.quote.maxAccounts },
      )
    }
    throw error
  }
}

/**
 * Payment flow — docs/TECHNICAL.md "Payment flow" step 5:
 * 5. Build transaction: combine instructions in the order below and compile a v0 transaction.
 *
 * Instruction order (docs/TECHNICAL.md — DO NOT REORDER):
 * | Order | Instruction                                         | Source                |
 * |-------|-----------------------------------------------------|-----------------------|
 * | 1     | Compute unit limit                                  | Jupiter / App default |
 * | 2     | Compute unit price                                  | Jupiter               |
 * | 3     | Setup                                               | Jupiter               |
 * | 4     | Swap                                                | Jupiter               |
 * | 5     | Create recipient's USDC account (idempotent)        | App                   |
 * | 6     | Exact-amount USDC `transferChecked` + `reference`   | App                   |
 * | 7     | Cleanup                                             | Jupiter               |
 * | 8     | `otherInstructions`, `tipInstruction` (if present)  | Jupiter               |
 */
export async function buildAtomicPayTx(params: BuildAtomicPayTxParams): Promise<CompiledAtomicPayTx> {
  const parts = await validateAndExtractSwapParts(params)
  const usdcMint = address(USDC_MAINNET_MINT)
  const [[payerUsdcAta], [recipientUsdcAta], [createRecipientAtaIx, transferWithReferencesIx]] = await Promise.all([
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: parts.payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: parts.recipient,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    buildRecipientTransferInstructions({
      payer: parts.payer,
      recipient: parts.recipient,
      references: parts.references,
      transferAmountBaseUnits: parts.transferAmountBaseUnits,
    }),
  ])

  const trailingInstructions: Instruction[] = [
    ...(parts.jupiterPriceIx ? [parts.jupiterPriceIx] : []),
    ...parts.extraComputeBudgetIxs,
    ...parts.setupInstructions,
    parts.swapInstruction,
    createRecipientAtaIx,
    transferWithReferencesIx,
    ...(parts.cleanupInstruction ? [parts.cleanupInstruction] : []),
    ...parts.otherInstructions,
    ...(parts.tipInstruction ? [parts.tipInstruction] : []),
  ]

  // Never allow untrusted Jupiter ALTs to supply any account used by our payment instructions.
  const protectedStaticAddresses = new Set([
    parts.payer,
    payerUsdcAta,
    parts.recipient,
    recipientUsdcAta,
    usdcMint,
    TOKEN_PROGRAM_ADDRESS,
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    SYSTEM_PROGRAM_ADDRESS,
    ...parts.references,
  ])
  const sanitizedLookupTables = excludeAddressesFromLookupTables(parts.lookupTables, protectedStaticAddresses)

  return compileAndEncodeV0Message({
    defaultComputeUnitLimit: parts.defaultComputeUnitLimit,
    lifetime: parts.lifetime,
    limitIx: parts.jupiterLimitIx,
    lookupTables: sanitizedLookupTables,
    payer: parts.payer,
    quote: parts.quote,
    trailingInstructions,
  })
}

/**
 * Two-transaction fallback — Transaction A (Swap only, output to payer's own USDC ATA):
 * Order: compute unit limit, compute unit price, setup, swap, cleanup, otherInstructions, tipInstruction.
 * Reuses the exact same safety checks and ALT compression as `buildAtomicPayTx`.
 */
export async function buildSwapOnlyTx(params: BuildAtomicPayTxParams): Promise<CompiledAtomicPayTx> {
  const parts = await validateAndExtractSwapParts(params)
  const usdcMint = address(USDC_MAINNET_MINT)
  const [[payerUsdcAta], [payerWsolAta]] = await Promise.all([
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: parts.payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    findAssociatedTokenPda({
      mint: address(WSOL_MINT),
      owner: parts.payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
  ])

  const trailingInstructions: Instruction[] = [
    ...(parts.jupiterPriceIx ? [parts.jupiterPriceIx] : []),
    ...parts.extraComputeBudgetIxs,
    ...parts.setupInstructions,
    parts.swapInstruction,
    ...(parts.cleanupInstruction ? [parts.cleanupInstruction] : []),
    ...parts.otherInstructions,
    ...(parts.tipInstruction ? [parts.tipInstruction] : []),
  ]

  const protectedStaticAddresses = new Set([
    parts.payer,
    payerUsdcAta,
    payerWsolAta,
    usdcMint,
    TOKEN_PROGRAM_ADDRESS,
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    SYSTEM_PROGRAM_ADDRESS,
  ])
  const sanitizedLookupTables = excludeAddressesFromLookupTables(parts.lookupTables, protectedStaticAddresses)

  return compileAndEncodeV0Message({
    defaultComputeUnitLimit: parts.defaultComputeUnitLimit,
    lifetime: parts.lifetime,
    limitIx: parts.jupiterLimitIx,
    lookupTables: sanitizedLookupTables,
    payer: parts.payer,
    quote: parts.quote,
    trailingInstructions,
  })
}

/**
 * Two-transaction fallback — Transaction B (Payment transfer only):
 * Order: compute unit limit (100k default), compute unit price (from Jupiter if present),
 * idempotent recipient USDC ATA creation, exact `transferChecked` + ordered read-only references.
 */
export async function buildTransferOnlyTx(params: BuildAtomicPayTxParams): Promise<CompiledAtomicPayTx> {
  const parts = await validateAndExtractSwapParts({
    ...params,
    defaultComputeUnitLimit: params.defaultComputeUnitLimit ?? DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT,
  })
  const [createRecipientAtaIx, transferWithReferencesIx] = await buildRecipientTransferInstructions({
    payer: parts.payer,
    recipient: parts.recipient,
    references: parts.references,
    transferAmountBaseUnits: parts.transferAmountBaseUnits,
  })

  const trailingInstructions: Instruction[] = [
    ...(parts.jupiterPriceIx ? [parts.jupiterPriceIx] : []),
    createRecipientAtaIx,
    transferWithReferencesIx,
  ]

  return compileAndEncodeV0Message({
    defaultComputeUnitLimit: parts.defaultComputeUnitLimit,
    lifetime: parts.lifetime,
    limitIx: null,
    lookupTables: {},
    payer: parts.payer,
    quote: parts.quote,
    trailingInstructions,
  })
}

async function shrinkWithBuilder(
  params: ShrinkIfTooLargeParams,
  builder: (buildParams: BuildAtomicPayTxParams) => Promise<CompiledAtomicPayTx>,
): Promise<CompiledAtomicPayTx> {
  const payer = params.payer ?? params.quoteParams.taker
  const retryDelayMs = params.retryDelayMs ?? params.quoteParams.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const delayFn = params.delayFn ?? params.quoteParams.delayFn ?? defaultDelay

  let currentTx: CompiledAtomicPayTx | null = params.tx ?? null
  let currentMaxAccounts: MaxAccountsStep | null = currentTx?.maxAccounts ?? null
  let lastQuote: TokenPaymentQuote | undefined = currentTx?.quote ?? params.initialQuote
  let lastOversizedReason: string | null = null

  if (currentTx && currentTx.byteLength <= MAX_TX_SIZE_BYTES) {
    return currentTx
  }
  if (currentTx) {
    lastOversizedReason = `${currentTx.byteLength} bytes`
  }

  if (!currentTx && params.initialQuote) {
    currentMaxAccounts = params.initialQuote.maxAccounts
    lastQuote = params.initialQuote
    try {
      const built = await builder({
        defaultComputeUnitLimit: params.defaultComputeUnitLimit,
        payer,
        quote: params.initialQuote,
        request: params.request,
        transferAmountBaseUnits: params.transferAmountBaseUnits,
        usdcFromEarlierSwapBaseUnits: params.usdcFromEarlierSwapBaseUnits,
      })
      if (built.byteLength <= MAX_TX_SIZE_BYTES) {
        return built
      }
      currentTx = built
      lastOversizedReason = `${built.byteLength} bytes`
    } catch (error) {
      if (!isOversizedTransactionError(error)) {
        throw error
      }
      lastOversizedReason = error instanceof Error ? error.message : String(error)
    }
  }

  const startMaxAccounts = params.quoteParams.maxAccounts ?? MAX_ACCOUNTS_LADDER[0]
  const stepsToTry: MaxAccountsStep[] =
    currentMaxAccounts !== null
      ? MAX_ACCOUNTS_LADDER.filter((step) => step < currentMaxAccounts)
      : MAX_ACCOUNTS_LADDER.filter((step) => step <= startMaxAccounts)

  let hasRequestedQuote = params.tx !== undefined || params.initialQuote !== undefined

  for (const nextMaxAccounts of stepsToTry) {
    if (hasRequestedQuote) {
      await delayFn(retryDelayMs)
    }
    hasRequestedQuote = true

    const nextQuote = await quoteForToken({
      ...params.quoteParams,
      delayFn,
      maxAccounts: nextMaxAccounts,
      retryDelayMs,
    })
    lastQuote = nextQuote

    try {
      const candidateTx = await builder({
        defaultComputeUnitLimit: params.defaultComputeUnitLimit,
        payer,
        quote: nextQuote,
        request: params.request,
        transferAmountBaseUnits: params.transferAmountBaseUnits,
        usdcFromEarlierSwapBaseUnits: params.usdcFromEarlierSwapBaseUnits,
      })
      currentTx = candidateTx
      if (candidateTx.byteLength <= MAX_TX_SIZE_BYTES) {
        return candidateTx
      }
      lastOversizedReason = `${candidateTx.byteLength} bytes`
    } catch (error) {
      if (!isOversizedTransactionError(error)) {
        throw error
      }
      currentTx = null
      lastOversizedReason = error instanceof Error ? error.message : String(error)
    }
  }

  throw new TransactionTooLargeError(
    `Compiled transaction (${lastOversizedReason ?? 'oversized'}) exceeds ${MAX_TX_SIZE_BYTES} bytes even at maxAccounts=20`,
    {
      byteLength: currentTx?.byteLength,
      lastQuote,
      maxAccounts: 20,
    },
  )
}

/**
 * Payment flow — docs/TECHNICAL.md "Payment flow" step 6:
 * 6. Size check: if it exceeds 1232 bytes, reduce `maxAccounts` 64 → 40 → 30 → 20.
 *
 * Walks `MAX_ACCOUNTS_LADDER` on real serialized wire sizes (and recovers when Kit throws
 * an oversized/too-many-accounts compile error), spacing re-quotes to respect Jupiter's rate limit.
 */
export async function shrinkIfTooLarge(params: ShrinkIfTooLargeParams): Promise<CompiledAtomicPayTx> {
  return shrinkWithBuilder(params, buildAtomicPayTx)
}

/**
 * Fits Transaction A (Swap only) through the exact same `64 -> 40 -> 30 -> 20` ladder
 * used for atomic transactions.
 */
export async function shrinkSwapOnlyIfTooLarge(params: ShrinkIfTooLargeParams): Promise<CompiledAtomicPayTx> {
  return shrinkWithBuilder(params, buildSwapOnlyTx)
}

/**
 * Payment flow — docs/TECHNICAL.md "Payment flow" step 7:
 * 7. Sign: single MWA signature. Refresh the quote if the user waits on confirmation.
 */
export async function refreshQuoteBeforeSign(params: RefreshQuoteParams): Promise<TokenPaymentQuote> {
  const maxAgeMs = params.maxAgeMs ?? 15_000
  const nowFn = params.nowFn ?? params.quoteParams.nowFn ?? Date.now
  const ageMs = nowFn() - params.currentQuote.quotedAtMs
  if (ageMs < maxAgeMs) {
    return params.currentQuote
  }
  return quoteForToken({
    ...params.quoteParams,
    maxAccounts: params.currentQuote.maxAccounts,
    nowFn,
  })
}

function extractPrimarySignatureFromSignedTx(signedTransactionBase64: string): string | null {
  try {
    const wireBytes = base64Encoder.encode(signedTransactionBase64)
    const decoded = transactionDecoder.decode(wireBytes)
    const firstSig = Object.values(decoded.signatures)[0]
    if (!firstSig || firstSig.byteLength !== 64) {
      return null
    }
    return base58Decoder.decode(firstSig)
  } catch {
    return null
  }
}

function formatChainError(err: unknown): string {
  if (typeof err === 'string') {
    return err
  }
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function isDefinitivePreSendRpcRejection(error: unknown): boolean {
  return error instanceof ProxyApiError && DEFINITIVE_PRE_SEND_RPC_ERROR_CODES.has(error.code)
}

interface SignatureStatusEntry {
  err: unknown
  confirmationStatus?: 'processed' | 'confirmed' | 'finalized' | null
}

function parseSignatureStatusEntry(response: unknown): SignatureStatusEntry | null {
  if (!response || typeof response !== 'object') {
    return null
  }
  const value = (response as { value?: unknown }).value
  if (!Array.isArray(value) || value.length === 0) {
    return null
  }
  const entry = value[0]
  if (!entry || typeof entry !== 'object') {
    return null
  }
  return entry as SignatureStatusEntry
}

/**
 * Payment flow — docs/TECHNICAL.md "Payment flow" step 8:
 * 8. Send: after confirmation, show "Paid", Solscan link, and leftover USDC (change).
 *
 * SAFETY GUARD:
 * - When `simulateOnly` (default `true`) is enabled, ONLY calls `simulateTransaction`
 *   with `sigVerify: true` and NEVER calls `sendTransaction`.
 * - When `simulateOnly` is `false`, simulates the signed transaction (`sigVerify: true`) first,
 *   sends with `sendTransaction`, verifies the returned signature matches the payer signature,
 *   polls `getSignatureStatuses` and resends identical bytes every ~2s until confirmed, failed
 *   on-chain, blockhash expired (with one final check), or 90s timeout.
 */
export async function sendAndConfirm(params: SendAndConfirmParams): Promise<PaymentExecutionResult> {
  const client = params.client ?? proxyClient
  const simulateOnly = params.simulateOnly ?? getDefaultSimulateOnly()
  const changeUsdc = formatBaseUnitsToUsdc(params.estimatedChangeBaseUnits ?? '0')
  const estimatedInputSpentBaseUnits = params.estimatedInputAmountBaseUnits ?? null
  const estimatedInputSpentUi =
    estimatedInputSpentBaseUnits !== null &&
    /^\d+$/.test(estimatedInputSpentBaseUnits) &&
    params.inputDecimals !== undefined
      ? formatBaseUnitsDecimal(BigInt(estimatedInputSpentBaseUnits), params.inputDecimals)
      : null

  // Always simulate signed transaction with sigVerify: true first (both simulate-only and live modes).
  const simulationResult = await client.rpc('simulateTransaction', [
    params.signedTransactionBase64,
    { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
  ])
  assertSimulationSucceeded(simulationResult, 'Signed transaction simulation')

  if (simulateOnly) {
    return {
      actualChangeBaseUnits: null,
      actualChangeUsdc: null,
      actualInputSpentBaseUnits: null,
      actualInputSpentUi: null,
      changeIsEstimated: true,
      estimatedChangeUsdc: changeUsdc,
      estimatedInputSpentBaseUnits,
      estimatedInputSpentUi,
      inputSpentIsEstimated: true,
      signature: null,
      simulated: true,
      simulationResult,
      solscanUrl: null,
      status: 'confirmed',
    }
  }

  const decodedSignature = extractPrimarySignatureFromSignedTx(params.signedTransactionBase64)
  if (params.expectedSignature && decodedSignature && params.expectedSignature !== decodedSignature) {
    throw new Error(
      `Signed transaction signature (${decodedSignature}) does not match expected payer signature (${params.expectedSignature}).`,
    )
  }
  const expectedSignature = params.expectedSignature ?? decodedSignature
  if (!expectedSignature) {
    throw new Error('Cannot send transaction: missing verified payer signature.')
  }

  const sendOptions = {
    encoding: 'base64',
    maxRetries: 0,
    preflightCommitment: 'confirmed',
    skipPreflight: false,
  }

  // Initial sendTransaction call. Our signature is fixed by the signed bytes, so whatever the RPC
  // answers, the chain is asked about that signature: it is never "failed" just because the answer
  // looked wrong, since the transaction may still have been broadcast (a retry could then pay twice).
  try {
    await client.rpc<unknown>('sendTransaction', [params.signedTransactionBase64, sendOptions])
  } catch (error) {
    // Only an explicit preflight/validation rejection proves the transaction was not broadcast.
    if (isDefinitivePreSendRpcRejection(error)) {
      throw error
    }
    // Network/timeout errors during sendTransaction may mean the tx already reached the cluster;
    // keep the deterministic signature and transition into status polling rather than claiming failure.
  }

  const solscanUrl = getSolscanTxUrl(expectedSignature)
  params.onSubmitted?.({ signature: expectedSignature, solscanUrl })

  const pollIntervalMs = params.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const confirmTimeoutMs = params.confirmTimeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS
  const delayFn = params.delayFn ?? defaultDelay
  const nowFn = params.nowFn ?? Date.now
  const startedAt = nowFn()

  const baseLiveResult = {
    actualChangeBaseUnits: null as string | null,
    actualChangeUsdc: null as string | null,
    actualInputSpentBaseUnits: null as string | null,
    actualInputSpentUi: null as string | null,
    changeIsEstimated: true,
    estimatedChangeUsdc: changeUsdc,
    estimatedInputSpentBaseUnits,
    estimatedInputSpentUi,
    inputSpentIsEstimated: true,
    signature: expectedSignature,
    simulated: false,
    simulationResult,
    solscanUrl,
  }

  let blockhashExpired = false
  let timedOut = false

  for (;;) {
    // 1. Poll signature status; network errors never mark the payment failed.
    try {
      const statusResponse = await client.rpc('getSignatureStatuses', [
        [expectedSignature],
        { searchTransactionHistory: true },
      ])
      const entry = parseSignatureStatusEntry(statusResponse)
      if (entry) {
        if (entry.err !== null && entry.err !== undefined) {
          return {
            ...baseLiveResult,
            errorMessage: `Transaction failed on-chain: ${formatChainError(entry.err)}`,
            status: 'failed',
          }
        }
        if (entry.confirmationStatus === 'confirmed' || entry.confirmationStatus === 'finalized') {
          let txResponse: unknown = null
          if (params.payer) {
            try {
              txResponse = await client.rpc('getTransaction', [
                expectedSignature,
                { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
              ])
            } catch {
              txResponse = null
            }
          }

          const deltas = params.payer
            ? extractActualBalanceDeltasFromTransaction({
                inputDecimals: params.inputDecimals,
                inputMint: params.inputMint,
                payer: params.payer,
                transaction: txResponse,
              })
            : {
                actualChangeBaseUnits: null,
                actualChangeUsdc: null,
                actualInputSpentBaseUnits: null,
                actualInputSpentUi: null,
              }

          return {
            ...baseLiveResult,
            actualChangeBaseUnits: deltas.actualChangeBaseUnits?.toString() ?? null,
            actualChangeUsdc: deltas.actualChangeUsdc,
            actualInputSpentBaseUnits: deltas.actualInputSpentBaseUnits?.toString() ?? null,
            actualInputSpentUi: deltas.actualInputSpentUi,
            changeIsEstimated: deltas.actualChangeUsdc === null,
            errorMessage: null,
            inputSpentIsEstimated: deltas.actualInputSpentUi === null,
            status: 'confirmed',
          }
        }
      }
    } catch {
      // Transient network error while polling — keep polling, never claim on-chain failure.
    }

    // 2. If we just ran the mandatory final check after expiry or timeout, report unknown.
    if (blockhashExpired || timedOut) {
      return {
        ...baseLiveResult,
        errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
        status: 'unknown',
      }
    }

    // 3. Check overall 90s timeout -> perform one final status check without resending.
    if (nowFn() - startedAt >= confirmTimeoutMs) {
      timedOut = true
      continue
    }

    // 4. Check blockhash expiry against quote's lastValidBlockHeight.
    if (params.lastValidBlockHeight !== undefined) {
      try {
        const blockHeight = await client.rpc<unknown>('getBlockHeight', [{ commitment: 'confirmed' }])
        if (
          typeof blockHeight === 'number' &&
          Number.isFinite(blockHeight) &&
          blockHeight >= 0 &&
          BigInt(Math.floor(blockHeight)) > params.lastValidBlockHeight
        ) {
          blockhashExpired = true
          if (!params.shouldStopResending?.()) {
            await delayFn(pollIntervalMs)
          }
          continue
        }
      } catch {
        // Network error on getBlockHeight — keep polling without declaring expired or failed.
      }
    }

    // 5. If the screen was abandoned/unmounted, stop resending while preserving signature & unknown status.
    if (params.shouldStopResending?.()) {
      return {
        ...baseLiveResult,
        errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
        status: 'unknown',
      }
    }

    await delayFn(pollIntervalMs)

    if (params.shouldStopResending?.()) {
      return {
        ...baseLiveResult,
        errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
        status: 'unknown',
      }
    }

    // Re-check timeout before resending.
    if (nowFn() - startedAt >= confirmTimeoutMs) {
      timedOut = true
      continue
    }

    // 6. Resend the exact same signed bytes (same signature -> idempotent, cannot double-pay).
    try {
      await client.rpc('sendTransaction', [params.signedTransactionBase64, sendOptions])
    } catch {
      // Ignore transient/AlreadyProcessed resend errors and continue polling getSignatureStatuses.
    }
  }
}

function formatBaseUnitsToUsdc(baseUnits: string): string {
  if (!/^\d+$/.test(baseUnits)) {
    return '0.00'
  }
  const value = BigInt(baseUnits)
  if (value <= 0n) {
    return '0.00'
  }
  return formatBaseUnitsDecimal(value, USDC_DECIMALS, { minFractionDigits: 4 })
}
