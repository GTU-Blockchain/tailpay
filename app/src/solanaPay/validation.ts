import { getBase58Decoder, isAddress } from '@solana/kit'

/**
 * Non-negative decimal string without scientific notation, leading signs, commas, or extra leading zeros.
 * Examples accepted: "0", "0.10", "3.50", "100", "0.000001".
 * Examples rejected: "-1", "+1", "1e5", "1E-2", ".5", "5.", "01", "1,000", "".
 */
const SOLANA_PAY_AMOUNT_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/

const base58Decoder = getBase58Decoder()

/** Validates that `value` is a base58-encoded 32-byte Solana public key. */
export function isValidSolanaAddress(value: string): boolean {
  if (!value || value.length < 32 || value.length > 44) {
    return false
  }
  return isAddress(value)
}

/** Validates that `value` is a non-negative decimal string without scientific notation. */
export function isValidSolanaPayAmount(value: string): boolean {
  return SOLANA_PAY_AMOUNT_REGEX.test(value)
}

/**
 * Generates a fresh cryptographically random 32-byte base58 public key suitable
 * for use as a Solana Pay `reference` parameter.
 */
export function generateReference(): string {
  const bytes = new Uint8Array(32)
  const cryptoObj = globalThis.crypto
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Secure random generator (crypto.getRandomValues) is not available')
  }
  cryptoObj.getRandomValues(bytes)
  return base58Decoder.decode(bytes)
}
