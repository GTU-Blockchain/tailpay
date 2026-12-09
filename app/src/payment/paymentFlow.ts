import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createNoopSigner,
  createTransactionMessage,
  getBase64Decoder,
  getTransactionEncoder,
  getU32Decoder,
  type Instruction,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'
import { proxyClient } from '@/src/api/proxyClient'
import {
  BuildAtomicPayTxParams,
  CompiledAtomicPayTx,
  DEFAULT_COMPUTE_UNIT_LIMIT,
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  DEFAULT_MAX_QUOTE_RETRIES,
  MAX_ACCOUNTS_LADDER,
  MAX_TX_SIZE_BYTES,
  MaxAccountsStep,
  PaymentExecutionResult,
  QuoteForTokenParams,
  RefreshQuoteParams,
  SendAndConfirmParams,
  ShrinkIfTooLargeParams,
  TokenPaymentQuote,
  TransactionTooLargeError,
  USDC_DECIMALS,
} from '@/src/payment/types'
import {
  assertValidAddress,
  assertValidTransferAmount,
  ceilDivBigInt,
  convertJupInstruction,
  convertLookupTables,
  decodeBlockhashWithMetadata,
  isOversizedTransactionError,
  MAX_U64,
  numberToRational,
  parseDecimalToBaseUnits,
  parseUnsignedBigInt,
} from '@/src/payment/validation'
import { assertSimulationSucceeded } from '@/src/payment/verifyTx'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const COMPUTE_BUDGET_PROGRAM_ADDRESS = address('ComputeBudget111111111111111111111111111111')
const COMPUTE_UNIT_LIMIT_DISCRIMINATOR = 2
const COMPUTE_UNIT_PRICE_DISCRIMINATOR = 3
const MAX_COMPUTE_UNIT_LIMIT = 1_400_000

const base64Decoder = getBase64Decoder()
const transactionEncoder = getTransactionEncoder()
const u32Decoder = getU32Decoder()

function defaultDelay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isSetComputeUnitLimitInstruction(ix: Instruction): boolean {
  return (
    ix.programAddress === COMPUTE_BUDGET_PROGRAM_ADDRESS &&
    ix.data !== undefined &&
    ix.data.byteLength === 5 &&
    ix.data[0] === COMPUTE_UNIT_LIMIT_DISCRIMINATOR
  )
}

function isSetComputeUnitPriceInstruction(ix: Instruction): boolean {
  return (
    ix.programAddress === COMPUTE_BUDGET_PROGRAM_ADDRESS &&
    ix.data !== undefined &&
    ix.data.byteLength === 9 &&
    ix.data[0] === COMPUTE_UNIT_PRICE_DISCRIMINATOR
  )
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

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" steps 2, 3, and 4:
 * 2. Giriş miktarı: CoinGecko fiyatıyla gereken token miktarı hesaplanır, %2 fazla pay eklenir.
 * 3. Teklif: Proxy üzerinden `GET /swap/v2/build` (`taker`, `slippageBps`, `maxAccounts=64`).
 * 4. Eşik kontrolü: `otherAmountThreshold` ödeme tutarının altındaysa fazla pay %1 artırılıp yeniden istenir.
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

  const client = params.client ?? proxyClient
  const delayFn = params.delayFn ?? defaultDelay
  const nowFn = params.nowFn ?? Date.now
  const maxAccounts = params.maxAccounts ?? 64
  const outputScale = 10n ** BigInt(USDC_DECIMALS)
  const inputScale = 10n ** BigInt(params.inputDecimals)
  const inputPrice = numberToRational(params.inputPriceUsd, 'inputPriceUsd')
  const outputPrice = numberToRational(outputPriceUsd, 'outputPriceUsd')
  const baseBuffer = numberToRational(initialBufferPct, 'initialBufferPct')

  let previousInputUnits = 0n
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

    const requestedAmount = rawInputUnits.toString()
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
    if (jupBuild.inAmount !== requestedAmount || inBig !== rawInputUnits) {
      throw new Error(`Jupiter build inAmount mismatch: requested ${requestedAmount}, got ${jupBuild.inAmount}`)
    }

    const outBig = parseUnsignedBigInt(jupBuild.outAmount, 'jupBuild.outAmount')
    const thresholdBig = parseUnsignedBigInt(jupBuild.otherAmountThreshold, 'jupBuild.otherAmountThreshold')

    lastThreshold = thresholdBig

    if (thresholdBig >= params.requiredOutputBaseUnits) {
      const changeBig = outBig > params.requiredOutputBaseUnits ? outBig - params.requiredOutputBaseUnits : 0n
      return {
        bufferPct: currentBufferPct,
        estimatedChangeBaseUnits: changeBig.toString(),
        expectedOutputBaseUnits: jupBuild.outAmount,
        inputAmountBaseUnits: jupBuild.inAmount,
        inputMint: params.inputMint,
        jupBuild,
        maxAccounts,
        minOutputBaseUnits: jupBuild.otherAmountThreshold,
        outputMint: params.outputMint,
        quotedAtMs: nowFn(),
      }
    }
  }

  throw new Error(
    `Jupiter quote minimum output (${lastThreshold.toString()}) remained below required output (${params.requiredOutputBaseUnits.toString()}) after ${maxRetries + 1} attempts (max bufferPct=${lastBufferPct}%)`,
  )
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 5:
 * 5. İşlemi kur: Talimatlar aşağıdaki sırayla birleştirilip v0 işlem derlenir.
 *
 * Talimat sırası (docs/TECHNICAL.md — DO NOT REORDER):
 * | Sıra | Talimat                                              | Kaynak   |
 * |------|------------------------------------------------------|----------|
 * | 1    | Compute unit limit                                   | Jupiter / App default |
 * | 2    | Compute unit fiyatı                                  | Jupiter  |
 * | 3    | Setup                                                | Jupiter  |
 * | 4    | Swap                                                 | Jupiter  |
 * | 5    | Alıcının USDC hesabını oluştur (idempotent)          | Uygulama |
 * | 6    | Alıcıya tam tutarda USDC `transferChecked` + `reference` | Uygulama |
 * | 7    | Cleanup                                              | Jupiter  |
 * | 8    | `otherInstructions`, `tipInstruction` (varsa)        | Jupiter  |
 */
export async function buildAtomicPayTx(params: BuildAtomicPayTxParams): Promise<CompiledAtomicPayTx> {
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

  if (buildMinOutput < transferAmountBaseUnits) {
    throw new Error(
      `Quote minimum output (${buildMinOutput.toString()}) is below required transfer amount (${transferAmountBaseUnits.toString()})`,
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

  for (const ix of rawComputeBudgetIxs) {
    if (isSetComputeUnitLimitInstruction(ix)) {
      if (jupiterLimitIx === null) {
        const units = u32Decoder.decode(ix.data!, 1)
        assertValidComputeUnitLimit(units, 'Jupiter SetComputeUnitLimit')
        jupiterLimitIx = ix
      }
    } else if (isSetComputeUnitPriceInstruction(ix)) {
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

  const lookupTables = convertLookupTables(jupBuild.addressesByLookupTableAddress)
  const lifetime = decodeBlockhashWithMetadata(jupBuild.blockhashWithMetadata)

  const usdcMint = address(USDC_MAINNET_MINT)
  const [[payerUsdcAta], [recipientUsdcAta]] = await Promise.all([
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    findAssociatedTokenPda({
      mint: usdcMint,
      owner: recipient,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
  ])

  const payerSigner = createNoopSigner(payer)

  const createRecipientAtaIx = getCreateAssociatedTokenIdempotentInstruction({
    ata: recipientUsdcAta,
    mint: usdcMint,
    owner: recipient,
    payer: payerSigner,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })

  const baseTransferIx = getTransferCheckedInstruction({
    amount: transferAmountBaseUnits,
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
      ...references.map((ref) => ({
        address: ref,
        role: AccountRole.READONLY,
      })),
    ],
  }

  const trailingInstructions: Instruction[] = [
    ...(jupiterPriceIx ? [jupiterPriceIx] : []),
    ...extraComputeBudgetIxs,
    ...setupInstructions,
    swapInstruction,
    createRecipientAtaIx,
    transferWithReferencesIx,
    ...(cleanupInstruction ? [cleanupInstruction] : []),
    ...otherInstructions,
    ...(tipInstruction ? [tipInstruction] : []),
  ]

  // Position 1 is always ComputeUnitLimit (either Jupiter's or our fallback), never duplicated.
  const baseMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) =>
      jupiterLimitIx
        ? appendTransactionMessageInstructions([jupiterLimitIx], m)
        : setTransactionMessageComputeUnitLimit(defaultComputeUnitLimit, m),
    (m) => appendTransactionMessageInstructions(trailingInstructions, m),
  )

  const message =
    Object.keys(lookupTables).length > 0
      ? compressTransactionMessageUsingAddressLookupTables(baseMessage, lookupTables)
      : baseMessage

  try {
    const compiledTx = compileTransaction(message)
    const requiredSigners = Object.keys(compiledTx.signatures)
    if (requiredSigners.length !== 1 || requiredSigners[0] !== payer) {
      throw new Error(
        `Compiled transaction must require only payer (${payer}) as signer, got [${requiredSigners.join(', ')}]`,
      )
    }

    const wireBytes = transactionEncoder.encode(compiledTx)
    const serializedBase64 = base64Decoder.decode(wireBytes)

    return {
      byteLength: wireBytes.byteLength,
      maxAccounts: quote.maxAccounts,
      quote,
      serializedBase64,
    }
  } catch (error) {
    if (isOversizedTransactionError(error)) {
      throw new TransactionTooLargeError(
        `Compiled transaction exceeded Solana v0 limits at maxAccounts=${quote.maxAccounts}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error, maxAccounts: quote.maxAccounts },
      )
    }
    throw error
  }
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 6:
 * 6. Boyut kontrolü: 1232 baytı aşarsa `maxAccounts` 64 → 40 → 30 → 20 düşürülür.
 *
 * Walks `MAX_ACCOUNTS_LADDER` on real serialized wire sizes (and recovers when Kit throws
 * an oversized/too-many-accounts compile error), spacing re-quotes to respect Jupiter's rate limit.
 */
export async function shrinkIfTooLarge(params: ShrinkIfTooLargeParams): Promise<CompiledAtomicPayTx> {
  const payer = params.payer ?? params.quoteParams.taker
  const retryDelayMs = params.retryDelayMs ?? params.quoteParams.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const delayFn = params.delayFn ?? params.quoteParams.delayFn ?? defaultDelay

  let currentTx: CompiledAtomicPayTx | null = params.tx ?? null
  let currentMaxAccounts: MaxAccountsStep | null = currentTx?.maxAccounts ?? null
  let lastOversizedReason: string | null = null

  if (currentTx && currentTx.byteLength <= MAX_TX_SIZE_BYTES) {
    return currentTx
  }
  if (currentTx) {
    lastOversizedReason = `${currentTx.byteLength} bytes`
  }

  if (!currentTx && params.initialQuote) {
    currentMaxAccounts = params.initialQuote.maxAccounts
    try {
      const built = await buildAtomicPayTx({
        defaultComputeUnitLimit: params.defaultComputeUnitLimit,
        payer,
        quote: params.initialQuote,
        request: params.request,
        transferAmountBaseUnits: params.transferAmountBaseUnits,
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

    try {
      const candidateTx = await buildAtomicPayTx({
        defaultComputeUnitLimit: params.defaultComputeUnitLimit,
        payer,
        quote: nextQuote,
        request: params.request,
        transferAmountBaseUnits: params.transferAmountBaseUnits,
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
      maxAccounts: 20,
    },
  )
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 7:
 * 7. İmza: Tek MWA imzası. Onayda beklenirse teklif tazelenir.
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

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 8:
 * 8. Gönder: Onaydan sonra "Ödendi", Solscan linki ve artan USDC ("üstü") gösterilir.
 *
 * SAFETY GUARD (active now): When `simulateOnly` (from `EXPO_PUBLIC_SIMULATE_ONLY`, default `true`)
 * is `true`, this function MUST ONLY call `simulateTransaction` via proxy `/rpc` and NEVER call
 * `sendTransaction`.
 */
export async function sendAndConfirm(params: SendAndConfirmParams): Promise<PaymentExecutionResult> {
  const client = params.client ?? proxyClient
  const simulateOnly = params.simulateOnly ?? getDefaultSimulateOnly()
  const changeUsdc = formatBaseUnitsToUsdc(params.estimatedChangeBaseUnits ?? '0')

  if (simulateOnly) {
    const simulationResult = await client.rpc('simulateTransaction', [
      params.signedTransactionBase64,
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    assertSimulationSucceeded(simulationResult, 'Signed transaction simulation')

    return {
      estimatedChangeUsdc: changeUsdc,
      signature: null,
      simulated: true,
      simulationResult,
      solscanUrl: null,
    }
  }

  // TODO(payment): Implement live `sendTransaction` + `getSignatureStatuses` confirmation polling
  // once real v0 transaction assembly and MWA signing are wired up.
  throw new Error('Live sendTransaction is not implemented yet; keep EXPO_PUBLIC_SIMULATE_ONLY=true.')
}

function formatBaseUnitsToUsdc(baseUnits: string): string {
  const parsed = Number(baseUnits)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return '0.00'
  }
  return (parsed / 1e6).toFixed(4)
}
