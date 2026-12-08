import {
  BuildSolanaPayUrlParams,
  BuiltSolanaPayUrl,
  SOLANA_PAY_SCHEME,
  SolanaPayBuildError,
} from '@/src/solanaPay/types'
import { generateReference, isValidSolanaAddress, isValidSolanaPayAmount } from '@/src/solanaPay/validation'

/**
 * Builds a spec-compliant Solana Pay Transfer Request URL for "Para iste" (Request money).
 *
 * By default, attaches a fresh random 32-byte base58 `reference` when no explicit `references`
 * are passed so the requester can poll `findReference` / `getSignaturesForAddress`.
 */
export function buildSolanaPayUrl(params: BuildSolanaPayUrlParams): BuiltSolanaPayUrl {
  const recipient = params.recipient.trim()
  if (!isValidSolanaAddress(recipient)) {
    throw new SolanaPayBuildError('INVALID_RECIPIENT', 'Recipient must be a valid base58 Solana address')
  }

  let amount: string | undefined
  if (params.amount !== undefined && params.amount !== '') {
    const trimmedAmount = params.amount.trim()
    if (!isValidSolanaPayAmount(trimmedAmount)) {
      throw new SolanaPayBuildError(
        'INVALID_AMOUNT',
        'Amount must be a non-negative decimal string without scientific notation',
      )
    }
    amount = trimmedAmount
  }

  let splToken: string | undefined
  if (params.splToken !== undefined && params.splToken !== '') {
    const trimmedMint = params.splToken.trim()
    if (!isValidSolanaAddress(trimmedMint)) {
      throw new SolanaPayBuildError('INVALID_SPL_TOKEN', 'splToken must be a valid base58 Solana mint address')
    }
    splToken = trimmedMint
  }

  let references: string[]
  if (params.references && params.references.length > 0) {
    references = params.references.map((ref) => {
      const trimmedRef = ref.trim()
      if (!isValidSolanaAddress(trimmedRef)) {
        throw new SolanaPayBuildError('INVALID_REFERENCE', 'Every reference must be a valid base58 Solana address')
      }
      return trimmedRef
    })
  } else if (params.includeFreshReference !== false) {
    references = [generateReference()]
  } else {
    references = []
  }

  const queryParts: string[] = []
  if (amount !== undefined) {
    queryParts.push(`amount=${encodeURIComponent(amount)}`)
  }
  if (splToken !== undefined) {
    queryParts.push(`spl-token=${encodeURIComponent(splToken)}`)
  }
  for (const ref of references) {
    queryParts.push(`reference=${encodeURIComponent(ref)}`)
  }
  if (params.label !== undefined && params.label.length > 0) {
    queryParts.push(`label=${encodeURIComponent(params.label)}`)
  }
  if (params.message !== undefined && params.message.length > 0) {
    queryParts.push(`message=${encodeURIComponent(params.message)}`)
  }
  if (params.memo !== undefined && params.memo.length > 0) {
    queryParts.push(`memo=${encodeURIComponent(params.memo)}`)
  }

  const url =
    queryParts.length > 0
      ? `${SOLANA_PAY_SCHEME}${recipient}?${queryParts.join('&')}`
      : `${SOLANA_PAY_SCHEME}${recipient}`

  return {
    amount,
    label: params.label && params.label.length > 0 ? params.label : undefined,
    memo: params.memo && params.memo.length > 0 ? params.memo : undefined,
    message: params.message && params.message.length > 0 ? params.message : undefined,
    recipient,
    references,
    splToken,
    url,
  }
}
