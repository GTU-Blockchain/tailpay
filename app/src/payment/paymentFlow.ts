import { proxyClient } from '@/src/api/proxyClient'
import {
  BuildAtomicPayTxParams,
  CompiledAtomicPayTx,
  MAX_ACCOUNTS_LADDER,
  MAX_TX_SIZE_BYTES,
  PaymentExecutionResult,
  QuoteForTokenParams,
  RefreshQuoteParams,
  SendAndConfirmParams,
  ShrinkIfTooLargeParams,
  TokenPaymentQuote,
} from '@/src/payment/types'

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
 *
 * STUB: Requests a single `/jup/build` quote (mock or live via proxyClient) without the real
 * iterative threshold-bump loop yet.
 */
export async function quoteForToken(params: QuoteForTokenParams): Promise<TokenPaymentQuote> {
  const client = params.client ?? proxyClient
  const bufferPct = params.initialBufferPct ?? 2
  const maxAccounts = params.maxAccounts ?? 64
  const slippageBps = params.slippageBps ?? 100
  const outputPriceUsd = params.outputPriceUsd ?? 1

  // Approximate required input amount using CoinGecko reference price + initial buffer
  const requiredUsd = (Number(params.requiredOutputBaseUnits) / 1e6) * outputPriceUsd
  const bufferedUsd = requiredUsd * (1 + bufferPct / 100)
  const safeInputPrice = params.inputPriceUsd > 0 ? params.inputPriceUsd : 1
  const rawInputUnits = Math.max(1, Math.ceil((bufferedUsd / safeInputPrice) * 10 ** params.inputDecimals))

  const jupBuild = await client.buildSwap({
    amount: String(rawInputUnits),
    inputMint: params.inputMint,
    maxAccounts: String(maxAccounts),
    outputMint: params.outputMint,
    slippageBps: String(slippageBps),
    taker: params.taker,
  })

  // TODO(payment): Step 4 — if BigInt(jupBuild.otherAmountThreshold) < params.requiredOutputBaseUnits,
  // increase bufferPct by +1% and re-quote until threshold >= requiredOutputBaseUnits (bounded retries).
  const outBig = BigInt(jupBuild.outAmount)
  const changeBig = outBig > params.requiredOutputBaseUnits ? outBig - params.requiredOutputBaseUnits : 0n

  return {
    bufferPct,
    estimatedChangeBaseUnits: changeBig.toString(),
    expectedOutputBaseUnits: jupBuild.outAmount,
    inputAmountBaseUnits: jupBuild.inAmount,
    inputMint: params.inputMint,
    jupBuild,
    maxAccounts,
    minOutputBaseUnits: jupBuild.otherAmountThreshold,
    outputMint: params.outputMint,
    quotedAtMs: Date.now(),
  }
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 5:
 * 5. İşlemi kur: Talimatlar aşağıdaki sırayla birleştirilip v0 işlem derlenir.
 *
 * Talimat sırası (docs/TECHNICAL.md — DO NOT REORDER):
 * | Sıra | Talimat                                              | Kaynak   |
 * |------|------------------------------------------------------|----------|
 * | 1    | Compute unit limit                                   | Jupiter  |
 * | 2    | Compute unit fiyatı                                  | Jupiter  |
 * | 3    | Setup                                                | Jupiter  |
 * | 4    | Swap                                                 | Jupiter  |
 * | 5    | Alıcının USDC hesabını oluştur (idempotent)          | Uygulama |
 * | 6    | Alıcıya tam tutarda USDC `transferChecked` + `reference` | Uygulama |
 * | 7    | Cleanup                                              | Jupiter  |
 * | 8    | `otherInstructions`, `tipInstruction` (varsa)        | Jupiter  |
 *
 * STUB: Returns a placeholder compiled transaction envelope instead of compiling real v0 bytes + ALTs.
 */
export async function buildAtomicPayTx(params: BuildAtomicPayTxParams): Promise<CompiledAtomicPayTx> {
  // TODO(payment): Assemble instructions in the exact 8-step order above using @solana/kit,
  // fetch ALT accounts via proxy /rpc (`getMultipleAccounts`), and compile a v0 transaction.
  const stubPayload = `STUB_V0_TX:${params.payer}:${params.request.recipient}:${params.transferAmountBaseUnits.toString()}`
  const estimatedByteLength = 780

  return {
    byteLength: estimatedByteLength,
    maxAccounts: params.quote.maxAccounts,
    quote: params.quote,
    serializedBase64: stubPayload,
  }
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 6:
 * 6. Boyut kontrolü: 1232 baytı aşarsa `maxAccounts` 64 → 40 → 30 → 20 düşürülür.
 *
 * STUB: Walks MAX_ACCOUNTS_LADDER if `tx.byteLength > MAX_TX_SIZE_BYTES`; returns the first tx
 * that fits or throws if even `maxAccounts=20` exceeds 1232 bytes.
 */
export async function shrinkIfTooLarge(params: ShrinkIfTooLargeParams): Promise<CompiledAtomicPayTx> {
  let currentTx = params.tx
  if (currentTx.byteLength <= MAX_TX_SIZE_BYTES) {
    return currentTx
  }

  for (const nextMaxAccounts of MAX_ACCOUNTS_LADDER) {
    if (nextMaxAccounts >= currentTx.maxAccounts) {
      continue
    }
    const nextQuote = await quoteForToken({
      ...params.quoteParams,
      maxAccounts: nextMaxAccounts,
    })
    currentTx = await buildAtomicPayTx({
      payer: params.quoteParams.taker,
      quote: nextQuote,
      request: params.request,
      transferAmountBaseUnits: params.transferAmountBaseUnits,
    })
    if (currentTx.byteLength <= MAX_TX_SIZE_BYTES) {
      return currentTx
    }
  }

  throw new Error(
    `Compiled transaction (${currentTx.byteLength} bytes) exceeds ${MAX_TX_SIZE_BYTES} bytes even at maxAccounts=20`,
  )
}

/**
 * Payment flow — docs/TECHNICAL.md "Ödeme akışı" step 7:
 * 7. İmza: Tek MWA imzası. Onayda beklenirse teklif tazelenir.
 *
 * STUB: Re-fetches a fresh quote if the current quote is older than `maxAgeMs` (default 15s)
 * before the caller requests the single MWA signature.
 */
export async function refreshQuoteBeforeSign(params: RefreshQuoteParams): Promise<TokenPaymentQuote> {
  const maxAgeMs = params.maxAgeMs ?? 15_000
  const ageMs = Date.now() - params.currentQuote.quotedAtMs
  if (ageMs < maxAgeMs) {
    return params.currentQuote
  }
  return quoteForToken({
    ...params.quoteParams,
    maxAccounts: params.currentQuote.maxAccounts,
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
      { commitment: 'confirmed', encoding: 'base64' },
    ])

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
