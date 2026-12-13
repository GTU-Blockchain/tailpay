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
  getU32Decoder,
  getU64Decoder,
  type Instruction,
  isAddress,
  isSolanaError,
  isSignerRole,
  type ReadonlyUint8Array,
  SOLANA_ERROR__TRANSACTION__EXCEEDS_SIZE_LIMIT,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNT_ADDRESSES,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNTS_IN_INSTRUCTION,
  SOLANA_ERROR__TRANSACTION__TOO_MANY_INSTRUCTIONS,
} from '@solana/kit'
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { JupBlockhashWithMetadata, JupInstruction } from '@/src/api/contract'
import { WSOL_MINT } from '@/src/engine/constants'
import { TransactionTooLargeError } from '@/src/payment/types'

const UNSIGNED_INT_REGEX = /^\d+$/
const DECIMAL_AMOUNT_REGEX = /^(0|[1-9]\d*)(?:\.(\d+))?$/
const NON_NEGATIVE_NUMBER_STR_REGEX = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/
const MAX_ALT_ADDRESSES = 256
export const MAX_U64 = 0xffff_ffff_ffff_ffffn

/** Compute Budget native program. */
export const COMPUTE_BUDGET_PROGRAM_ADDRESS = address('ComputeBudget111111111111111111111111111111')

/** Jupiter v6 on-chain swap router (observed in 52/52 real `/jup/build` fixtures). */
export const JUPITER_V6_PROGRAM_ADDRESS = address('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4')

/** Solana System Program. */
export const SYSTEM_PROGRAM_ADDRESS = address('11111111111111111111111111111111')

/** SPL Token-2022 Program (explicitly out of scope and rejected as a top-level instruction or ATA token program). */
export const TOKEN_2022_PROGRAM_ADDRESS = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')

/** Allowlisted swap router programs for Jupiter's `swapInstruction`. */
export const ALLOWED_SWAP_PROGRAM_ADDRESSES: ReadonlySet<Address> = new Set([JUPITER_V6_PROGRAM_ADDRESS])

/**
 * Allowlisted program IDs for instructions returned by Jupiter `/jup/build`.
 * Derived from 52 real mainnet fixtures (BONK, JUP, WIF, POPCAT across 0.10/1/5 USDC and
 * maxAccounts 64/40/30/20, plus fresh takers) and wSOL wrapping probes:
 * - Jupiter v6 router (swapInstruction)
 * - ComputeBudget (SetComputeUnitPrice / SetComputeUnitLimit)
 * - Associated Token Account program (idempotent ATA creation for payer)
 * - Classic SPL Token program (SyncNative / CloseAccount on payer's own wSOL/temp account only)
 * - System program (payer self-transfer / wSOL wrap / CreateAccountWithSeed for classic SPL Token only)
 */
export const ALLOWED_JUPITER_PROGRAM_ADDRESSES: ReadonlySet<Address> = new Set([
  JUPITER_V6_PROGRAM_ADDRESS,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
  SYSTEM_PROGRAM_ADDRESS,
])

/** Solana protocol max compute units per transaction. */
export const MAX_COMPUTE_UNIT_LIMIT = 1_400_000

/**
 * Cap on ComputeBudget `SetComputeUnitPrice` in micro-lamports per CU.
 * Max observed across 52 real mainnet fixtures was 20,100 µlamports/CU; 5,000,000 µlamports/CU
 * (~250x headroom for severe congestion) bounds the priority fee to 0.002 SOL at 400k CU
 * (0.007 SOL at 1.4M CU) so a compromised proxy cannot drain SOL via priority fees.
 */
export const MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS = 5_000_000n

/** Solana protocol max RequestHeapFrame size (256 KiB). */
export const MAX_HEAP_FRAME_BYTES = 262_144

/** Solana protocol max SetLoadedAccountsDataSizeLimit (64 MiB). */
export const MAX_LOADED_ACCOUNTS_DATA_SIZE_BYTES = 64 * 1024 * 1024

const COMPUTE_BUDGET_REQUEST_HEAP_FRAME = 1
const COMPUTE_BUDGET_SET_CU_LIMIT = 2
const COMPUTE_BUDGET_SET_CU_PRICE = 3
const COMPUTE_BUDGET_SET_LOADED_ACCOUNTS_DATA_SIZE_LIMIT = 4

const SPL_TOKEN_INITIALIZE_ACCOUNT = 1
const SPL_TOKEN_TRANSFER = 3
const SPL_TOKEN_APPROVE = 4
const SPL_TOKEN_SET_AUTHORITY = 6
const SPL_TOKEN_MINT_TO = 7
const SPL_TOKEN_BURN = 8
const SPL_TOKEN_CLOSE_ACCOUNT = 9
const SPL_TOKEN_TRANSFER_CHECKED = 12
const SPL_TOKEN_APPROVE_CHECKED = 13
const SPL_TOKEN_MINT_TO_CHECKED = 14
const SPL_TOKEN_BURN_CHECKED = 15
const SPL_TOKEN_INITIALIZE_ACCOUNT_2 = 16
const SPL_TOKEN_SYNC_NATIVE = 17
const SPL_TOKEN_INITIALIZE_ACCOUNT_3 = 18

const SPL_TOKEN_DISC_NAMES: Record<number, string> = {
  [SPL_TOKEN_APPROVE]: 'Approve',
  [SPL_TOKEN_APPROVE_CHECKED]: 'ApproveChecked',
  [SPL_TOKEN_BURN]: 'Burn',
  [SPL_TOKEN_BURN_CHECKED]: 'BurnChecked',
  [SPL_TOKEN_CLOSE_ACCOUNT]: 'CloseAccount',
  [SPL_TOKEN_MINT_TO]: 'MintTo',
  [SPL_TOKEN_MINT_TO_CHECKED]: 'MintToChecked',
  [SPL_TOKEN_SET_AUTHORITY]: 'SetAuthority',
  [SPL_TOKEN_TRANSFER]: 'Transfer',
  [SPL_TOKEN_TRANSFER_CHECKED]: 'TransferChecked',
}

const SYSTEM_TRANSFER = 2
const SYSTEM_CREATE_ACCOUNT_WITH_SEED = 3

const ATA_CREATE = 0
const ATA_CREATE_IDEMPOTENT = 1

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
const u32Decoder = getU32Decoder()
const u64Decoder = getU64Decoder()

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
  if (programAddress === TOKEN_2022_PROGRAM_ADDRESS) {
    throw new Error(`Token-2022 program (${programAddress}) is not allowed in Jupiter ${section} instruction`)
  }
  if (!ALLOWED_JUPITER_PROGRAM_ADDRESSES.has(programAddress)) {
    throw new Error(`Disallowed program ${programAddress} in Jupiter ${section} instruction`)
  }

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

export type ParsedComputeBudgetInstruction =
  { kind: 'limit'; units: number } | { kind: 'price'; microLamports: bigint } | { kind: 'other' }

/**
 * Decodes and validates a ComputeBudget instruction:
 * - SetComputeUnitLimit (disc=2): 1..1,400,000 CU
 * - SetComputeUnitPrice (disc=3): 0..5,000,000 µlamports/CU
 * - RequestHeapFrame (disc=1): 1024..262,144 bytes, multiple of 1024
 * - SetLoadedAccountsDataSizeLimit (disc=4): 1..64 MiB
 * Rejects deprecated RequestUnits (disc=0), unknown discriminators, malformed lengths, or accounts.
 */
export function assertValidComputeBudgetInstruction(ix: Instruction, label: string): ParsedComputeBudgetInstruction {
  if (ix.programAddress !== COMPUTE_BUDGET_PROGRAM_ADDRESS) {
    throw new Error(`Unexpected program ${ix.programAddress} inside ${label}`)
  }
  if ((ix.accounts?.length ?? 0) !== 0) {
    throw new Error(`${label} ComputeBudget instruction must not include accounts`)
  }
  const data = ix.data
  if (!data || data.byteLength < 1) {
    throw new Error(`${label} ComputeBudget instruction has empty data`)
  }

  const disc = data[0]
  if (disc === COMPUTE_BUDGET_SET_CU_LIMIT) {
    if (data.byteLength !== 5) {
      throw new Error(`${label} SetComputeUnitLimit must be 5 bytes, got ${data.byteLength}`)
    }
    const units = u32Decoder.decode(data, 1)
    if (!Number.isInteger(units) || units <= 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
      throw new Error(`${label} SetComputeUnitLimit must be between 1 and ${MAX_COMPUTE_UNIT_LIMIT}, got ${units}`)
    }
    return { kind: 'limit', units }
  }

  if (disc === COMPUTE_BUDGET_SET_CU_PRICE) {
    if (data.byteLength !== 9) {
      throw new Error(`${label} SetComputeUnitPrice must be 9 bytes, got ${data.byteLength}`)
    }
    const microLamports = u64Decoder.decode(data, 1)
    if (microLamports > MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS) {
      throw new Error(
        `${label} SetComputeUnitPrice (${microLamports.toString()} µlamports/CU) exceeds maximum allowed (${MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS.toString()} µlamports/CU)`,
      )
    }
    return { kind: 'price', microLamports }
  }

  if (disc === COMPUTE_BUDGET_REQUEST_HEAP_FRAME) {
    if (data.byteLength !== 5) {
      throw new Error(`${label} RequestHeapFrame must be 5 bytes, got ${data.byteLength}`)
    }
    const bytes = u32Decoder.decode(data, 1)
    if (bytes <= 0 || bytes > MAX_HEAP_FRAME_BYTES || bytes % 1024 !== 0) {
      throw new Error(`${label} RequestHeapFrame bytes (${bytes}) is out of allowed bounds`)
    }
    return { kind: 'other' }
  }

  if (disc === COMPUTE_BUDGET_SET_LOADED_ACCOUNTS_DATA_SIZE_LIMIT) {
    if (data.byteLength !== 5) {
      throw new Error(`${label} SetLoadedAccountsDataSizeLimit must be 5 bytes, got ${data.byteLength}`)
    }
    const bytes = u32Decoder.decode(data, 1)
    if (bytes <= 0 || bytes > MAX_LOADED_ACCOUNTS_DATA_SIZE_BYTES) {
      throw new Error(`${label} SetLoadedAccountsDataSizeLimit bytes (${bytes}) is out of allowed bounds`)
    }
    return { kind: 'other' }
  }

  throw new Error(`Disallowed ComputeBudget discriminator ${disc} in ${label}`)
}

function parseSystemCreateAccountWithSeedOwner(data: ReadonlyUint8Array): { base: Address; owner: Address } | null {
  // Layout: [u32=3 (4B), base (32B), seedLen (u64 LE, 8B), seed (seedLen B), lamports (8B), space (8B), owner (32B)]
  if (data.byteLength < 4 + 32 + 8 + 8 + 8 + 32) {
    return null
  }
  const baseBytes = data.slice(4, 36)
  const seedLen = u64Decoder.decode(data, 36)
  if (seedLen > 64n) {
    return null
  }
  const seedLenNum = Number(seedLen)
  const expectedLength = 4 + 32 + 8 + seedLenNum + 8 + 8 + 32
  if (data.byteLength !== expectedLength) {
    return null
  }
  const ownerOffset = expectedLength - 32
  const ownerBytes = data.slice(ownerOffset, ownerOffset + 32)
  return {
    base: address(base58Decoder.decode(baseBytes)),
    owner: address(base58Decoder.decode(ownerBytes)),
  }
}

export interface JupiterInstructionEntry {
  ix: Instruction
  section: string
  /** True for the swap router instruction (must be in ALLOWED_SWAP_PROGRAM_ADDRESSES). */
  isSwap?: boolean
}

/**
 * Validates every instruction returned by Jupiter `/jup/build` (both at build time and on the
 * decompiled transaction message before signing).
 *
 * Enforces:
 * - Program ID allowlist (Jupiter v6 router, ComputeBudget, ATA, classic SPL Token, System)
 * - No Token-2022 top-level instruction or ATA token program
 * - No unexpected signers
 * - ComputeBudget limit <= 1,400,000 CU and price <= 5,000,000 µlamports/CU
 * - ATA creation only for payer with classic SPL Token program and matching derived PDA
 * - SPL Token restricted to SyncNative / CloseAccount / InitializeAccount on payer's own wSOL or
 *   same-tx temp account (explicitly rejecting Transfer, Approve, SetAuthority, Burn, TransferChecked, etc.)
 * - System restricted to payer self-transfer, wSOL wrap (only when inputMint === WSOL_MINT), or
 *   CreateAccountWithSeed owned by classic SPL Token with base === payer
 */
export async function validateJupiterInstructions(params: {
  instructions: JupiterInstructionEntry[]
  payer: Address
  inputMint?: Address
  allowSwapProgramInAnySection?: boolean
}): Promise<void> {
  const { inputMint, instructions, payer, allowSwapProgramInAnySection = false } = params
  const [payerWsolAta] = await findAssociatedTokenPda({
    mint: address(WSOL_MINT),
    owner: payer,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  const createdTempTokenAccounts = new Set<Address>()

  for (const { isSwap, ix, section } of instructions) {
    const { programAddress } = ix

    if (programAddress === TOKEN_2022_PROGRAM_ADDRESS) {
      throw new Error(`Token-2022 program (${programAddress}) is not allowed in Jupiter ${section} instruction`)
    }
    if (!ALLOWED_JUPITER_PROGRAM_ADDRESSES.has(programAddress)) {
      throw new Error(`Disallowed program ${programAddress} in Jupiter ${section} instruction`)
    }

    const accounts = ix.accounts ?? []
    for (let idx = 0; idx < accounts.length; idx++) {
      const account = accounts[idx]
      if (isSignerRole(account.role) && account.address !== payer) {
        throw new Error(
          `Jupiter ${section} instruction requires unexpected signer ${account.address}; only payer ${payer} may sign`,
        )
      }
    }

    if (isSwap) {
      if (!ALLOWED_SWAP_PROGRAM_ADDRESSES.has(programAddress)) {
        throw new Error(`Jupiter ${section} instruction must invoke an allowlisted swap router, got ${programAddress}`)
      }
      continue
    }

    if (ALLOWED_SWAP_PROGRAM_ADDRESSES.has(programAddress)) {
      if (!allowSwapProgramInAnySection) {
        throw new Error(`Swap program ${programAddress} is not allowed in Jupiter ${section} instruction`)
      }
      continue
    }

    if (programAddress === COMPUTE_BUDGET_PROGRAM_ADDRESS) {
      assertValidComputeBudgetInstruction(ix, `Jupiter ${section}`)
      continue
    }

    if (programAddress === ASSOCIATED_TOKEN_PROGRAM_ADDRESS) {
      const data = ix.data ?? new Uint8Array(0)
      const isCreate = data.byteLength === 0 || (data.byteLength === 1 && data[0] === ATA_CREATE)
      const isCreateIdempotent = data.byteLength === 1 && data[0] === ATA_CREATE_IDEMPOTENT
      if (!isCreate && !isCreateIdempotent) {
        throw new Error(`Disallowed Associated Token instruction discriminator in Jupiter ${section}`)
      }
      if (accounts.length < 6) {
        throw new Error(`Jupiter ${section} ATA instruction requires at least 6 accounts, got ${accounts.length}`)
      }
      const fundingPayer = accounts[0].address
      const ataAddress = accounts[1].address
      const ataOwner = accounts[2].address
      const ataMint = accounts[3].address
      const systemProgram = accounts[4].address
      const tokenProgram = accounts[5].address

      if (fundingPayer !== payer) {
        throw new Error(`Jupiter ${section} ATA funding account (${fundingPayer}) must be payer (${payer})`)
      }
      if (ataOwner !== payer) {
        throw new Error(`Jupiter ${section} ATA owner (${ataOwner}) must be payer (${payer})`)
      }
      if (systemProgram !== SYSTEM_PROGRAM_ADDRESS) {
        throw new Error(`Jupiter ${section} ATA system program (${systemProgram}) is invalid`)
      }
      if (tokenProgram === TOKEN_2022_PROGRAM_ADDRESS || tokenProgram !== TOKEN_PROGRAM_ADDRESS) {
        throw new Error(`Jupiter ${section} ATA must use classic SPL Token program, got ${tokenProgram}`)
      }
      const [expectedAta] = await findAssociatedTokenPda({
        mint: ataMint,
        owner: payer,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      })
      if (ataAddress !== expectedAta) {
        throw new Error(
          `Jupiter ${section} ATA address (${ataAddress}) does not match derived payer ATA (${expectedAta})`,
        )
      }
      continue
    }

    if (programAddress === TOKEN_PROGRAM_ADDRESS) {
      const data = ix.data
      if (!data || data.byteLength < 1) {
        throw new Error(`Jupiter ${section} SPL Token instruction has empty data`)
      }
      const disc = data[0]

      if (disc === SPL_TOKEN_SYNC_NATIVE) {
        if (data.byteLength !== 1 || accounts.length !== 1) {
          throw new Error(`Malformed SPL Token SyncNative instruction in Jupiter ${section}`)
        }
        const target = accounts[0].address
        if (target !== payerWsolAta && !createdTempTokenAccounts.has(target)) {
          throw new Error(`SPL Token SyncNative in Jupiter ${section} must target payer wSOL or temp account`)
        }
        continue
      }

      if (disc === SPL_TOKEN_CLOSE_ACCOUNT) {
        if (data.byteLength !== 1 || accounts.length < 3) {
          throw new Error(`Malformed SPL Token CloseAccount instruction in Jupiter ${section}`)
        }
        const accountToClose = accounts[0].address
        const destination = accounts[1].address
        const authority = accounts[2].address
        if (accountToClose !== payerWsolAta && !createdTempTokenAccounts.has(accountToClose)) {
          throw new Error(
            `Disallowed SPL Token CloseAccount on non-wSOL/temp account (${accountToClose}) in Jupiter ${section}`,
          )
        }
        if (destination !== payer) {
          throw new Error(
            `SPL Token CloseAccount destination (${destination}) must be payer (${payer}) in Jupiter ${section}`,
          )
        }
        if (authority !== payer) {
          throw new Error(
            `SPL Token CloseAccount authority (${authority}) must be payer (${payer}) in Jupiter ${section}`,
          )
        }
        continue
      }

      if (
        disc === SPL_TOKEN_INITIALIZE_ACCOUNT ||
        disc === SPL_TOKEN_INITIALIZE_ACCOUNT_2 ||
        disc === SPL_TOKEN_INITIALIZE_ACCOUNT_3
      ) {
        const targetAccount = accounts[0]?.address
        if (!targetAccount || !createdTempTokenAccounts.has(targetAccount)) {
          throw new Error(
            `SPL Token InitializeAccount in Jupiter ${section} is only allowed for payer-created temp accounts`,
          )
        }
        if (disc === SPL_TOKEN_INITIALIZE_ACCOUNT) {
          if (accounts.length < 3 || accounts[2].address !== payer) {
            throw new Error(`SPL Token InitializeAccount owner must be payer (${payer}) in Jupiter ${section}`)
          }
        } else {
          if (data.byteLength !== 33) {
            throw new Error(`Malformed SPL Token InitializeAccount2/3 instruction in Jupiter ${section}`)
          }
          const ownerInData = address(base58Decoder.decode(data.slice(1, 33)))
          if (ownerInData !== payer) {
            throw new Error(`SPL Token InitializeAccount2/3 owner (${ownerInData}) must be payer (${payer})`)
          }
        }
        continue
      }

      const discName = SPL_TOKEN_DISC_NAMES[disc] ?? `discriminator ${disc}`
      throw new Error(`Disallowed SPL Token instruction (${discName}) in Jupiter ${section}`)
    }

    if (programAddress === SYSTEM_PROGRAM_ADDRESS) {
      const data = ix.data
      if (!data || data.byteLength < 4) {
        throw new Error(`Jupiter ${section} System instruction has invalid data`)
      }
      const disc = u32Decoder.decode(data, 0)

      if (disc === SYSTEM_TRANSFER) {
        if (data.byteLength !== 12 || accounts.length < 2) {
          throw new Error(`Malformed System Transfer instruction in Jupiter ${section}`)
        }
        const from = accounts[0].address
        const to = accounts[1].address
        if (from !== payer) {
          throw new Error(`System Transfer source (${from}) must be payer (${payer}) in Jupiter ${section}`)
        }
        const allowedDest =
          to === payer || (to === payerWsolAta && inputMint === WSOL_MINT) || createdTempTokenAccounts.has(to)
        if (!allowedDest) {
          throw new Error(`Disallowed System Transfer to non-payer address (${to}) in Jupiter ${section}`)
        }
        continue
      }

      if (disc === SYSTEM_CREATE_ACCOUNT_WITH_SEED) {
        if (accounts.length < 3) {
          throw new Error(`Malformed System CreateAccountWithSeed instruction in Jupiter ${section}`)
        }
        const from = accounts[0].address
        const newAccount = accounts[1].address
        const base = accounts[2].address
        const parsed = parseSystemCreateAccountWithSeedOwner(data)
        if (!parsed || from !== payer || base !== payer || parsed.base !== payer) {
          throw new Error(
            `System CreateAccountWithSeed in Jupiter ${section} must be funded and based on payer (${payer})`,
          )
        }
        if (parsed.owner !== TOKEN_PROGRAM_ADDRESS) {
          throw new Error(
            `System CreateAccountWithSeed owner (${parsed.owner}) must be classic SPL Token program in Jupiter ${section}`,
          )
        }
        createdTempTokenAccounts.add(newAccount)
        continue
      }

      throw new Error(`Disallowed System Program instruction (discriminator ${disc}) in Jupiter ${section}`)
    }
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

/**
 * Returns a copy of `lookupTables` where every address in `excludedAddresses` is replaced by an
 * empty-string sentinel at the exact same array slot.
 *
 * Why replace in place instead of filtering: Solana v0 `addressTableLookups` encode 0-based array
 * indices into the on-chain lookup table. Filtering would shift every subsequent address's index
 * and corrupt the compiled transaction on-chain. Replacing with `''` keeps every non-excluded
 * address at its exact on-chain index while ensuring `compressTransactionMessageUsingAddressLookupTables`
 * never matches or compresses any excluded address into an ALT.
 */
export function excludeAddressesFromLookupTables(
  lookupTables: AddressesByLookupTableAddress,
  excludedAddresses: ReadonlySet<Address>,
): AddressesByLookupTableAddress {
  if (excludedAddresses.size === 0) {
    return lookupTables
  }

  const sanitized: Record<Address, Address[]> = {}
  for (const [tableKey, addresses] of Object.entries(lookupTables)) {
    sanitized[tableKey as Address] = addresses.map((entry) => (excludedAddresses.has(entry) ? ('' as Address) : entry))
  }
  return sanitized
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
