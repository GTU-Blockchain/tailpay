/**
 * Turns the connected wallet's real balances and CoinGecko data into tailpay coins.
 *
 * Data comes from `fetchLiveWalletData` (proxy RPC + CoinGecko). Nothing here is cached:
 * balances are read fresh every time Home asks for them (CLAUDE.md).
 */
import type { ProxyClient } from '@/src/api/proxyClient'
import { isLockedToken, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import { fetchLiveWalletData, type LiveWalletData } from '@/src/engine/liveHoldings'
import type { TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'
import { COIN_DEFS, KNOWN_COIN_IDS, type CoinDef, type CoinId } from '../data/coins'
import { formatFixed } from '../lib/format'

export interface LiveWallet {
  address: string
  coins: Record<CoinId, CoinDef>
  /** Home ledger order: spendable coins by value, then coins kept out of payments, SOL last. */
  order: CoinId[]
  balances: Record<CoinId, number>
  usds: Record<CoinId, number>
}

/** SOL's price and 24h change, from CoinGecko's wrapped SOL price. */
export interface SolMarket {
  priceUsd: number | null
  change24hPct: number | null
}

const MAX_DISPLAY_DECIMALS = 4

/** "$0.84", "$168.00", "$0.000022" */
export function formatPrice(price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price) || price <= 0) return '—'
  if (price >= 1) return '$' + formatFixed(price, 2)
  const decimals = Math.min(10, Math.ceil(-Math.log10(price)) + 1)
  return '$' + formatFixed(price, decimals)
}

/** "+4.2%", "-1.8%" */
export function formatChange(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  return (pct > 0 ? '+' : '') + pct.toFixed(1) + '%'
}

/** "$1.2M", "$340K", "$950" */
export function formatCompactUsd(value: number): string {
  if (value >= 1e9) return '$' + (value / 1e9).toFixed(1) + 'B'
  if (value >= 1e6) return '$' + (value / 1e6).toFixed(1) + 'M'
  if (value >= 1e3) return '$' + Math.round(value / 1e3) + 'K'
  return '$' + Math.round(value)
}

/**
 * How many decimals to show for a balance: enough that one step of the last digit is worth
 * about a cent, never more than the mint has, never more than 4.
 */
export function displayDecimals(priceUsd: number | null, mintDecimals: number): number {
  const cap = Math.min(mintDecimals, MAX_DISPLAY_DECIMALS)
  if (priceUsd == null || priceUsd <= 0) return cap
  return Math.max(0, Math.min(cap, Math.ceil(Math.log10(priceUsd * 100))))
}

function liquidityText(market: TokenMarketSnapshot | undefined, locked: boolean): string {
  if (locked) return 'tailpay never spends this coin, so it is kept out of payments.'
  if (!market || market.liquidityUsd == null)
    return 'CoinGecko has no market data for this coin, so tailpay cannot price it.'
  const pools = 'About ' + formatCompactUsd(market.liquidityUsd) + ' sits in trading pools'
  const volume =
    market.volume24hUsd != null ? ', and ' + formatCompactUsd(market.volume24hUsd) + ' traded in the last 24 hours' : ''
  return pools + volume + '.'
}

function coinFromHolding(holding: WalletTokenHolding, market: TokenMarketSnapshot | undefined): CoinDef {
  const price = market?.priceUsd ?? null
  const locked = isLockedToken(holding.mint)
  const usd = price != null ? holding.uiBalance * price : 0
  const knownId = KNOWN_COIN_IDS[holding.mint]
  const base: CoinDef = knownId
    ? COIN_DEFS[knownId]
    : {
        id: holding.mint,
        mint: holding.mint,
        name: holding.symbol,
        balance: 0,
        usd: 0,
        decimals: displayDecimals(price, holding.decimals),
        trimInt: true,
        trimTrailing: true,
        spendable: true,
        noLogo: !holding.imageUrl,
        logo: holding.imageUrl ? { uri: holding.imageUrl } : undefined,
        imgScale: 1,
        artOpacity: 1,
        priceStr: '',
        change24h: '',
        liquidityText: '',
      }
  return {
    ...base,
    // Demo-only fields must not leak into a live coin.
    quote: undefined,
    risk: undefined,
    riskLevel: undefined,
    riskReasons: undefined,
    contextLine: undefined,
    twoStep: undefined,
    // CoinGecko's full name; without pool data it is the short mint, the same as the symbol.
    fullName: holding.name !== holding.symbol ? holding.name : base.fullName,
    balance: holding.uiBalance,
    usd,
    priceUsd: price,
    spendable: !locked,
    // SKR can be turned on in Settings; SOL is always kept for network fees.
    note: locked ? (holding.mint === SKR_MINT ? 'Off for payments, see Settings' : 'Not used for payments') : undefined,
    priceStr: formatPrice(price),
    change24h: formatChange(market?.priceChange24hPct),
    liquidityText: liquidityText(market, locked),
  }
}

/** Builds tailpay's coins from live wallet data. Pure, so it can be tested without a network. */
export function buildLiveWallet(address: string, data: LiveWalletData, sol: SolMarket): LiveWallet {
  const coins: Record<CoinId, CoinDef> = {}

  const usdcBalance = data.usdcBalance ?? 0
  coins.usdc = { ...COIN_DEFS.usdc, balance: usdcBalance, usd: usdcBalance, priceUsd: 1 }

  const solHolding = data.holdings.find((h) => h.isNativeSol)
  const solBalance = solHolding?.uiBalance ?? 0
  coins.sol = {
    ...COIN_DEFS.sol,
    balance: solBalance,
    usd: sol.priceUsd != null ? solBalance * sol.priceUsd : 0,
    priceUsd: sol.priceUsd,
    priceStr: formatPrice(sol.priceUsd),
    change24h: formatChange(sol.change24hPct),
  }

  for (const holding of data.holdings) {
    if (holding.isNativeSol) continue
    const coin = coinFromHolding(holding, data.marketByMint[holding.mint])
    coins[coin.id] = coin
  }

  const byValue = (a: CoinId, b: CoinId) => coins[b].usd - coins[a].usd
  const others = Object.keys(coins).filter((id) => id !== 'sol')
  const order = [
    ...others.filter((id) => coins[id].spendable).sort(byValue),
    ...others.filter((id) => !coins[id].spendable).sort(byValue),
    'sol',
  ]

  const balances: Record<CoinId, number> = {}
  const usds: Record<CoinId, number> = {}
  for (const id of order) {
    balances[id] = coins[id].balance
    usds[id] = Number(coins[id].usd.toFixed(2))
  }

  return { address, coins, order, balances, usds }
}

function parsePrice(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** SOL's price comes from wrapped SOL; a failed lookup only hides SOL's dollar value. */
async function fetchSolMarket(client: ProxyClient): Promise<SolMarket> {
  try {
    const res = await client.getPrices([WSOL_MINT])
    const p = res.prices[WSOL_MINT]
    return { priceUsd: parsePrice(p?.priceUsd), change24hPct: parsePrice(p?.h24PriceChangePercentage) }
  } catch {
    return { priceUsd: null, change24hPct: null }
  }
}

/** Reads the connected wallet through the proxy and builds tailpay's coins. */
export async function loadLiveWallet(client: ProxyClient, owner: string): Promise<LiveWallet> {
  const data = await fetchLiveWalletData(client, owner)
  const sol = data.holdings.some((h) => h.isNativeSol)
    ? await fetchSolMarket(client)
    : { priceUsd: null, change24hPct: null }
  return buildLiveWallet(owner, data, sol)
}
