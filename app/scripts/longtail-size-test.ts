/**
 * Read-only measurement script for "Long-tail token payment test" (docs/TODO.md).
 *
 * Measures whether a Jupiter Swap V2 `/build` swap + exact USDC transferChecked +
 * idempotent recipient ATA creation + Solana Pay reference fits inside a single
 * Solana v0 transaction (1232 bytes) across liquidity tiers, at which `maxAccounts`
 * step (`64 -> 40 -> 30 -> 20`) it fits, and whether the two-tx fallback is needed.
 *
 * SAFETY:
 * - Strictly read-only: NEVER signs or broadcasts (`sendTransaction`) any transaction.
 * - Never reads `.env` files or handles private keys.
 * - Only simulates (`sigVerify: false, replaceRecentBlockhash: true`) for BONK, which
 *   the public test payer holds.
 *
 * Run from `app/`:
 *   ../proxy/node_modules/.bin/tsx scripts/longtail-size-test.ts
 * or (if tsx is installed globally / via npx):
 *   npx tsx scripts/longtail-size-test.ts
 */

import { generateKeyPairSync } from 'node:crypto'
import {
  address,
  getBase58Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
} from '@solana/kit'
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { createProxyClient, ProxyApiError, type ProxyClient } from '@/src/api/proxyClient'
import {
  buildAtomicPayTx,
  buildTransferOnlyTx,
  quoteForToken,
  shrinkIfTooLarge,
  shrinkSwapOnlyIfTooLarge,
} from '@/src/payment/paymentFlow'
import {
  type CompiledAtomicPayTx,
  MAX_TX_SIZE_BYTES,
  type MaxAccountsStep,
  type TokenPaymentQuote,
  TransactionTooLargeError,
} from '@/src/payment/types'
import { verifyCompiledAtomicPayTx } from '@/src/payment/verifyTx'
import { type SolanaPayTransferRequest, USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const DEFAULT_DEPLOYED_PROXY_URL = 'https://tailpaysol.vercel.app'
const PAYER_ADDRESS = '4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs'
const EXISTING_RECIPIENT_ADDRESS = '9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi'
const PAYMENT_AMOUNT_USDC = '0.10'
const PAYMENT_AMOUNT_BASE_UNITS = 100_000n
const JUPITER_MIN_SPACING_MS = 1_250
const RATE_LIMIT_BACKOFF_MS = 5_000

const base58Decoder = getBase58Decoder()
const base64Encoder = getBase64Encoder()
const transactionDecoder = getTransactionDecoder()
const compiledMessageDecoder = getCompiledTransactionMessageDecoder()

type LiquidityTier = 'big' | 'mid' | 'long-tail'

interface CandidateToken {
  label: string
  mint: string
  tier: LiquidityTier
  simulate?: boolean
}

const CANDIDATE_TOKENS: readonly CandidateToken[] = [
  // Big memecoins
  { label: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', simulate: true, tier: 'big' },
  { label: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', tier: 'big' },
  { label: 'POPCAT', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', tier: 'big' },
  // Mid-tier SPL tokens
  { label: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', tier: 'mid' },
  { label: 'ORCA', mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', tier: 'mid' },
  // Long-tail low-liquidity (<$500k) classic SPL tokens
  { label: 'WEN', mint: 'WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk', tier: 'long-tail' },
  { label: 'ETCHY', mint: 'GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH', tier: 'long-tail' },
  { label: 'Pois', mint: 'CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump', tier: 'long-tail' },
  { label: 'SAMO', mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', tier: 'long-tail' },
  { label: 'SILLY', mint: '7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs', tier: 'long-tail' },
  { label: 'FIDA', mint: 'EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp', tier: 'long-tail' },
]

interface SimulationSummary {
  err: unknown
  unitsConsumed: number | null
}

interface RecipientMeasurement {
  recipientKind: 'existing-ata' | 'fresh-no-ata'
  recipient: string
  routeFound: boolean
  initial64ByteLength: number | null
  initial64Oversized: boolean
  finalByteLength: number | null
  fitMaxAccounts: MaxAccountsStep | null
  needsTwoTxFallback: boolean
  fallbackTxABytes: number | null
  fallbackTxBBytes: number | null
  lutCount: number | null
  jupLutCount: number | null
  instructionCount: number | null
  routeHops: number | null
  dexLabels: string[]
  error: string | null
  simulation: SimulationSummary | null
}

interface TokenMeasurement {
  label: string
  symbol: string
  mint: string
  tier: LiquidityTier
  decimals: number
  isClassicSpl: boolean
  priceUsd: number | null
  totalLiquidityUsd: number | null
  topPoolLiquidityUsd: number | null
  topPoolDex: string | null
  existingRecipient: RecipientMeasurement
  freshRecipient: RecipientMeasurement
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Generates a valid on-curve Ed25519 Solana public address and immediately discards
 * any private key material (never stored, exported, or logged).
 */
function generateRandomSolanaAddress(): string {
  const { publicKey } = generateKeyPairSync('ed25519')
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' })
  // Ed25519 SPKI DER is 44 bytes: 12-byte ASN.1 prefix + 32-byte raw public key.
  const rawPublicKey = new Uint8Array(spkiDer.subarray(spkiDer.length - 32))
  return base58Decoder.decode(rawPublicKey)
}

/**
 * Wraps `ProxyClient` so every `buildSwap` call respects Jupiter's 1 req/s rate limit
 * and retries once on HTTP 429 (`RATE_LIMITED` / `UPSTREAM_RATE_LIMITED`).
 */
function createRateLimitedProxyClient(inner: ProxyClient): ProxyClient {
  let lastJupCallAt = 0

  return {
    ...inner,
    async buildSwap(query) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const now = Date.now()
        const waitMs = Math.max(0, lastJupCallAt + JUPITER_MIN_SPACING_MS - now)
        if (waitMs > 0) {
          await sleep(waitMs)
        }
        lastJupCallAt = Date.now()
        try {
          return await inner.buildSwap(query)
        } catch (error) {
          const isRateLimit =
            error instanceof ProxyApiError &&
            (error.status === 429 || error.code === 'RATE_LIMITED' || error.code === 'UPSTREAM_RATE_LIMITED')
          if (isRateLimit && attempt === 0) {
            console.warn(`  [rate-limit] 429 on /jup/build, backing off ${RATE_LIMIT_BACKOFF_MS}ms...`)
            await sleep(RATE_LIMIT_BACKOFF_MS)
            continue
          }
          throw error
        }
      }
      throw new Error('Unreachable rate-limit loop exit')
    },
  }
}

function inspectCompiledTx(tx: CompiledAtomicPayTx): {
  lutCount: number
  jupLutCount: number
  instructionCount: number
  routeHops: number
  dexLabels: string[]
} {
  const wireBytes = base64Encoder.encode(tx.serializedBase64)
  const decodedTx = transactionDecoder.decode(wireBytes)
  const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)

  if (compiledMsg.version !== 0) {
    throw new Error(`Expected v0 transaction message, got version ${String(compiledMsg.version)}`)
  }
  const lutCount = compiledMsg.addressTableLookups?.length ?? 0
  const jupLutCount = Object.keys(tx.quote.jupBuild.addressesByLookupTableAddress ?? {}).length
  const instructionCount = compiledMsg.instructions.length
  const routePlan = tx.quote.jupBuild.routePlan ?? []
  const dexLabels = routePlan
    .map((hop) => {
      const swapInfo = (hop as { swapInfo?: { label?: unknown } }).swapInfo
      return typeof swapInfo?.label === 'string' ? swapInfo.label : null
    })
    .filter((label): label is string => label !== null)

  return {
    dexLabels,
    instructionCount,
    jupLutCount,
    lutCount,
    routeHops: routePlan.length,
  }
}

async function simulateUnsignedTx(client: ProxyClient, serializedBase64: string): Promise<SimulationSummary> {
  const res = await client.rpc<{
    value?: { err: unknown; unitsConsumed?: number | null }
  }>('simulateTransaction', [
    serializedBase64,
    {
      commitment: 'confirmed',
      encoding: 'base64',
      replaceRecentBlockhash: true,
      sigVerify: false,
    },
  ])
  return {
    err: res?.value?.err ?? null,
    unitsConsumed: typeof res?.value?.unitsConsumed === 'number' ? res.value.unitsConsumed : null,
  }
}

async function checkUsdcAtaExists(client: ProxyClient, owner: string): Promise<boolean> {
  const [ata] = await findAssociatedTokenPda({
    mint: address(USDC_MAINNET_MINT),
    owner: address(owner),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  const info = await client.rpc<{ value: unknown[] }>('getMultipleAccounts', [[ata], { encoding: 'base64' }])
  return (info?.value?.[0] ?? null) !== null
}

function makePaymentRequest(recipient: string, reference: string): SolanaPayTransferRequest {
  return {
    amount: PAYMENT_AMOUNT_USDC,
    recipient,
    references: [reference],
    splToken: USDC_MAINNET_MINT,
  }
}

async function measureForRecipient(params: {
  client: ProxyClient
  decimals: number
  initialQuote: TokenPaymentQuote
  mint: string
  priceUsd: number
  recipient: string
  recipientKind: 'existing-ata' | 'fresh-no-ata'
  reference: string
  simulate: boolean
}): Promise<RecipientMeasurement> {
  const request = makePaymentRequest(params.recipient, params.reference)
  const quoteParams = {
    client: params.client,
    inputDecimals: params.decimals,
    inputMint: params.mint,
    inputPriceUsd: params.priceUsd,
    maxAccounts: 64 as MaxAccountsStep,
    outputMint: USDC_MAINNET_MINT,
    requiredOutputBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
    retryDelayMs: JUPITER_MIN_SPACING_MS,
    slippageBps: 100,
    taker: PAYER_ADDRESS,
  }

  let initial64ByteLength: number | null = null
  let initial64Oversized = false
  let initialBuiltTx: CompiledAtomicPayTx | undefined

  try {
    const built64 = await buildAtomicPayTx({
      payer: PAYER_ADDRESS,
      quote: params.initialQuote,
      request,
      transferAmountBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
    })
    initial64ByteLength = built64.byteLength
    initial64Oversized = built64.byteLength > MAX_TX_SIZE_BYTES
    initialBuiltTx = built64
  } catch (error) {
    if (error instanceof TransactionTooLargeError) {
      initial64Oversized = true
    } else {
      throw error
    }
  }

  try {
    const fittedTx = await shrinkIfTooLarge({
      initialQuote: initialBuiltTx ? undefined : params.initialQuote,
      payer: PAYER_ADDRESS,
      quoteParams,
      request,
      retryDelayMs: JUPITER_MIN_SPACING_MS,
      transferAmountBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
      tx: initialBuiltTx,
    })

    // Sanity-check the compiled transaction matches the payment request before recording.
    await verifyCompiledAtomicPayTx(fittedTx, {
      outputMint: address(USDC_MAINNET_MINT),
      payer: address(PAYER_ADDRESS),
      recipient: address(params.recipient),
      references: [address(params.reference)],
      transferAmountBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
    })

    const stats = inspectCompiledTx(fittedTx)
    const simulation = params.simulate ? await simulateUnsignedTx(params.client, fittedTx.serializedBase64) : null

    return {
      dexLabels: stats.dexLabels,
      error: null,
      fallbackTxABytes: null,
      fallbackTxBBytes: null,
      finalByteLength: fittedTx.byteLength,
      fitMaxAccounts: fittedTx.maxAccounts,
      initial64ByteLength,
      initial64Oversized,
      instructionCount: stats.instructionCount,
      jupLutCount: stats.jupLutCount,
      lutCount: stats.lutCount,
      needsTwoTxFallback: false,
      recipient: params.recipient,
      recipientKind: params.recipientKind,
      routeFound: true,
      routeHops: stats.routeHops,
      simulation,
    }
  } catch (error) {
    if (error instanceof TransactionTooLargeError) {
      // Measure whether the two-transaction fallback fits.
      let fallbackTxABytes: number | null = null
      let fallbackTxBBytes: number | null = null
      try {
        const swapTx = await shrinkSwapOnlyIfTooLarge({
          initialQuote: error.lastQuote ?? params.initialQuote,
          payer: PAYER_ADDRESS,
          quoteParams,
          request,
          retryDelayMs: JUPITER_MIN_SPACING_MS,
          transferAmountBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
        })
        const transferTx = await buildTransferOnlyTx({
          payer: PAYER_ADDRESS,
          quote: swapTx.quote,
          request,
          transferAmountBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
        })
        fallbackTxABytes = swapTx.byteLength
        fallbackTxBBytes = transferTx.byteLength
      } catch {
        // Fallback also failed to compile.
      }

      const lastQuote = error.lastQuote ?? params.initialQuote
      return {
        dexLabels: (lastQuote.jupBuild.routePlan ?? [])
          .map((hop) => {
            const swapInfo = (hop as { swapInfo?: { label?: unknown } }).swapInfo
            return typeof swapInfo?.label === 'string' ? swapInfo.label : null
          })
          .filter((label): label is string => label !== null),
        error: error.message,
        fallbackTxABytes,
        fallbackTxBBytes,
        finalByteLength: error.byteLength ?? initial64ByteLength,
        fitMaxAccounts: null,
        initial64ByteLength,
        initial64Oversized: true,
        instructionCount: null,
        jupLutCount: Object.keys(lastQuote.jupBuild.addressesByLookupTableAddress ?? {}).length,
        lutCount: null,
        needsTwoTxFallback: true,
        recipient: params.recipient,
        recipientKind: params.recipientKind,
        routeFound: true,
        routeHops: lastQuote.jupBuild.routePlan?.length ?? null,
        simulation: null,
      }
    }

    return {
      dexLabels: [],
      error: error instanceof Error ? error.message : String(error),
      fallbackTxABytes: null,
      fallbackTxBBytes: null,
      finalByteLength: null,
      fitMaxAccounts: null,
      initial64ByteLength,
      initial64Oversized,
      instructionCount: null,
      jupLutCount: null,
      lutCount: null,
      needsTwoTxFallback: false,
      recipient: params.recipient,
      recipientKind: params.recipientKind,
      routeFound: false,
      routeHops: null,
      simulation: null,
    }
  }
}

function emptyFailure(
  recipientKind: 'existing-ata' | 'fresh-no-ata',
  recipient: string,
  error: string,
): RecipientMeasurement {
  return {
    dexLabels: [],
    error,
    fallbackTxABytes: null,
    fallbackTxBBytes: null,
    finalByteLength: null,
    fitMaxAccounts: null,
    initial64ByteLength: null,
    initial64Oversized: false,
    instructionCount: null,
    jupLutCount: null,
    lutCount: null,
    needsTwoTxFallback: false,
    recipient,
    recipientKind,
    routeFound: false,
    routeHops: null,
    simulation: null,
  }
}

function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—'
  }
  if (value >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`
  }
  if (value >= 1_000) {
    return `$${Math.round(value / 1_000)}k`
  }
  return `$${Math.round(value)}`
}

async function main(): Promise<void> {
  const baseUrl = process.env.PROXY_URL?.trim() || DEFAULT_DEPLOYED_PROXY_URL
  const rawClient = createProxyClient({ baseUrl, useMocks: false })
  const client = createRateLimitedProxyClient(rawClient)

  const freshRecipient = generateRandomSolanaAddress()
  const referenceExisting = generateRandomSolanaAddress()
  const referenceFresh = generateRandomSolanaAddress()

  console.log('=== tailpay — Long-Tail Token Transaction Size Measurement ===')
  console.log(`Date (UTC):         ${new Date().toISOString()}`)
  console.log(`Proxy:              ${baseUrl}`)
  console.log(`Payer (read-only):  ${PAYER_ADDRESS}`)
  console.log(`Recipient 1 (ATA):  ${EXISTING_RECIPIENT_ADDRESS}`)
  console.log(`Recipient 2 (new):  ${freshRecipient}`)
  console.log(`Amount:             ${PAYMENT_AMOUNT_USDC} USDC (${PAYMENT_AMOUNT_BASE_UNITS.toString()} base units)`)
  console.log('')

  const health = await client.getHealth()
  if (health.status !== 'ok') {
    throw new Error(`Proxy health check failed: ${JSON.stringify(health)}`)
  }

  const [existingHasAta, freshHasAta] = await Promise.all([
    checkUsdcAtaExists(client, EXISTING_RECIPIENT_ADDRESS),
    checkUsdcAtaExists(client, freshRecipient),
  ])
  console.log(`Recipient 1 USDC ATA exists: ${existingHasAta}`)
  console.log(`Recipient 2 USDC ATA exists: ${freshHasAta}`)
  console.log('')

  const mints = CANDIDATE_TOKENS.map((t) => t.mint)
  const [poolsRes, pricesRes, mintAccountsRes] = await Promise.all([
    client.getPools(mints),
    client.getPrices(mints),
    client.rpc<{
      value: ({
        owner?: string
        data?: { parsed?: { info?: { decimals?: number } } }
      } | null)[]
    }>('getMultipleAccounts', [mints, { encoding: 'jsonParsed' }]),
  ])

  const results: TokenMeasurement[] = []

  for (let i = 0; i < CANDIDATE_TOKENS.length; i++) {
    const candidate = CANDIDATE_TOKENS[i]
    const poolToken = poolsRes.tokens[candidate.mint]
    const priceEntry = pricesRes.prices[candidate.mint]
    const mintAccount = mintAccountsRes.value[i]

    const isClassicSpl = mintAccount?.owner === TOKEN_PROGRAM_ADDRESS
    const decimals = mintAccount?.data?.parsed?.info?.decimals ?? poolToken?.decimals ?? 6
    const rawPrice = priceEntry?.priceUsd ?? poolToken?.priceUsd ?? null
    const priceUsd = rawPrice !== null && Number.isFinite(Number(rawPrice)) ? Number(rawPrice) : null
    const totalLiquidityUsd =
      poolToken?.totalReserveInUsd != null && Number.isFinite(Number(poolToken.totalReserveInUsd))
        ? Number(poolToken.totalReserveInUsd)
        : null
    const topPool = poolToken?.topPools?.[0]
    const topPoolLiquidityUsd =
      topPool?.reserveInUsd != null && Number.isFinite(Number(topPool.reserveInUsd))
        ? Number(topPool.reserveInUsd)
        : null
    const topPoolDex = topPool?.dex ?? null
    const symbol = poolToken?.symbol || candidate.label

    console.log(
      `[${i + 1}/${CANDIDATE_TOKENS.length}] ${candidate.label} (${candidate.tier}) | mint=${candidate.mint} | classicSPL=${isClassicSpl} | dec=${decimals} | liq=${formatUsd(totalLiquidityUsd)} | price=${priceUsd}`,
    )

    if (!isClassicSpl) {
      throw new Error(`Candidate ${candidate.label} (${candidate.mint}) is NOT a classic SPL token!`)
    }
    if (priceUsd === null || priceUsd <= 0) {
      const msg = 'No CoinGecko USD price available'
      results.push({
        decimals,
        existingRecipient: emptyFailure('existing-ata', EXISTING_RECIPIENT_ADDRESS, msg),
        freshRecipient: emptyFailure('fresh-no-ata', freshRecipient, msg),
        isClassicSpl,
        label: candidate.label,
        mint: candidate.mint,
        priceUsd,
        symbol,
        tier: candidate.tier,
        topPoolDex,
        topPoolLiquidityUsd,
        totalLiquidityUsd,
      })
      continue
    }

    let initialQuote: TokenPaymentQuote
    try {
      initialQuote = await quoteForToken({
        client,
        inputDecimals: decimals,
        inputMint: candidate.mint,
        inputPriceUsd: priceUsd,
        maxAccounts: 64,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: PAYMENT_AMOUNT_BASE_UNITS,
        retryDelayMs: JUPITER_MIN_SPACING_MS,
        slippageBps: 100,
        taker: PAYER_ADDRESS,
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      console.log(`  -> Route/quote failed: ${msg}`)
      results.push({
        decimals,
        existingRecipient: emptyFailure('existing-ata', EXISTING_RECIPIENT_ADDRESS, msg),
        freshRecipient: emptyFailure('fresh-no-ata', freshRecipient, msg),
        isClassicSpl,
        label: candidate.label,
        mint: candidate.mint,
        priceUsd,
        symbol,
        tier: candidate.tier,
        topPoolDex,
        topPoolLiquidityUsd,
        totalLiquidityUsd,
      })
      continue
    }

    const existingMeasurement = await measureForRecipient({
      client,
      decimals,
      initialQuote,
      mint: candidate.mint,
      priceUsd,
      recipient: EXISTING_RECIPIENT_ADDRESS,
      recipientKind: 'existing-ata',
      reference: referenceExisting,
      simulate: Boolean(candidate.simulate),
    })

    const freshMeasurement = await measureForRecipient({
      client,
      decimals,
      initialQuote,
      mint: candidate.mint,
      priceUsd,
      recipient: freshRecipient,
      recipientKind: 'fresh-no-ata',
      reference: referenceFresh,
      simulate: Boolean(candidate.simulate),
    })

    console.log(
      `  -> existing ATA: fit=${existingMeasurement.fitMaxAccounts ?? 'FAIL'} | bytes=${existingMeasurement.finalByteLength ?? 'n/a'} (at64=${existingMeasurement.initial64ByteLength ?? 'oversized'}) | fallback=${existingMeasurement.needsTwoTxFallback} | LUTs=${existingMeasurement.lutCount ?? 'n/a'} | ixs=${existingMeasurement.instructionCount ?? 'n/a'} | hops=${existingMeasurement.routeHops ?? 'n/a'} (${existingMeasurement.dexLabels.join(' -> ')})`,
    )
    console.log(
      `  -> fresh no-ATA: fit=${freshMeasurement.fitMaxAccounts ?? 'FAIL'} | bytes=${freshMeasurement.finalByteLength ?? 'n/a'} (at64=${freshMeasurement.initial64ByteLength ?? 'oversized'}) | fallback=${freshMeasurement.needsTwoTxFallback} | LUTs=${freshMeasurement.lutCount ?? 'n/a'} | ixs=${freshMeasurement.instructionCount ?? 'n/a'}`,
    )
    if (candidate.simulate) {
      console.log(
        `  -> BONK sim (existing ATA): err=${JSON.stringify(existingMeasurement.simulation?.err)} unitsConsumed=${existingMeasurement.simulation?.unitsConsumed}`,
      )
      console.log(
        `  -> BONK sim (fresh no-ATA): err=${JSON.stringify(freshMeasurement.simulation?.err)} unitsConsumed=${freshMeasurement.simulation?.unitsConsumed}`,
      )
    }

    results.push({
      decimals,
      existingRecipient: existingMeasurement,
      freshRecipient: freshMeasurement,
      isClassicSpl,
      label: candidate.label,
      mint: candidate.mint,
      priceUsd,
      symbol,
      tier: candidate.tier,
      topPoolDex,
      topPoolLiquidityUsd,
      totalLiquidityUsd,
    })
  }

  console.log('\n=== Markdown Summary Table ===')
  console.log(
    '| Token | Tier | Liquidity (CG) | Route | Size (existing ATA) | Size (fresh ATA) | Fit `maxAccounts` | 2-Tx Fallback | LUTs | Ixs | Hops / DEX |',
  )
  console.log('|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of results) {
    const e = r.existingRecipient
    const f = r.freshRecipient
    const fitStep =
      e.fitMaxAccounts === f.fitMaxAccounts
        ? (e.fitMaxAccounts ?? '—')
        : `${e.fitMaxAccounts ?? '—'} / ${f.fitMaxAccounts ?? '—'}`
    const fallback = e.needsTwoTxFallback || f.needsTwoTxFallback ? 'Yes' : 'No'
    console.log(
      `| ${r.label} | ${r.tier} | ${formatUsd(r.totalLiquidityUsd)} | ${e.routeFound ? 'Yes' : 'No'} | ${e.finalByteLength !== null ? `${e.finalByteLength} B` : '—'} | ${f.finalByteLength !== null ? `${f.finalByteLength} B` : '—'} | ${fitStep} | ${fallback} | ${e.lutCount ?? '—'} | ${e.instructionCount ?? '—'} | ${e.routeHops ?? '—'} (${e.dexLabels.join(' + ') || '—'}) |`,
    )
  }

  console.log('\n=== JSON Output ===')
  console.log(JSON.stringify({ existingHasAta, freshHasAta, freshRecipient, results }, null, 2))
}

main().catch((error) => {
  console.error('Fatal error running longtail-size-test:', error)
  process.exit(1)
})
