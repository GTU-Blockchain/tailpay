import { ProxyClient } from '@/src/api/proxyClient'
import { CgPoolsResponse, CgPricesResponse, TokenPoolsData, TokenPriceData } from '@/src/api/contract'
import { NATIVE_SOL_MINT, USDC_MINT } from '@/src/engine/constants'
import { TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'

/** Classic SPL Token Program. Token-2022 mints are out of scope (CLAUDE.md), so they are never fetched. */
export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'

/**
 * Max mint addresses per CoinGecko call. 30 is the Demo-plan limit and the lowest limit the proxy
 * may enforce (`COINGECKO_KEY_TYPE=demo`), so chunking by 30 works on every plan.
 */
export const COINGECKO_MAX_ADDRESSES_PER_CALL = 30

const SOL_DECIMALS = 9
const LAMPORTS_PER_SOL = 10 ** SOL_DECIMALS
const MS_PER_DAY = 86_400_000

export interface LiveWalletData {
  holdings: WalletTokenHolding[]
  marketByMint: Record<string, TokenMarketSnapshot>
  /** USDC balance in UI units. USDC is kept out of `holdings` (it is the payment currency). */
  usdcBalance?: number
  /** Exact USDC balance in base units (6 decimals) directly from RPC `tokenAmount.amount`. */
  usdcBalanceBaseUnits?: bigint
}

interface ParsedTokenAccount {
  mint: string
  amount: bigint
  decimals: number
}

/** Reads the owner's native SOL balance (lamports) through the proxy RPC. */
async function readSolBalanceLamports(client: ProxyClient, owner: string): Promise<number> {
  const result = await client.rpc<{ value?: unknown }>('getBalance', [owner, { commitment: 'confirmed' }])
  const lamports = result?.value
  if (typeof lamports !== 'number' || !Number.isFinite(lamports) || lamports < 0) {
    throw new Error('Failed to read SOL balance: invalid getBalance response')
  }
  return lamports
}

/** Reads all classic SPL token accounts of the owner (jsonParsed) through the proxy RPC. */
async function readSplTokenAccounts(client: ProxyClient, owner: string): Promise<ParsedTokenAccount[]> {
  const result = await client.rpc<{ value?: unknown }>('getTokenAccountsByOwner', [
    owner,
    { programId: SPL_TOKEN_PROGRAM_ID },
    { commitment: 'confirmed', encoding: 'jsonParsed' },
  ])
  if (!result || !Array.isArray(result.value)) {
    throw new Error('Failed to read token balances: invalid getTokenAccountsByOwner response')
  }

  const accounts: ParsedTokenAccount[] = []
  for (const item of result.value) {
    const info = (
      item as {
        account?: {
          data?: { parsed?: { info?: { mint?: unknown; tokenAmount?: { amount?: unknown; decimals?: unknown } } } }
        }
      }
    )?.account?.data?.parsed?.info
    const mint = info?.mint
    const amount = info?.tokenAmount?.amount
    const decimals = info?.tokenAmount?.decimals
    if (
      typeof mint !== 'string' ||
      typeof amount !== 'string' ||
      !/^\d+$/.test(amount) ||
      typeof decimals !== 'number' ||
      !Number.isInteger(decimals) ||
      decimals < 0 ||
      decimals > 18
    ) {
      // Skip malformed entries instead of guessing values.
      continue
    }
    accounts.push({ amount: BigInt(amount), decimals, mint })
  }
  return accounts
}

/** Sums balances per mint (a wallet can hold several accounts of one mint) and drops empty ones. */
function aggregateByMint(accounts: ParsedTokenAccount[]): ParsedTokenAccount[] {
  const byMint = new Map<string, ParsedTokenAccount>()
  for (const account of accounts) {
    const existing = byMint.get(account.mint)
    if (existing) {
      existing.amount += account.amount
    } else {
      byMint.set(account.mint, { ...account })
    }
  }
  return [...byMint.values()].filter((account) => account.amount > 0n)
}

function baseUnitsToUi(amount: bigint, decimals: number): number {
  return Number(amount) / 10 ** decimals
}

function parseNullableNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

/**
 * Fetches CoinGecko pool metadata (`/cg/pools`, cached minutes) and fresh prices (`/cg/prices`,
 * cached seconds) for the given mints, chunked to stay within the per-call address limit.
 */
async function fetchCoinGeckoData(
  client: ProxyClient,
  mints: string[],
): Promise<{ pools: Record<string, TokenPoolsData>; prices: Record<string, TokenPriceData> }> {
  const pools: Record<string, TokenPoolsData> = {}
  const prices: Record<string, TokenPriceData> = {}

  for (const batch of chunk(mints, COINGECKO_MAX_ADDRESSES_PER_CALL)) {
    const [poolsResponse, pricesResponse]: [CgPoolsResponse, CgPricesResponse] = await Promise.all([
      client.getPools(batch),
      client.getPrices(batch),
    ])
    Object.assign(pools, poolsResponse.tokens)
    Object.assign(prices, pricesResponse.prices)
  }

  return { pools, prices }
}

/**
 * Builds a market snapshot from CoinGecko data. The fresh `/cg/prices` value is the only price
 * source: pool data may be minutes old, which is too stale to size a payment.
 */
function toMarketSnapshot(
  pool: TokenPoolsData | undefined,
  price: TokenPriceData | undefined,
  nowMs: number,
): TokenMarketSnapshot {
  const topPool = pool?.topPools[0]
  const poolCreatedMs = topPool?.poolCreatedAt ? Date.parse(topPool.poolCreatedAt) : Number.NaN

  return {
    coingeckoListed: Boolean(pool?.coingeckoCoinId),
    liquidityUsd: parseNullableNumber(price?.totalReserveInUsd) ?? parseNullableNumber(pool?.totalReserveInUsd),
    poolAgeDays: Number.isFinite(poolCreatedMs) ? Math.max(0, Math.floor((nowMs - poolCreatedMs) / MS_PER_DAY)) : null,
    priceChange24hPct:
      parseNullableNumber(price?.h24PriceChangePercentage) ?? parseNullableNumber(topPool?.priceChangePercentage.h24),
    priceUsd: parseNullableNumber(price?.priceUsd),
    volume24hUsd: parseNullableNumber(price?.h24VolumeUsd) ?? parseNullableNumber(pool?.volume24hUsd),
  }
}

function shortenMint(mint: string): string {
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`
}

/**
 * Loads the connected wallet's real holdings and CoinGecko market data through the proxy:
 * 1. `getBalance` (SOL) + `getTokenAccountsByOwner` (classic SPL tokens, with decimals).
 * 2. `/cg/pools` (symbol, name, liquidity, pool age, listing) + `/cg/prices` (fresh price).
 *
 * USDC is excluded: it is the payment currency itself, not a token to swap from.
 * Tokens without CoinGecko data are still returned; the engine marks them as unpriced.
 */
export async function fetchLiveWalletData(
  client: ProxyClient,
  owner: string,
  nowMs: number = Date.now(),
): Promise<LiveWalletData> {
  const [lamports, tokenAccounts] = await Promise.all([
    readSolBalanceLamports(client, owner),
    readSplTokenAccounts(client, owner),
  ])

  const aggregated = aggregateByMint(tokenAccounts)
  const usdc = aggregated.find((token) => token.mint === USDC_MINT)
  const splTokens = aggregated.filter((token) => token.mint !== USDC_MINT)
  const mints = splTokens.map((token) => token.mint)
  const { pools, prices } = mints.length > 0 ? await fetchCoinGeckoData(client, mints) : { pools: {}, prices: {} }

  const holdings: WalletTokenHolding[] = []
  const marketByMint: Record<string, TokenMarketSnapshot> = {}

  if (lamports > 0) {
    // Native SOL is always locked (reserved for fees), so it needs no CoinGecko call.
    holdings.push({
      decimals: SOL_DECIMALS,
      isNativeSol: true,
      mint: NATIVE_SOL_MINT,
      name: 'Solana',
      symbol: 'SOL',
      uiBalance: lamports / LAMPORTS_PER_SOL,
    })
  }

  for (const token of splTokens) {
    const pool = pools[token.mint]
    holdings.push({
      decimals: token.decimals,
      mint: token.mint,
      name: pool?.name ?? shortenMint(token.mint),
      symbol: pool?.symbol ?? shortenMint(token.mint),
      uiBalance: baseUnitsToUi(token.amount, token.decimals),
      ...(pool?.imageUrl ? { imageUrl: pool.imageUrl } : {}),
    })
    if (pool || prices[token.mint]) {
      marketByMint[token.mint] = toMarketSnapshot(pool, prices[token.mint], nowMs)
    }
  }

  return {
    holdings,
    marketByMint,
    usdcBalance: usdc ? baseUnitsToUi(usdc.amount, usdc.decimals) : 0,
    usdcBalanceBaseUnits: usdc ? usdc.amount : 0n,
  }
}
