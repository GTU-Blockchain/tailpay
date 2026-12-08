import {
  AccountRole,
  address,
  type Address,
  type AddressesByLookupTableAddress,
  assertIsBlockhash,
  blockhash,
  type Blockhash,
  getBase58Decoder,
  getBase64Encoder,
  type Instruction,
  isAddress,
  isSolanaError,
  SOLANA_ERROR__TRANSACTION__EXCEEDS_SIZE_LIMIT,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNT_ADDRESSES,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNTS_IN_INSTRUCTION,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_INSTRUCTIONS,
} from '@solana/kit'
import { JupBlockhashWithMetadata, JupInstruction } from '@/src/api/contract'
import { TransactionTooLargeError } from '@/src/payment/types'

const UNSIGNED_INT_REGEX = /^\d+$/
const DECIMAL_AMOUNT_REGEX = /^(0|[1-9]\d*)(?:\.(\d+))?$/
const NON_NEGATIVE_NUMBER_STR_REGEX = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/
const MAX_ALT_ADDRESSES = 256
export const MAX_U64 = 0xffff_ffff_ffff_ffffn

export interface Rational {
  numerator: bigint
  denominator: bigint
}

/**
 * Converts a finite non-negative JS number (including scientific notation like `1e-7`)
 * into an exact rational `numerator / denominator` for arbitrary-precision BigInt math.
 */
export function numberToRational(value: number, label: string): Rational {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number, got ${value}`)
  }

  const normalized = Object.is(value, -0) ? '0' : String(value)
  const match = NON_NEGATIVE_NUMBER_STR_REGEX.exec(normalized)
  if (!match) {
    throw new Error(`Unable to parse ${label} as decimal rational: ${normalized}`)
  }

  const wholePart = match[1]
  const fracPart = match[2] ?? ''
  const exponent = match[3] !== undefined ? Number(match[3]) : 0
  const digits = BigInt(wholePart + fracPart)

  if (digits === 0n) {
    return { denominator: 1n, numerator: 0n }
  }

  const scaleExp = exponent - fracPart.length
  if (scaleExp >= 0) {
    return {
      denominator: 1n,
      numerator: digits * 10n ** BigInt(scaleExp),
    }
  }

  return {
    denominator: 10n ** BigInt(-scaleExp),
    numerator: digits,
  }
}

export function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n || denominator <= 0n) {
    throw new Error('ceilDivBigInt requires positive numerator and denominator')
  }
  return (numerator + denominator - 1n) / denominator
}

const base58Decoder = getBase58Decoder()
const base64Encoder = getBase64Encoder()

export function assertValidAddress(value: string, label: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) {
    throw new Error(`Invalid ${label} address: ${String(value)}`)
  }
  return address(value)
}

export function parseUnsignedBigInt(value: string, label: string): bigint {
  if (typeof value !== 'string' || !UNSIGNED_INT_REGEX.test(value)) {
    throw new Error(`Invalid ${label} integer string: ${String(value)}`)
  }
  return BigInt(value)
}

/**
 * Parses a Solana Pay decimal string into integer token base units using string/BigInt math only.
 * Rejects scientific notation, negative values, malformed strings, and non-zero digits beyond `decimals`.
 */
export function parseDecimalToBaseUnits(amount: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error(`Invalid token decimals: ${decimals}`)
  }
  if (typeof amount !== 'string') {
    throw new Error(`Invalid payment amount: ${String(amount)}`)
  }

  const match = DECIMAL_AMOUNT_REGEX.exec(amount)
  if (!match) {
    throw new Error(`Invalid payment amount "${amount}": expected a non-negative decimal string`)
  }

  const wholePart = match[1]
  const fractionalRaw = match[2] ?? ''

  if (fractionalRaw.length > decimals) {
    const excessDigits = fractionalRaw.slice(decimals)
    if (!/^0*$/.test(excessDigits)) {
      throw new Error(`Payment amount "${amount}" has more than ${decimals} decimal places`)
    }
  }

  const fractionalPadded = fractionalRaw.slice(0, decimals).padEnd(decimals, '0')
  const scale = 10n ** BigInt(decimals)
  return BigInt(wholePart) * scale + (fractionalPadded.length > 0 ? BigInt(fractionalPadded) : 0n)
}

export function assertValidTransferAmount(amount: bigint): void {
  if (amount <= 0n) {
    throw new Error(`Transfer amount must be greater than 0, got ${amount.toString()}`)
  }
  if (amount > MAX_U64) {
    throw new Error(`Transfer amount exceeds u64 maximum: ${amount.toString()}`)
  }
}

export function decodeBlockhashWithMetadata(meta: JupBlockhashWithMetadata): {
  blockhash: Blockhash
  lastValidBlockHeight: bigint
} {
  if (!meta || typeof meta !== 'object') {
    throw new Error('Missing blockhashWithMetadata in Jupiter build response')
  }

  const rawBytes = meta.blockhash
  if (
    !Array.isArray(rawBytes) ||
    rawBytes.length !== 32 ||
    !rawBytes.every((byte) => typeof byte === 'number' && Number.isInteger(byte) && byte >= 0 && byte <= 255)
  ) {
    throw new Error('Invalid blockhashWithMetadata.blockhash: expected a 32-byte array')
  }

  if (
    typeof meta.lastValidBlockHeight !== 'number' ||
    !Number.isSafeInteger(meta.lastValidBlockHeight) ||
    meta.lastValidBlockHeight < 0
  ) {
    throw new Error(`Invalid blockhashWithMetadata.lastValidBlockHeight: ${String(meta.lastValidBlockHeight)}`)
  }

  const encoded = base58Decoder.decode(Uint8Array.from(rawBytes))
  assertIsBlockhash(encoded)

  return {
    blockhash: blockhash(encoded),
    lastValidBlockHeight: BigInt(meta.lastValidBlockHeight),
  }
}

function toAccountRole(isSigner: boolean, isWritable: boolean): AccountRole {
  if (isSigner) {
    return isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER
  }
  return isWritable ? AccountRole.WRITABLE : AccountRole.READONLY
}

export function convertJupInstruction(raw: JupInstruction, section: string, payer: Address): Instruction {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid Jupiter ${section} instruction`)
  }

  const programAddress = assertValidAddress(raw.programId, `Jupiter ${section} programId`)

  if (!Array.isArray(raw.accounts)) {
    throw new Error(`Jupiter ${section} instruction accounts must be an array`)
  }

  const accounts = raw.accounts.map((meta, idx) => {
    const accountAddress = assertValidAddress(meta.pubkey, `Jupiter ${section} account[${idx}]`)
    if (meta.isSigner && accountAddress !== payer) {
      throw new Error(
        `Jupiter ${section} instruction requires unexpected signer ${accountAddress}; only payer ${payer} may sign`,
      )
    }
    return {
      address: accountAddress,
      role: toAccountRole(Boolean(meta.isSigner), Boolean(meta.isWritable)),
    }
  })

  if (typeof raw.data !== 'string') {
    throw new Error(`Jupiter ${section} instruction data must be a base64 string`)
  }

  let data: Uint8Array
  try {
    data = new Uint8Array(base64Encoder.encode(raw.data))
  } catch (error) {
    throw new Error(
      `Jupiter ${section} instruction has invalid base64 data: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  return {
    accounts,
    data,
    programAddress,
  }
}

export function convertLookupTables(raw: Record<string, string[]> | null): AddressesByLookupTableAddress {
  if (raw === null || raw === undefined) {
    return {}
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid addressesByLookupTableAddress: expected a map of table address to address array')
  }

  const result: Record<Address, Address[]> = {}
  for (const [tableKey, addresses] of Object.entries(raw)) {
    const tableAddress = assertValidAddress(tableKey, 'address lookup table')
    if (!Array.isArray(addresses)) {
      throw new Error(`Lookup table ${tableAddress} entries must be an array`)
    }
    if (addresses.length > MAX_ALT_ADDRESSES) {
      throw new Error(`Lookup table ${tableAddress} exceeds ${MAX_ALT_ADDRESSES} addresses (${addresses.length})`)
    }
    result[tableAddress] = addresses.map((entry, idx) =>
      assertValidAddress(entry, `lookup table ${tableAddress} account[${idx}]`),
    )
  }

  return result
}

export function isOversizedTransactionError(error: unknown): boolean {
  if (error instanceof TransactionTooLargeError) {
    return true
  }
  return (
    isSolanaError(error, SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNT_ADDRESSES) ||
    isSolanaError(error, SOLANA_ERROR__TRANSACTION__TOO_MANY_INSTRUCTIONS) ||
    isSolanaError(error, SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNTS_IN_INSTRUCTION) ||
    isSolanaError(error, SOLANA_ERROR__TRANSACTION__EXCEEDS_SIZE_LIMIT)
  )
}
