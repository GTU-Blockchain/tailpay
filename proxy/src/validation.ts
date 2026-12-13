import { ProxyError } from './errors.js'

/** Mainnet USDC SPL token mint address (all tailpay payments settle in USDC). */
export const USDC_MAINNET_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** Classic SPL Token program ID (Token-2022 is out of scope for tailpay). */
export const CLASSIC_SPL_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'

/** Maximum unsigned 64-bit integer value (`2^64 - 1`). */
export const MAX_U64 = 18_446_744_073_709_551_615n

/** Maximum slippage tolerance in basis points accepted by `/jup/build` (5%). */
export const MAX_SLIPPAGE_BPS = 500

/** Allowed `maxAccounts` ladder values used by the tailpay app (`64 -> 40 -> 30 -> 20`). */
export const ALLOWED_MAX_ACCOUNTS = [20, 30, 40, 64] as const

/** Allowed fiat currency codes for `/cg/fiat`. */
export const ALLOWED_FIAT_CURRENCIES = ['usd', 'eur', 'try'] as const

/** Allowed HTTPS hosts for CoinGecko token images returned by `/cg/pools`. */
export const ALLOWED_COINGECKO_IMAGE_HOSTS = ['coin-images.coingecko.com', 'assets.coingecko.com'] as const

const ALLOWED_MAX_ACCOUNTS_SET: ReadonlySet<number> = new Set(ALLOWED_MAX_ACCOUNTS)
const ALLOWED_FIAT_CURRENCY_SET: ReadonlySet<string> = new Set(ALLOWED_FIAT_CURRENCIES)
const ALLOWED_IMAGE_HOST_SET: ReadonlySet<string> = new Set(ALLOWED_COINGECKO_IMAGE_HOSTS)

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const SOLANA_SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/
const POSITIVE_INT_RE = /^[1-9]\d*$/

export function isSolanaAddress(value: string): boolean {
  return SOLANA_ADDRESS_RE.test(value)
}

export function isSolanaSignature(value: string): boolean {
  return SOLANA_SIGNATURE_RE.test(value)
}

export function assertSolanaAddress(value: string | undefined, fieldName: string): string {
  const trimmed = value?.trim()
  if (!trimmed) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} query parameter is required`)
  }
  if (!isSolanaAddress(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} must be a valid base58 Solana address`)
  }
  return trimmed
}

export function parseSolanaAddressList(raw: string | undefined, maxCount: number): string[] {
  if (!raw || raw.trim().length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'addresses query parameter is required')
  }

  const seen = new Set<string>()
  const addresses: string[] = []

  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (!isSolanaAddress(trimmed)) {
      throw new ProxyError(400, 'BAD_REQUEST', `Invalid Solana address: ${trimmed.slice(0, 64)}`)
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      addresses.push(trimmed)
    }
  }

  if (addresses.length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'addresses query parameter must contain at least one address')
  }

  if (addresses.length > maxCount) {
    throw new ProxyError(400, 'BAD_REQUEST', `Too many addresses (maximum ${maxCount} per request)`)
  }

  return addresses
}

export function parseFiatCurrencies(raw: string | undefined): string[] {
  const effective = raw && raw.trim().length > 0 ? raw : ALLOWED_FIAT_CURRENCIES.join(',')
  const seen = new Set<string>()
  const currencies: string[] = []

  for (const part of effective.split(',')) {
    const code = part.trim().toLowerCase()
    if (!code) continue
    if (!ALLOWED_FIAT_CURRENCY_SET.has(code)) {
      throw new ProxyError(
        400,
        'BAD_REQUEST',
        `Unsupported fiat currency code: ${code.slice(0, 16)} (allowed: ${ALLOWED_FIAT_CURRENCIES.join(', ')})`,
      )
    }
    if (!seen.has(code)) {
      seen.add(code)
      currencies.push(code)
    }
  }

  if (currencies.length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'vs query parameter must contain at least one currency code')
  }

  return currencies
}

export function assertU64PositiveIntegerString(value: string | undefined, fieldName: string): string {
  const trimmed = value?.trim()
  if (!trimmed) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} query parameter is required`)
  }
  if (!POSITIVE_INT_RE.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} must be a positive integer string`)
  }
  if (trimmed.length > 20 || BigInt(trimmed) > MAX_U64) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} must not exceed u64 maximum (${MAX_U64.toString()})`)
  }
  return trimmed
}

export function parseOptionalSlippageBps(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', `slippageBps must be an integer between 0 and ${MAX_SLIPPAGE_BPS}`)
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < 0 || num > MAX_SLIPPAGE_BPS) {
    throw new ProxyError(400, 'BAD_REQUEST', `slippageBps must be an integer between 0 and ${MAX_SLIPPAGE_BPS}`)
  }
  return String(num)
}

export function parseOptionalMaxAccounts(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', `maxAccounts must be one of: ${ALLOWED_MAX_ACCOUNTS.join(', ')}`)
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || !ALLOWED_MAX_ACCOUNTS_SET.has(num)) {
    throw new ProxyError(400, 'BAD_REQUEST', `maxAccounts must be one of: ${ALLOWED_MAX_ACCOUNTS.join(', ')}`)
  }
  return String(num)
}

export function sanitizeCoinGeckoImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password || parsed.port) return null
  if (!ALLOWED_IMAGE_HOST_SET.has(parsed.hostname.toLowerCase())) return null
  return parsed.toString()
}
