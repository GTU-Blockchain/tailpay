import { ProxyError } from './errors.js'

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const FIAT_CODE_RE = /^[a-z]{2,10}$/
const POSITIVE_INT_RE = /^[1-9]\d*$/

export function isSolanaAddress(value: string): boolean {
  return SOLANA_ADDRESS_RE.test(value)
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
  const effective = raw && raw.trim().length > 0 ? raw : 'usd,eur,try'
  const seen = new Set<string>()
  const currencies: string[] = []

  for (const part of effective.split(',')) {
    const code = part.trim().toLowerCase()
    if (!code) continue
    if (!FIAT_CODE_RE.test(code)) {
      throw new ProxyError(400, 'BAD_REQUEST', `Invalid fiat currency code: ${code.slice(0, 16)}`)
    }
    if (!seen.has(code)) {
      seen.add(code)
      currencies.push(code)
    }
  }

  if (currencies.length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'vs query parameter must contain at least one currency code')
  }

  if (currencies.length > 10) {
    throw new ProxyError(400, 'BAD_REQUEST', 'Too many currencies (maximum 10 per request)')
  }

  return currencies
}

export function assertPositiveIntegerString(value: string | undefined, fieldName: string): string {
  const trimmed = value?.trim()
  if (!trimmed) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} query parameter is required`)
  }
  if (!POSITIVE_INT_RE.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${fieldName} must be a positive integer string`)
  }
  return trimmed
}

export function parseOptionalSlippageBps(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const trimmed = value.trim()
  if (trimmed === 'rtse') return 'rtse'
  if (!/^\d+$/.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'slippageBps must be an integer between 0 and 10000, or "rtse"')
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < 0 || num > 10000) {
    throw new ProxyError(400, 'BAD_REQUEST', 'slippageBps must be between 0 and 10000')
  }
  return String(num)
}

export function parseOptionalMaxAccounts(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'maxAccounts must be an integer between 1 and 64')
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < 1 || num > 64) {
    throw new ProxyError(400, 'BAD_REQUEST', 'maxAccounts must be between 1 and 64')
  }
  return String(num)
}
