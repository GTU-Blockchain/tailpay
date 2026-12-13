import { ProxyApiError, ProxyClient } from '@/src/api/proxyClient'
import { preselectCandidates, swapCostRate } from '@/src/engine/rankTokens'
import { JupiterCostResult, TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'
import { quoteForToken } from '@/src/payment/paymentFlow'
import { DEFAULT_JUPITER_RETRY_DELAY_MS, DelayFn } from '@/src/payment/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

/** Max tokens quoted per token-list load: Jupiter free tier allows 1 request/second. */
export const MAX_QUOTE_CANDIDATES = 5

/**
 * Max relative divergence (25%) between CoinGecko's reference price and Jupiter's implied price
 * before ranking switches to Jupiter's rate so a stale price cannot yield a negative/winning cost.
 */
export const MAX_PRICE_DIVERGENCE_RATIO = 0.25

/**
 * A candidate's balance must cover the payment plus this margin. The payment flow sells ~2% extra
 * (returned as change), so a token holding barely the payment amount could not complete it.
 */
export const QUOTE_BALANCE_MARGIN = 1.03

/** Fewer +1% re-quotes than the payment flow: ranking needs a comparable cost, not a signable quote. */
const RANKING_QUOTE_MAX_RETRIES = 1

const USDC_DECIMALS = 6

export interface FetchJupiterCostsParams {
  client: ProxyClient
  /** Connected wallet address (Jupiter `/build` requires the taker). */
  taker: string
  holdings: WalletTokenHolding[]
  marketByMint: Record<string, TokenMarketSnapshot>
  targetAmountUsd: number
  /** Exact USDC payment amount in base units (from the resolved Solana Pay request). */
  requiredOutputBaseUnits: bigint
  maxCandidates?: number
  /** Called before each quote with the 1-based index and total candidate count. */
  onProgress?: (done: number, total: number) => void
  delayFn?: DelayFn
  retryDelayMs?: number
}

function defaultDelay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

/**
 * Picks which tokens to quote: `preselectCandidates` (drops locked, dust and illiquid tokens, orders
 * by USD value), then keeps only tokens with a CoinGecko price whose balance covers the payment.
 */
export function selectQuoteCandidates(
  holdings: WalletTokenHolding[],
  marketByMint: Record<string, TokenMarketSnapshot>,
  targetAmountUsd: number,
  max = MAX_QUOTE_CANDIDATES,
): WalletTokenHolding[] {
  return preselectCandidates(holdings, holdings.length, marketByMint)
    .filter((holding) => {
      const priceUsd = marketByMint[holding.mint]?.priceUsd
      return (
        typeof priceUsd === 'number' &&
        priceUsd > 0 &&
        holding.uiBalance * priceUsd >= targetAmountUsd * QUOTE_BALANCE_MARGIN
      )
    })
    .slice(0, max)
}

function describeQuoteFailure(error: unknown): string {
  if (error instanceof ProxyApiError && error.code === 'UPSTREAM_BAD_REQUEST') {
    return 'No Jupiter route for this token'
  }
  if (error instanceof ProxyApiError && (error.code === 'RATE_LIMITED' || error.code === 'UPSTREAM_RATE_LIMITED')) {
    return 'Jupiter rate limit hit; try again in a moment'
  }
  if (error instanceof Error && /price impact/i.test(error.message)) {
    return 'Price impact is too high for this payment'
  }
  return 'Jupiter quote failed'
}

/**
 * Gets a real Jupiter `/build` quote for each candidate (sequentially, spaced for the 1 req/s
 * limit) using the payment flow's own `quoteForToken`, and turns it into a net USD cost:
 * `inAmount × CoinGecko price − expected change` (docs/TECHNICAL.md "Değerlendirme motoru").
 *
 * Per-token failures are returned as `{ ok: false }`, never thrown, so one bad token cannot hide
 * the others. These quotes are for comparison only; the confirm screen re-quotes before signing.
 */
export async function fetchJupiterCosts(params: FetchJupiterCostsParams): Promise<Record<string, JupiterCostResult>> {
  const delayFn = params.delayFn ?? defaultDelay
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_JUPITER_RETRY_DELAY_MS
  const candidates = selectQuoteCandidates(
    params.holdings,
    params.marketByMint,
    params.targetAmountUsd,
    params.maxCandidates ?? MAX_QUOTE_CANDIDATES,
  )

  const results: Record<string, JupiterCostResult> = {}

  for (const [index, holding] of candidates.entries()) {
    params.onProgress?.(index + 1, candidates.length)
    if (index > 0) {
      await delayFn(retryDelayMs)
    }

    const priceUsd = params.marketByMint[holding.mint].priceUsd as number
    try {
      const quote = await quoteForToken({
        client: params.client,
        delayFn,
        inputDecimals: holding.decimals,
        inputMint: holding.mint,
        inputPriceUsd: priceUsd,
        maxRetries: RANKING_QUOTE_MAX_RETRIES,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: params.requiredOutputBaseUnits,
        retryDelayMs,
        taker: params.taker,
      })

      const inputAmountUi = Number(quote.inputAmountBaseUnits) / 10 ** holding.decimals
      const expectedOutputUsd = Number(quote.expectedOutputBaseUnits) / 10 ** USDC_DECIMALS
      const changeUsd = Number(quote.estimatedChangeBaseUnits) / 10 ** USDC_DECIMALS
      const jupiterImpliedPriceUsd = inputAmountUi > 0 ? expectedOutputUsd / inputAmountUi : priceUsd
      const priceDiverged =
        Number.isFinite(jupiterImpliedPriceUsd) &&
        jupiterImpliedPriceUsd > 0 &&
        Math.abs(priceUsd - jupiterImpliedPriceUsd) / jupiterImpliedPriceUsd > MAX_PRICE_DIVERGENCE_RATIO

      const rawImpact = Number(quote.jupBuild?.priceImpactPct ?? 0)
      const impactRatio = Number.isFinite(rawImpact) && rawImpact > 0 ? rawImpact : 0

      let inputValueUsd: number
      let netCostUsd: number
      if (priceDiverged) {
        // CoinGecko reference price is stale relative to Jupiter: compute cost from Jupiter's implied rate
        // plus liquidity/impact overhead so a stale price can never go negative or artificially win ranking.
        inputValueUsd = inputAmountUi * jupiterImpliedPriceUsd
        const spreadFloor = Math.max(impactRatio, swapCostRate(params.marketByMint[holding.mint]?.liquidityUsd ?? 0))
        netCostUsd = Math.max(params.targetAmountUsd, inputValueUsd - changeUsd) * (1 + spreadFloor)
      } else {
        inputValueUsd = inputAmountUi * priceUsd
        netCostUsd = Math.max(0, inputValueUsd - changeUsd)
      }

      results[holding.mint] = {
        changeUsd,
        inputAmountBaseUnits: quote.inputAmountBaseUnits,
        inputAmountUi,
        inputValueUsd,
        jupiterImpliedPriceUsd,
        netCostUsd,
        ok: true,
        priceDiverged,
      }
    } catch (error) {
      results[holding.mint] = { ok: false, reason: describeQuoteFailure(error) }
    }
  }

  return results
}
