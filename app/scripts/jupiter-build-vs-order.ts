/**
 * Research benchmark: Jupiter Swap V2 `/build` (via Tap & Swap Pay proxy) vs `/order` (keyless public endpoint).
 *
 * Read-only measurement script — NEVER signs or sends any transaction and NEVER uses any API keys.
 *
 * Usage:
 *   node app/scripts/jupiter-build-vs-order.ts [--reps=3] [--json=/tmp/results.json]
 */

import { writeFile } from 'node:fs/promises'
import { getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from '@solana/kit'
import type { CgPoolsResponse, CgPricesResponse, JupBuildResponse } from '../src/api/contract'

const DEFAULT_PROXY_URL = 'https://proxy-murex-pi.vercel.app'
const JUPITER_ORDER_URL = 'https://api.jup.ag/swap/v2/order'
const TAKER = '4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDC_DECIMALS = 6
const BUILD_SLIPPAGE_BPS = '100'
const BUILD_MAX_ACCOUNTS = '64'

const USD_TIERS = [0.1, 1, 10] as const
const DEFAULT_REPETITIONS = 3
const INTER_CALL_DELAY_MS = 1200
const INTER_REP_DELAY_MS = 2500
const MAX_HTTP_RETRIES = 3

interface TokenSpec {
  symbol: string
  mint: string
  decimals: number
  category: 'major' | 'long-tail'
}

/**
 * 4 major tokens (BONK, WIF, POPCAT, JUP) + 4 lower-liquidity classic SPL tokens
 * (verified TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA).
 */
const TOKENS: readonly TokenSpec[] = [
  {
    symbol: 'BONK',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    decimals: 5,
    category: 'major',
  },
  {
    symbol: 'WIF',
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    decimals: 6,
    category: 'major',
  },
  {
    symbol: 'POPCAT',
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    decimals: 9,
    category: 'major',
  },
  {
    symbol: 'JUP',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    decimals: 6,
    category: 'major',
  },
  {
    symbol: 'WEN',
    mint: 'WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk',
    decimals: 5,
    category: 'long-tail',
  },
  {
    symbol: 'SAMO',
    mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    decimals: 9,
    category: 'long-tail',
  },
  {
    symbol: 'SILLY',
    mint: '7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs',
    decimals: 9,
    category: 'long-tail',
  },
  {
    symbol: 'FIDA',
    mint: 'EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp',
    decimals: 6,
    category: 'long-tail',
  },
]

interface JupOrderRouteStep {
  percent?: number
  bps?: number
  usdValue?: number
  swapInfo?: {
    ammKey?: string
    label?: string
    inputMint?: string
    outputMint?: string
    inAmount?: string
    outAmount?: string
    feeAmount?: string
    feeMint?: string
  }
}

interface JupOrderResponse {
  inputMint?: string
  outputMint?: string
  inAmount?: string
  outAmount?: string
  otherAmountThreshold?: string
  swapMode?: string
  slippageBps?: number
  priceImpactPct?: string
  routePlan?: JupOrderRouteStep[]
  feeMint?: string
  feeBps?: number
  platformFee?: {
    feeBps?: number
    feeMint?: string
  } | null
  swapType?: string
  router?: string
  mode?: string
  gasless?: boolean
  jitOptimized?: boolean
  guaranteedPrice?: boolean
  signatureFeeLamports?: number
  signatureFeePayer?: string | null
  prioritizationFeeLamports?: number
  prioritizationFeePayer?: string | null
  rentFeeLamports?: number
  rentFeePayer?: string | null
  transaction?: string | null
  requestId?: string
  errorCode?: number
  errorMessage?: string
  error?: string
  message?: string
  computeBudgetInstructions?: unknown
  setupInstructions?: unknown
  swapInstruction?: unknown
  cleanupInstruction?: unknown
  addressesByLookupTableAddress?: unknown
}

interface OrderTxInspection {
  txByteLength: number
  messageVersion: number | 'legacy'
  numSignerAccounts: number
  staticAccountCount: number
  addressTableLookupCount: number
  instructionCount: number
  instructionPrograms: string[]
  hasIndividualInstructionFields: boolean
  hasResolvedAltMap: boolean
}

interface MeasurementRow {
  symbol: string
  mint: string
  category: 'major' | 'long-tail'
  liquidityUsd: number | null
  priceUsd: number
  usdTier: number
  repetition: number
  timestampIso: string
  inputAmountBaseUnits: string
  inputAmountUi: number
  buildOk: boolean
  buildStatus: number
  buildOutAmount: string | null
  buildOtherAmountThreshold: string | null
  buildSlippageBps: number | null
  buildPriceImpactPct: string | null
  buildRouteLabels: string[]
  buildError: string | null
  orderOk: boolean
  orderStatus: number
  orderOutAmount: string | null
  orderOtherAmountThreshold: string | null
  orderSlippageBps: number | null
  orderPriceImpactPct: string | null
  orderRouter: string | null
  orderSwapType: string | null
  orderMode: string | null
  orderRouteLabels: string[]
  orderFeeBps: number | null
  orderFeeMint: string | null
  orderPlatformFee: { feeBps?: number; feeMint?: string } | null
  orderSignatureFeeLamports: number | null
  orderPrioritizationFeeLamports: number | null
  orderRentFeeLamports: number | null
  orderGasless: boolean | null
  orderJitOptimized: boolean | null
  orderHasTransaction: boolean
  orderErrorCode: number | null
  orderErrorMessage: string | null
  orderTxInspection: OrderTxInspection | null
  orderError: string | null
  /** ((buildOut - orderOut) / orderOut) * 10_000. Positive means /build outputs more USDC than /order. */
  diffBps: number | null
  /** (buildOut - orderOut) / 1e6 USDC. */
  diffUsdc: number | null
  /** Same comparison after adding back /order's feeBps platform fee on USDC output. */
  diffBpsExOrderFee: number | null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseCliArgs(argv: string[]): { reps: number; jsonPath: string | null; proxyUrl: string } {
  let reps = DEFAULT_REPETITIONS
  let jsonPath: string | null = null
  let proxyUrl = (process.env.PROXY_URL?.trim() || DEFAULT_PROXY_URL).replace(/\/+$/, '')

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--reps=')) {
      const parsed = Number.parseInt(arg.slice('--reps='.length), 10)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
        throw new Error(`Invalid --reps value: ${arg}`)
      }
      reps = parsed
    } else if (arg.startsWith('--json=')) {
      jsonPath = arg.slice('--json='.length)
    } else if (arg === '--json' && argv[i + 1]) {
      jsonPath = argv[++i]
    } else if (arg.startsWith('--proxy=')) {
      proxyUrl = arg.slice('--proxy='.length).replace(/\/+$/, '')
    }
  }

  return { reps, jsonPath, proxyUrl }
}

async function fetchJsonWithRetry<T>(
  url: string,
  label: string,
): Promise<{ ok: boolean; status: number; data: T | null; error: string | null }> {
  for (let attempt = 0; attempt <= MAX_HTTP_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      })
      const text = await response.text()
      let parsed: unknown = null
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        parsed = null
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt < MAX_HTTP_RETRIES) {
          const backoffMs = 2500 * (attempt + 1)
          console.warn(
            `  [retry ${attempt + 1}/${MAX_HTTP_RETRIES}] ${label} HTTP ${response.status}; waiting ${backoffMs}ms`,
          )
          await sleep(backoffMs)
          continue
        }
      }

      if (!response.ok) {
        const message =
          parsed && typeof parsed === 'object'
            ? JSON.stringify(parsed).slice(0, 200)
            : text.slice(0, 200) || `HTTP ${response.status}`
        return { ok: false, status: response.status, data: parsed as T | null, error: message }
      }

      return { ok: true, status: response.status, data: parsed as T, error: null }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (attempt < MAX_HTTP_RETRIES) {
        const backoffMs = 2500 * (attempt + 1)
        console.warn(`  [retry ${attempt + 1}/${MAX_HTTP_RETRIES}] ${label} error: ${message}; waiting ${backoffMs}ms`)
        await sleep(backoffMs)
        continue
      }
      return { ok: false, status: 0, data: null, error: message }
    }
  }
  return { ok: false, status: 0, data: null, error: 'Exhausted retries' }
}

function inspectOrderTransaction(order: JupOrderResponse): OrderTxInspection | null {
  if (!order.transaction) return null

  const txBytes = getBase64Encoder().encode(order.transaction)
  const tx = getTransactionDecoder().decode(txBytes)
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes)

  const instructions = 'instructions' in msg ? msg.instructions : []
  const instructionPrograms = instructions.map(
    (ix) => msg.staticAccounts[ix.programAddressIndex] ?? `(ALT#${ix.programAddressIndex})`,
  )

  return {
    txByteLength: txBytes.byteLength,
    messageVersion: msg.version,
    numSignerAccounts: msg.header.numSignerAccounts,
    staticAccountCount: msg.staticAccounts.length,
    addressTableLookupCount:
      'addressTableLookups' in msg && msg.addressTableLookups ? msg.addressTableLookups.length : 0,
    instructionCount: instructions.length,
    instructionPrograms,
    hasIndividualInstructionFields:
      'computeBudgetInstructions' in order ||
      'setupInstructions' in order ||
      'swapInstruction' in order ||
      'cleanupInstruction' in order,
    hasResolvedAltMap: 'addressesByLookupTableAddress' in order,
  }
}

function computeInputBaseUnits(
  usdTier: number,
  priceUsd: number,
  decimals: number,
): { baseUnits: bigint; uiAmount: number } {
  const uiAmount = usdTier / priceUsd
  const scaled = Math.max(1, Math.round(uiAmount * 10 ** decimals))
  const baseUnits = BigInt(scaled)
  return { baseUnits, uiAmount: Number(baseUnits) / 10 ** decimals }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((acc, v) => acc + v, 0) / values.length
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = (p / 100) * (sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
}

function fmtSigned(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return 'n/a'
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`
}

function fmtUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'n/a'
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`
  return `$${value.toFixed(0)}`
}

async function main(): Promise<void> {
  const { reps, jsonPath, proxyUrl } = parseCliArgs(process.argv.slice(2))
  const startedAtIso = new Date().toISOString()

  console.log('=== Jupiter Swap V2: /build (proxy) vs /order (public keyless) ===')
  console.log(`Started: ${startedAtIso}`)
  console.log(`Proxy:   ${proxyUrl}/jup/build (slippageBps=${BUILD_SLIPPAGE_BPS}, maxAccounts=${BUILD_MAX_ACCOUNTS})`)
  console.log(`Order:   ${JUPITER_ORDER_URL} (keyless, ExactIn)`)
  console.log(`Taker:   ${TAKER}`)
  console.log(`Output:  USDC (${USDC_MINT})`)
  console.log(`Tiers:   $${USD_TIERS.join(', $')} | Reps per pair: ${reps}`)
  console.log('')

  const mints = TOKENS.map((t) => t.mint)
  const addressesParam = encodeURIComponent(mints.join(','))

  const pricesRes = await fetchJsonWithRetry<CgPricesResponse>(
    `${proxyUrl}/cg/prices?addresses=${addressesParam}`,
    'cg/prices',
  )
  if (!pricesRes.ok || !pricesRes.data) {
    throw new Error(`Failed to fetch CoinGecko prices from proxy: ${pricesRes.error}`)
  }

  await sleep(INTER_CALL_DELAY_MS)

  const poolsRes = await fetchJsonWithRetry<CgPoolsResponse>(
    `${proxyUrl}/cg/pools?addresses=${addressesParam}`,
    'cg/pools',
  )
  if (!poolsRes.ok || !poolsRes.data) {
    throw new Error(`Failed to fetch CoinGecko pools from proxy: ${poolsRes.error}`)
  }

  console.log('Token metadata (CoinGecko via proxy):')
  for (const token of TOKENS) {
    const priceStr = pricesRes.data.prices[token.mint]?.priceUsd
    const pool = poolsRes.data.tokens[token.mint]
    const liq = pool?.totalReserveInUsd ? Number(pool.totalReserveInUsd) : null
    console.log(
      `  ${token.symbol.padEnd(7)} (${token.category.padEnd(9)}) price=$${priceStr ?? 'null'} liq=${fmtUsd(liq)} decimals=${token.decimals}`,
    )
  }
  console.log('')

  const rows: MeasurementRow[] = []

  for (const token of TOKENS) {
    const priceRaw = pricesRes.data.prices[token.mint]?.priceUsd
    const priceUsd = priceRaw ? Number(priceRaw) : Number.NaN
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
      console.warn(`Skipping ${token.symbol}: missing CoinGecko price`)
      continue
    }

    const pool = poolsRes.data.tokens[token.mint]
    const liquidityUsd = pool?.totalReserveInUsd ? Number(pool.totalReserveInUsd) : null

    for (const usdTier of USD_TIERS) {
      const { baseUnits, uiAmount } = computeInputBaseUnits(usdTier, priceUsd, token.decimals)
      const amountStr = baseUnits.toString()

      for (let rep = 1; rep <= reps; rep++) {
        await sleep(rep === 1 ? INTER_CALL_DELAY_MS : INTER_REP_DELAY_MS)

        const timestampIso = new Date().toISOString()

        const buildParams = new URLSearchParams({
          taker: TAKER,
          inputMint: token.mint,
          outputMint: USDC_MINT,
          amount: amountStr,
          slippageBps: BUILD_SLIPPAGE_BPS,
          maxAccounts: BUILD_MAX_ACCOUNTS,
        })
        const buildRes = await fetchJsonWithRetry<JupBuildResponse>(
          `${proxyUrl}/jup/build?${buildParams.toString()}`,
          `build ${token.symbol} $${usdTier} #${rep}`,
        )

        await sleep(INTER_CALL_DELAY_MS)

        const orderParams = new URLSearchParams({
          taker: TAKER,
          inputMint: token.mint,
          outputMint: USDC_MINT,
          amount: amountStr,
          swapMode: 'ExactIn',
        })
        const orderRes = await fetchJsonWithRetry<JupOrderResponse>(
          `${JUPITER_ORDER_URL}?${orderParams.toString()}`,
          `order ${token.symbol} $${usdTier} #${rep}`,
        )

        const buildData = buildRes.ok ? buildRes.data : null
        const orderData = orderRes.ok ? orderRes.data : null

        const buildOut = buildData?.outAmount ?? null
        const orderOut = orderData?.outAmount ?? null

        let diffBps: number | null = null
        let diffUsdc: number | null = null
        let diffBpsExOrderFee: number | null = null

        if (buildOut && orderOut) {
          const b = Number(buildOut)
          const o = Number(orderOut)
          if (Number.isFinite(b) && Number.isFinite(o) && o > 0) {
            diffBps = ((b - o) / o) * 10_000
            diffUsdc = (b - o) / 10 ** USDC_DECIMALS
            const feeBps = orderData?.feeBps ?? orderData?.platformFee?.feeBps ?? 0
            const feeMint = orderData?.feeMint ?? orderData?.platformFee?.feeMint ?? null
            if (feeBps > 0 && feeMint === USDC_MINT) {
              const orderGross = o / (1 - feeBps / 10_000)
              diffBpsExOrderFee = ((b - orderGross) / orderGross) * 10_000
            } else {
              diffBpsExOrderFee = diffBps
            }
          }
        }

        const buildRouteLabels = (buildData?.routePlan ?? [])
          .map((step) => step.swapInfo?.label)
          .filter((l): l is string => Boolean(l))
        const orderRouteLabels = (orderData?.routePlan ?? [])
          .map((step) => step.swapInfo?.label)
          .filter((l): l is string => Boolean(l))

        const row: MeasurementRow = {
          symbol: token.symbol,
          mint: token.mint,
          category: token.category,
          liquidityUsd,
          priceUsd,
          usdTier,
          repetition: rep,
          timestampIso,
          inputAmountBaseUnits: amountStr,
          inputAmountUi: uiAmount,
          buildOk: buildRes.ok && Boolean(buildOut),
          buildStatus: buildRes.status,
          buildOutAmount: buildOut,
          buildOtherAmountThreshold: buildData?.otherAmountThreshold ?? null,
          buildSlippageBps: buildData?.slippageBps ?? null,
          buildPriceImpactPct: buildData?.priceImpactPct ?? null,
          buildRouteLabels,
          buildError: buildRes.error,
          orderOk: orderRes.ok && Boolean(orderOut),
          orderStatus: orderRes.status,
          orderOutAmount: orderOut,
          orderOtherAmountThreshold: orderData?.otherAmountThreshold ?? null,
          orderSlippageBps: orderData?.slippageBps ?? null,
          orderPriceImpactPct: orderData?.priceImpactPct ?? null,
          orderRouter: orderData?.router ?? null,
          orderSwapType: orderData?.swapType ?? null,
          orderMode: orderData?.mode ?? null,
          orderRouteLabels,
          orderFeeBps: orderData?.feeBps ?? null,
          orderFeeMint: orderData?.feeMint ?? null,
          orderPlatformFee: orderData?.platformFee ?? null,
          orderSignatureFeeLamports: orderData?.signatureFeeLamports ?? null,
          orderPrioritizationFeeLamports: orderData?.prioritizationFeeLamports ?? null,
          orderRentFeeLamports: orderData?.rentFeeLamports ?? null,
          orderGasless: orderData?.gasless ?? null,
          orderJitOptimized: orderData?.jitOptimized ?? null,
          orderHasTransaction: Boolean(orderData?.transaction),
          orderErrorCode: orderData?.errorCode ?? null,
          orderErrorMessage: orderData?.errorMessage ?? null,
          orderTxInspection: orderData ? inspectOrderTransaction(orderData) : null,
          orderError: orderRes.error,
          diffBps,
          diffUsdc,
          diffBpsExOrderFee,
        }

        rows.push(row)

        console.log(
          `${token.symbol.padEnd(7)} $${String(usdTier).padEnd(4)} #${rep} | ` +
            `build=${(buildOut ?? 'ERR').padStart(9)} order=${(orderOut ?? 'ERR').padStart(9)} | ` +
            `diff=${fmtSigned(diffBps).padStart(8)} bps (exFee=${fmtSigned(diffBpsExOrderFee).padStart(8)}) | ` +
            `router=${(row.orderRouter ?? '-').padEnd(8)} feeBps=${row.orderFeeBps ?? '-'} | ` +
            `buildRoute=[${buildRouteLabels.join('→')}] orderRoute=[${orderRouteLabels.join('→')}]`,
        )
      }
    }
  }

  console.log('\n=== Aggregated Summary by Token & USD Tier ===')
  console.log('Formula: diffBps = ((buildOut - orderOut) / orderOut) * 10000  (+ = /build gives MORE USDC)')
  console.log('')

  const pairHeader = [
    'Token'.padEnd(7),
    'Cat'.padEnd(9),
    'Liq'.padStart(8),
    'Tier'.padStart(5),
    'n'.padStart(2),
    'Med(bps)'.padStart(9),
    'Min..Max(bps)'.padStart(17),
    'ExFee(bps)'.padStart(10),
    'OrderRouter(s)'.padEnd(15),
    'OrderFee'.padStart(8),
  ].join(' | ')
  console.log(pairHeader)
  console.log('-'.repeat(pairHeader.length))

  for (const token of TOKENS) {
    for (const usdTier of USD_TIERS) {
      const group = rows.filter((r) => r.symbol === token.symbol && r.usdTier === usdTier)
      const diffs = group.map((r) => r.diffBps).filter((v): v is number => v !== null)
      const exFees = group.map((r) => r.diffBpsExOrderFee).filter((v): v is number => v !== null)
      const routers = [...new Set(group.map((r) => r.orderRouter).filter((v): v is string => Boolean(v)))]
      const fees = [...new Set(group.map((r) => r.orderFeeBps).filter((v): v is number => v !== null))]
      const liq = group[0]?.liquidityUsd ?? null
      const minV = diffs.length > 0 ? Math.min(...diffs) : null
      const maxV = diffs.length > 0 ? Math.max(...diffs) : null
      const rangeStr = minV !== null && maxV !== null ? `${fmtSigned(minV, 1)}..${fmtSigned(maxV, 1)}` : 'n/a'

      console.log(
        [
          token.symbol.padEnd(7),
          token.category.padEnd(9),
          fmtUsd(liq).padStart(8),
          `$${usdTier}`.padStart(5),
          String(diffs.length).padStart(2),
          fmtSigned(median(diffs)).padStart(9),
          rangeStr.padStart(17),
          fmtSigned(median(exFees)).padStart(10),
          (routers.join(',') || '-').padEnd(15),
          (fees.length > 0 ? `${fees.join(',')}bps` : '-').padStart(8),
        ].join(' | '),
      )
    }
  }

  const allDiffs = rows.map((r) => r.diffBps).filter((v): v is number => v !== null)
  const allExFees = rows.map((r) => r.diffBpsExOrderFee).filter((v): v is number => v !== null)
  const majorDiffs = rows
    .filter((r) => r.category === 'major')
    .map((r) => r.diffBps)
    .filter((v): v is number => v !== null)
  const longTailDiffs = rows
    .filter((r) => r.category === 'long-tail')
    .map((r) => r.diffBps)
    .filter((v): v is number => v !== null)

  console.log('\n=== Overall Statistics ===')
  console.log(`Total pairs attempted: ${rows.length} | Both succeeded: ${allDiffs.length}`)
  console.log(
    `All pairs:       median=${fmtSigned(median(allDiffs))} bps | mean=${fmtSigned(mean(allDiffs))} bps | p25=${fmtSigned(percentile(allDiffs, 25))} | p75=${fmtSigned(percentile(allDiffs, 75))}`,
  )
  console.log(
    `All (ex 10bps):  median=${fmtSigned(median(allExFees))} bps | mean=${fmtSigned(mean(allExFees))} bps | p25=${fmtSigned(percentile(allExFees, 25))} | p75=${fmtSigned(percentile(allExFees, 75))}`,
  )
  console.log(`Major tokens:    median=${fmtSigned(median(majorDiffs))} bps (n=${majorDiffs.length})`)
  console.log(`Long-tail:       median=${fmtSigned(median(longTailDiffs))} bps (n=${longTailDiffs.length})`)

  for (const tier of USD_TIERS) {
    const tierDiffs = rows
      .filter((r) => r.usdTier === tier)
      .map((r) => r.diffBps)
      .filter((v): v is number => v !== null)
    console.log(
      `Tier $${String(tier).padEnd(4)}:     median=${fmtSigned(median(tierDiffs))} bps (n=${tierDiffs.length})`,
    )
  }

  const routerCounts = new Map<string, number>()
  for (const row of rows) {
    if (row.orderRouter) {
      routerCounts.set(row.orderRouter, (routerCounts.get(row.orderRouter) ?? 0) + 1)
    }
  }
  console.log('Order routers:  ', [...routerCounts.entries()].map(([k, v]) => `${k}=${v}`).join(', ') || 'none')

  const txInspections = rows.map((r) => r.orderTxInspection).filter((x): x is OrderTxInspection => x !== null)
  if (txInspections.length > 0) {
    console.log('\n=== /order Transaction Structure Inspection ===')
    const sample = txInspections[0]
    console.log(`Inspected ${txInspections.length} non-null /order transaction(s) (held token BONK):`)
    console.log(
      `  Message version: ${sample.messageVersion} | Byte lengths: ${txInspections.map((t) => t.txByteLength).join(', ')}`,
    )
    console.log(`  Instructions (${sample.instructionCount}): ${sample.instructionPrograms.join(', ')}`)
    console.log(`  ALT lookups: ${sample.addressTableLookupCount} | Static accounts: ${sample.staticAccountCount}`)
    console.log(
      `  Returns individual instructions: ${sample.hasIndividualInstructionFields} | Returns resolved ALT map: ${sample.hasResolvedAltMap}`,
    )
  }

  if (jsonPath) {
    const payload = {
      startedAtIso,
      finishedAtIso: new Date().toISOString(),
      config: {
        proxyUrl,
        jupiterOrderUrl: JUPITER_ORDER_URL,
        taker: TAKER,
        outputMint: USDC_MINT,
        buildSlippageBps: BUILD_SLIPPAGE_BPS,
        buildMaxAccounts: BUILD_MAX_ACCOUNTS,
        usdTiers: USD_TIERS,
        repetitions: reps,
      },
      summary: {
        totalAttempted: rows.length,
        totalCompared: allDiffs.length,
        medianDiffBps: median(allDiffs),
        meanDiffBps: mean(allDiffs),
        p25DiffBps: percentile(allDiffs, 25),
        p75DiffBps: percentile(allDiffs, 75),
        medianDiffBpsExOrderFee: median(allExFees),
        majorMedianDiffBps: median(majorDiffs),
        longTailMedianDiffBps: median(longTailDiffs),
        routerCounts: Object.fromEntries(routerCounts),
      },
      rows,
    }
    await writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    console.log(`\nSaved raw JSON to ${jsonPath}`)
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err)
  process.exitCode = 1
})
