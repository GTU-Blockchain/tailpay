import { ParseSolanaPayResult } from '@/src/solanaPay/types'

export type ParseSolanaPayFailure = Exclude<ParseSolanaPayResult, { ok: true }>

/** User-facing message for a Solana Pay URL that could not be used (shared by paste and QR scan). */
export function formatParseError(result: ParseSolanaPayFailure): string {
  if (result.type === 'unsupported') {
    return `Unsupported link: ${result.reason}`
  }
  return `${result.code}: ${result.message}`
}
