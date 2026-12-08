/**
 * Solana Pay transfer request types (per https://docs.solanapay.com/spec).
 */

export const SOLANA_PAY_SCHEME = 'solana:'

/** Mainnet USDC SPL token mint. */
export const USDC_MAINNET_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

export interface SolanaPayTransferRequest {
  /** Base58 32-byte recipient Solana public key. */
  recipient: string
  /** Optional non-negative decimal string (no scientific notation). */
  amount?: string
  /** Optional SPL token mint address (base58 32-byte pubkey). Omitted means native SOL. */
  splToken?: string
  /** Zero or more base58 32-byte reference public keys for on-chain payment discovery. */
  references: string[]
  /** Optional human-readable merchant/recipient label. */
  label?: string
  /** Optional human-readable payment description. */
  message?: string
  /** Optional on-chain SPL Memo payload. */
  memo?: string
}

export type SolanaPayErrorCode =
  | 'EMPTY_INPUT'
  | 'INVALID_SCHEME'
  | 'INVALID_RECIPIENT'
  | 'INVALID_AMOUNT'
  | 'INVALID_SPL_TOKEN'
  | 'INVALID_REFERENCE'
  | 'INVALID_QUERY'

export type ParseSolanaPayResult =
  | {
      ok: true
      type: 'transfer'
      request: SolanaPayTransferRequest
    }
  | {
      ok: false
      type: 'unsupported'
      reason: string
      link: string
    }
  | {
      ok: false
      type: 'error'
      code: SolanaPayErrorCode
      message: string
    }

export interface BuildSolanaPayUrlParams {
  recipient: string
  amount?: string
  splToken?: string
  /** Explicit references. When omitted and `includeFreshReference` is not false, a fresh random reference is generated. */
  references?: string[]
  /** Defaults to true when `references` is omitted or empty. */
  includeFreshReference?: boolean
  label?: string
  message?: string
  memo?: string
}

export interface BuiltSolanaPayUrl extends SolanaPayTransferRequest {
  url: string
}

export class SolanaPayBuildError extends Error {
  readonly code: SolanaPayErrorCode

  constructor(code: SolanaPayErrorCode, message: string) {
    super(message)
    this.name = 'SolanaPayBuildError'
    this.code = code
  }
}
