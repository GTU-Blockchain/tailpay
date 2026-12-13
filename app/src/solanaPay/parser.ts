import { ParseSolanaPayResult, SolanaPayErrorCode, SolanaPayTransferRequest } from '@/src/solanaPay/types'
import { isValidSolanaAddress, isValidSolanaPayAmount } from '@/src/solanaPay/validation'

const HTTP_LINK_REGEX = /^https?:\/\//i
const ENCODED_HTTP_LINK_REGEX = /^https?%3A%2F%2F/i

/** Maximum display length (in Unicode code points) for Solana Pay `label` and `message`. */
export const MAX_SOLANA_PAY_TEXT_LENGTH = 64

// Strips C0/C1 control characters (including \r, \n, \t, \0, DEL), Unicode line/paragraph
// separators (U+2028, U+2029), and BiDi override/isolate/directional marks (U+202A–U+202E,
// U+2066–U+2069, U+200E, U+200F, U+061C).
const UNSAFE_DISPLAY_CHARS_REGEX =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g

/**
 * Sanitizes untrusted Solana Pay display text (`label`, `message`) so QR payloads cannot inject
 * newlines, control characters, BiDi spoofing overrides, or oversized strings into payment UI.
 */
export function sanitizeSolanaPayText(raw: string, maxLength = MAX_SOLANA_PAY_TEXT_LENGTH): string {
  const stripped = raw.replace(UNSAFE_DISPLAY_CHARS_REGEX, '').trim()
  const codePoints = Array.from(stripped)
  return codePoints.length > maxLength ? codePoints.slice(0, maxLength).join('').trim() : stripped
}

function errorResult(code: SolanaPayErrorCode, message: string): ParseSolanaPayResult {
  return { code, message, ok: false, type: 'error' }
}

function unsupportedResult(link: string, reason: string): ParseSolanaPayResult {
  return { link, ok: false, reason, type: 'unsupported' }
}

function safeDecodeStrict(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

function safeDecodeTextParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

/**
 * Parses a Solana Pay Transfer Request URL according to the Solana Pay specification.
 *
 * - Valid transfer request (`solana:<recipient>?...`) -> `{ ok: true, type: 'transfer', request }`
 * - Transaction request HTTPS links (`solana:https%3A%2F%2F...`, `solana:https://...`, or `https://...`) -> `{ ok: false, type: 'unsupported', ... }`
 * - Malformed input / invalid base58 / invalid amount -> `{ ok: false, type: 'error', code, message }`
 */
export function parseSolanaPayUrl(rawInput: string): ParseSolanaPayResult {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return errorResult('EMPTY_INPUT', 'Solana Pay URL is empty')
  }

  // Direct HTTPS/HTTP link (Solana Pay transaction request or plain web URL)
  if (HTTP_LINK_REGEX.test(trimmed)) {
    return unsupportedResult(
      trimmed,
      'Solana Pay transaction request (HTTPS) links are not supported; only transfer requests are supported.',
    )
  }

  if (!trimmed.toLowerCase().startsWith('solana:')) {
    return errorResult('INVALID_SCHEME', 'URL must start with "solana:"')
  }

  const remainder = trimmed.slice('solana:'.length)
  if (!remainder) {
    return errorResult('INVALID_RECIPIENT', 'Recipient address is missing')
  }

  // Solana Pay transaction request wrapped in `solana:` scheme:
  // e.g. `solana:https%3A%2F%2Fmerchant.example.com%2Fpay` or `solana:https://merchant.example.com/pay`
  if (HTTP_LINK_REGEX.test(remainder)) {
    return unsupportedResult(
      remainder,
      'Solana Pay transaction request (HTTPS) links are not supported; only transfer requests are supported.',
    )
  }

  const firstQuestionIdx = remainder.indexOf('?')
  const rawRecipient = firstQuestionIdx === -1 ? remainder : remainder.slice(0, firstQuestionIdx)
  const rawQuery = firstQuestionIdx === -1 ? '' : remainder.slice(firstQuestionIdx + 1)

  if (ENCODED_HTTP_LINK_REGEX.test(rawRecipient)) {
    const decodedLink = safeDecodeStrict(remainder) ?? remainder
    return unsupportedResult(
      decodedLink,
      'Solana Pay transaction request (HTTPS) links are not supported; only transfer requests are supported.',
    )
  }

  if (!isValidSolanaAddress(rawRecipient)) {
    return errorResult('INVALID_RECIPIENT', 'Recipient is not a valid base58 Solana address')
  }

  const request: SolanaPayTransferRequest = {
    recipient: rawRecipient,
    references: [],
  }

  if (!rawQuery) {
    return { ok: true, request, type: 'transfer' }
  }

  const seenSingularKeys = new Set<string>()
  const pairs = rawQuery.split('&')

  for (const pair of pairs) {
    if (!pair) {
      return errorResult('INVALID_QUERY', 'Empty query parameter in Solana Pay URL')
    }

    const eqIdx = pair.indexOf('=')
    if (eqIdx <= 0) {
      return errorResult('INVALID_QUERY', `Malformed query parameter "${pair}"`)
    }

    const rawKey = pair.slice(0, eqIdx)
    const rawValue = pair.slice(eqIdx + 1)
    const key = safeDecodeStrict(rawKey)
    if (!key) {
      return errorResult('INVALID_QUERY', 'Malformed URL encoding in query parameter name')
    }

    switch (key) {
      case 'amount': {
        if (seenSingularKeys.has('amount')) {
          return errorResult('INVALID_AMOUNT', 'Duplicate "amount" parameter is not allowed')
        }
        seenSingularKeys.add('amount')
        const decoded = safeDecodeStrict(rawValue)
        if (decoded === null || !isValidSolanaPayAmount(decoded)) {
          return errorResult(
            'INVALID_AMOUNT',
            'Amount must be a non-negative decimal string without scientific notation',
          )
        }
        request.amount = decoded
        break
      }

      case 'spl-token': {
        if (seenSingularKeys.has('spl-token')) {
          return errorResult('INVALID_SPL_TOKEN', 'Duplicate "spl-token" parameter is not allowed')
        }
        seenSingularKeys.add('spl-token')
        const decoded = safeDecodeStrict(rawValue)
        if (decoded === null || !isValidSolanaAddress(decoded)) {
          return errorResult('INVALID_SPL_TOKEN', 'spl-token is not a valid base58 Solana mint address')
        }
        request.splToken = decoded
        break
      }

      case 'reference': {
        const decoded = safeDecodeStrict(rawValue)
        if (decoded === null || !isValidSolanaAddress(decoded)) {
          return errorResult('INVALID_REFERENCE', 'reference is not a valid base58 Solana address')
        }
        request.references.push(decoded)
        break
      }

      case 'label': {
        if (seenSingularKeys.has('label')) {
          return errorResult('INVALID_QUERY', 'Duplicate "label" parameter is not allowed')
        }
        seenSingularKeys.add('label')
        const decoded = safeDecodeTextParam(rawValue)
        if (decoded === null) {
          return errorResult('INVALID_QUERY', 'Malformed URL encoding in "label" parameter')
        }
        const sanitized = sanitizeSolanaPayText(decoded)
        if (sanitized.length > 0) {
          request.label = sanitized
        }
        break
      }

      case 'message': {
        if (seenSingularKeys.has('message')) {
          return errorResult('INVALID_QUERY', 'Duplicate "message" parameter is not allowed')
        }
        seenSingularKeys.add('message')
        const decoded = safeDecodeTextParam(rawValue)
        if (decoded === null) {
          return errorResult('INVALID_QUERY', 'Malformed URL encoding in "message" parameter')
        }
        const sanitized = sanitizeSolanaPayText(decoded)
        if (sanitized.length > 0) {
          request.message = sanitized
        }
        break
      }

      case 'memo': {
        if (seenSingularKeys.has('memo')) {
          return errorResult('INVALID_QUERY', 'Duplicate "memo" parameter is not allowed')
        }
        seenSingularKeys.add('memo')
        const decoded = safeDecodeTextParam(rawValue)
        if (decoded === null) {
          return errorResult('INVALID_QUERY', 'Malformed URL encoding in "memo" parameter')
        }
        request.memo = decoded
        break
      }

      default: {
        // Unknown query params are tolerated for forward compatibility, provided their encoding is valid.
        if (safeDecodeTextParam(rawValue) === null) {
          return errorResult('INVALID_QUERY', `Malformed URL encoding in "${key}" parameter`)
        }
        break
      }
    }
  }

  return { ok: true, request, type: 'transfer' }
}
