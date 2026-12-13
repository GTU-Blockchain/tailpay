import {
  AccountRole,
  address,
  type Address,
  decompileTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  verifySignature,
} from '@solana/kit'
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  CREATE_ASSOCIATED_TOKEN_IDEMPOTENT_DISCRIMINATOR,
  findAssociatedTokenPda,
  parseCreateAssociatedTokenIdempotentInstruction,
  parseTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
  TRANSFER_CHECKED_DISCRIMINATOR,
} from '@solana-program/token'
import { CompiledAtomicPayTx, USDC_DECIMALS } from '@/src/payment/types'
import {
  ALLOWED_SWAP_PROGRAM_ADDRESSES,
  assertValidAddress,
  assertValidComputeBudgetInstruction,
  convertLookupTables,
  SYSTEM_PROGRAM_ADDRESS,
  validateJupiterInstructions,
} from '@/src/payment/validation'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const base64Encoder = getBase64Encoder()
const transactionDecoder = getTransactionDecoder()
const compiledMessageDecoder = getCompiledTransactionMessageDecoder()

export interface ExpectedAtomicPayTx {
  payer: Address
  recipient: Address
  transferAmountBaseUnits: bigint
  references: Address[]
  outputMint?: Address
}

export interface VerifiedCompiledAtomicPayTx {
  wireBytes: Uint8Array
  messageBytes: Uint8Array
}

export interface VerifiedSignedAtomicPayTx {
  signedTransactionBase64: string
  signatureBase58: string
}

export interface VerifiedSignedTwoTxFallback {
  swap: VerifiedSignedAtomicPayTx
  transfer: VerifiedSignedAtomicPayTx
}

function formatErrorValue(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * Validates a Solana `simulateTransaction` RPC result (as returned by `ProxyClient.rpc`)
 * and throws a clear error when JSON-RPC returned an error, the response shape is invalid,
 * or `value.err` is non-null.
 */
export function assertSimulationSucceeded(simulationResult: unknown, stage = 'Transaction simulation'): void {
  if (!simulationResult || typeof simulationResult !== 'object') {
    throw new Error(`${stage} failed: empty or invalid RPC response`)
  }

  if ('error' in simulationResult && (simulationResult as { error?: unknown }).error != null) {
    const rpcErr = (simulationResult as { error: unknown }).error
    const message =
      typeof rpcErr === 'object' && rpcErr !== null && 'message' in rpcErr
        ? String((rpcErr as { message?: unknown }).message)
        : formatErrorValue(rpcErr)
    throw new Error(`${stage} RPC error: ${message}`)
  }

  const value = (simulationResult as { value?: unknown }).value
  if (!value || typeof value !== 'object') {
    throw new Error(`${stage} failed: response is missing simulation value`)
  }

  if (!('err' in value)) {
    throw new Error(`${stage} failed: simulation response is missing err field`)
  }

  const simErr = (value as { err: unknown }).err
  if (simErr !== null) {
    const logs = (value as { logs?: unknown }).logs
    const lastLog =
      Array.isArray(logs) && logs.length > 0 && typeof logs[logs.length - 1] === 'string'
        ? ` (${logs[logs.length - 1]})`
        : ''
    throw new Error(`${stage} failed: ${formatErrorValue(simErr)}${lastLog}`)
  }
}

/**
 * Detects whether a `simulateTransaction` failure on Transaction B (Transfer) in simulate-only
 * mode is strictly an expected insufficient-funds / missing-source-account error caused by
 * Transaction A (Swap) not having been broadcast on-chain.
 */
export function isExpectedSimulateOnlyTransferInsufficientFunds(simulationResult: unknown): boolean {
  if (!simulationResult || typeof simulationResult !== 'object') {
    return false
  }
  if ('error' in simulationResult && (simulationResult as { error?: unknown }).error != null) {
    return false
  }
  const value = (simulationResult as { value?: unknown }).value
  if (!value || typeof value !== 'object' || !('err' in value)) {
    return false
  }
  const simErr = (value as { err: unknown }).err
  if (simErr === null) {
    return false
  }

  const errText = formatErrorValue(simErr).toLowerCase()
  const logs = (value as { logs?: unknown }).logs
  const logsText = Array.isArray(logs)
    ? logs
        .filter((line): line is string => typeof line === 'string')
        .join('\n')
        .toLowerCase()
    : ''

  if (
    errText.includes('insufficientfunds') ||
    errText.includes('accountnotfound') ||
    errText.includes('uninitializedaccount') ||
    errText.includes('invalidaccountdata') ||
    logsText.includes('insufficient funds') ||
    logsText.includes('account not found')
  ) {
    return true
  }

  // SPL Token Program error code 1 = InsufficientFunds ({ InstructionError: [idx, { Custom: 1 }] }).
  if (typeof simErr === 'object' && simErr !== null && 'InstructionError' in simErr) {
    const ixErr = (simErr as { InstructionError?: unknown }).InstructionError
    if (Array.isArray(ixErr) && ixErr.length === 2) {
      const detail = ixErr[1]
      if (typeof detail === 'object' && detail !== null && (detail as { Custom?: unknown }).Custom === 1) {
        return true
      }
      if (detail === 'InvalidAccountData' || detail === 'UninitializedAccount' || detail === 'InsufficientFunds') {
        return true
      }
    }
  }

  return false
}

type CompiledV0Message = Extract<ReturnType<typeof compiledMessageDecoder.decode>, { version: 0 }>

function decodeAndVerifyV0Header(
  tx: CompiledAtomicPayTx,
  payer: Address,
  useLookupTables: boolean,
): {
  wireBytes: Uint8Array
  messageBytes: Uint8Array
  compiledMsg: CompiledV0Message
  decompiled: Extract<ReturnType<typeof decompileTransactionMessage>, { version: 0 }>
} {
  const wireBytes = new Uint8Array(base64Encoder.encode(tx.serializedBase64))
  if (wireBytes.byteLength !== tx.byteLength) {
    throw new Error(
      `Compiled transaction byteLength mismatch: header says ${tx.byteLength} bytes, decoded ${wireBytes.byteLength} bytes`,
    )
  }

  const decodedTx = transactionDecoder.decode(wireBytes)
  const requiredSigners = Object.keys(decodedTx.signatures)
  if (requiredSigners.length !== 1 || requiredSigners[0] !== payer) {
    throw new Error(`Transaction must require only payer (${payer}) as signer, got [${requiredSigners.join(', ')}]`)
  }

  const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)
  if (compiledMsg.version !== 0) {
    throw new Error(`Expected a v0 transaction message, got version ${String(compiledMsg.version)}`)
  }
  if (compiledMsg.staticAccounts[0] !== payer) {
    throw new Error(`Transaction fee payer (${compiledMsg.staticAccounts[0]}) does not match wallet (${payer})`)
  }
  if (compiledMsg.header.numSignerAccounts !== 1 || compiledMsg.header.numReadonlySignerAccounts !== 0) {
    throw new Error(
      `Transaction header must have exactly 1 writable signer, got ${compiledMsg.header.numSignerAccounts} total / ${compiledMsg.header.numReadonlySignerAccounts} readonly`,
    )
  }

  const lookupTables = useLookupTables ? convertLookupTables(tx.quote.jupBuild.addressesByLookupTableAddress) : {}
  const decompiled = decompileTransactionMessage(
    compiledMsg,
    useLookupTables ? { addressesByLookupTableAddress: lookupTables } : undefined,
  )
  if (decompiled.version !== 0) {
    throw new Error(`Expected a v0 decompiled transaction message, got version ${String(decompiled.version)}`)
  }

  return {
    compiledMsg,
    decompiled,
    messageBytes: new Uint8Array(decodedTx.messageBytes),
    wireBytes,
  }
}

function assertCompiledInstructionUsesOnlyStaticAccounts(
  compiledMsg: CompiledV0Message,
  instructionIndex: number,
  expectedProgram: Address,
  expectedAccounts: readonly Address[],
  label: string,
): void {
  const compiledIx = compiledMsg.instructions[instructionIndex]
  if (!compiledIx) {
    throw new Error(`Missing compiled instruction[${instructionIndex}] for ${label}`)
  }

  const staticAccounts = compiledMsg.staticAccounts
  const staticCount = staticAccounts.length

  if (compiledIx.programAddressIndex >= staticCount) {
    throw new Error(`${label} program must be a static account (not ALT-loaded)`)
  }
  if (staticAccounts[compiledIx.programAddressIndex] !== expectedProgram) {
    throw new Error(
      `${label} static program (${staticAccounts[compiledIx.programAddressIndex]}) does not match expected (${expectedProgram})`,
    )
  }

  const accountIndices = compiledIx.accountIndices ?? []
  if (accountIndices.length !== expectedAccounts.length) {
    throw new Error(
      `${label} account count (${accountIndices.length}) does not match expected (${expectedAccounts.length})`,
    )
  }

  for (let i = 0; i < accountIndices.length; i++) {
    const accIdx = accountIndices[i]
    if (accIdx >= staticCount) {
      throw new Error(
        `${label} account[${i}] is ALT-loaded (index ${accIdx} >= ${staticCount} static accounts); all payment accounts must be static`,
      )
    }
    const staticAddr = staticAccounts[accIdx]
    if (staticAddr !== expectedAccounts[i]) {
      throw new Error(`${label} static account[${i}] (${staticAddr}) does not match expected (${expectedAccounts[i]})`)
    }
  }
}

async function verifyTransferInstructionsInMessage(
  decompiled: Extract<ReturnType<typeof decompileTransactionMessage>, { version: 0 }>,
  compiledMsg: CompiledV0Message,
  expected: ExpectedAtomicPayTx,
): Promise<{ createAtaIndex: number; transferIndex: number }> {
  const expectedMint = expected.outputMint ?? address(USDC_MAINNET_MINT)
  if (expectedMint !== USDC_MAINNET_MINT) {
    throw new Error(`Expected output mint must be mainnet USDC (${USDC_MAINNET_MINT}), got ${expectedMint}`)
  }

  const [[expectedPayerAta], [expectedRecipientAta]] = await Promise.all([
    findAssociatedTokenPda({
      mint: expectedMint,
      owner: expected.payer,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    findAssociatedTokenPda({
      mint: expectedMint,
      owner: expected.recipient,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
  ])

  const transferIndices: number[] = []
  for (let i = 0; i < decompiled.instructions.length; i++) {
    const ix = decompiled.instructions[i]
    if (ix.programAddress === TOKEN_PROGRAM_ADDRESS && ix.data?.[0] === TRANSFER_CHECKED_DISCRIMINATOR) {
      transferIndices.push(i)
    }
  }

  if (transferIndices.length !== 1) {
    throw new Error(`Expected exactly 1 SPL Token transferChecked instruction, found ${transferIndices.length}`)
  }

  const transferIndex = transferIndices[0]
  if (transferIndex === 0) {
    throw new Error('Missing recipient USDC ATA creation instruction before transferChecked')
  }

  const createAtaIx = decompiled.instructions[transferIndex - 1]
  if (
    createAtaIx.programAddress !== ASSOCIATED_TOKEN_PROGRAM_ADDRESS ||
    createAtaIx.data?.[0] !== CREATE_ASSOCIATED_TOKEN_IDEMPOTENT_DISCRIMINATOR
  ) {
    throw new Error('Instruction immediately before transferChecked must be CreateAssociatedTokenIdempotent')
  }

  const parsedCreateAta = parseCreateAssociatedTokenIdempotentInstruction(
    createAtaIx as Parameters<typeof parseCreateAssociatedTokenIdempotentInstruction>[0],
  )
  if (
    parsedCreateAta.accounts.payer.address !== expected.payer ||
    parsedCreateAta.accounts.ata.address !== expectedRecipientAta ||
    parsedCreateAta.accounts.owner.address !== expected.recipient ||
    parsedCreateAta.accounts.mint.address !== expectedMint ||
    parsedCreateAta.accounts.tokenProgram.address !== TOKEN_PROGRAM_ADDRESS
  ) {
    throw new Error('Recipient USDC ATA creation instruction does not match payment request')
  }

  const transferIx = decompiled.instructions[transferIndex]
  const parsedTransfer = parseTransferCheckedInstruction(
    transferIx as Parameters<typeof parseTransferCheckedInstruction>[0],
  )

  if (parsedTransfer.accounts.source.address !== expectedPayerAta) {
    throw new Error(
      `Transfer source ATA (${parsedTransfer.accounts.source.address}) does not match payer USDC ATA (${expectedPayerAta})`,
    )
  }
  if (parsedTransfer.accounts.mint.address !== expectedMint) {
    throw new Error(
      `Transfer mint (${parsedTransfer.accounts.mint.address}) does not match mainnet USDC (${expectedMint})`,
    )
  }
  if (parsedTransfer.accounts.destination.address !== expectedRecipientAta) {
    throw new Error(
      `Transfer destination ATA (${parsedTransfer.accounts.destination.address}) does not match recipient USDC ATA (${expectedRecipientAta})`,
    )
  }
  if (parsedTransfer.accounts.authority.address !== expected.payer) {
    throw new Error(
      `Transfer authority (${parsedTransfer.accounts.authority.address}) does not match payer (${expected.payer})`,
    )
  }
  if (parsedTransfer.data.amount !== expected.transferAmountBaseUnits) {
    throw new Error(
      `Transfer amount (${parsedTransfer.data.amount.toString()}) does not match expected amount (${expected.transferAmountBaseUnits.toString()})`,
    )
  }
  if (parsedTransfer.data.decimals !== USDC_DECIMALS) {
    throw new Error(`Transfer decimals (${parsedTransfer.data.decimals}) does not match USDC (${USDC_DECIMALS})`)
  }

  const transferAccounts = transferIx.accounts ?? []
  const trailingRefs = transferAccounts.slice(4)
  if (trailingRefs.length !== expected.references.length) {
    throw new Error(
      `Transfer reference count (${trailingRefs.length}) does not match request (${expected.references.length})`,
    )
  }
  for (let i = 0; i < expected.references.length; i++) {
    const actualRef = trailingRefs[i]
    if (actualRef.address !== expected.references[i]) {
      throw new Error(
        `Transfer reference[${i}] (${actualRef.address}) does not match request (${expected.references[i]})`,
      )
    }
    if (actualRef.role !== AccountRole.READONLY) {
      throw new Error(`Transfer reference[${i}] (${actualRef.address}) must be read-only non-signer`)
    }
  }

  // Anti-ALT-spoofing: assert directly on the raw compiled message that EVERY account of our
  // CreateAssociatedTokenIdempotent and transferChecked instructions (including all references)
  // resolves from `compiledMsg.staticAccounts` rather than an untrusted Address Lookup Table.
  const createAtaIndex = transferIndex - 1
  assertCompiledInstructionUsesOnlyStaticAccounts(
    compiledMsg,
    createAtaIndex,
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    [
      expected.payer,
      expectedRecipientAta,
      expected.recipient,
      expectedMint,
      SYSTEM_PROGRAM_ADDRESS,
      TOKEN_PROGRAM_ADDRESS,
    ],
    'Recipient USDC ATA creation',
  )
  assertCompiledInstructionUsesOnlyStaticAccounts(
    compiledMsg,
    transferIndex,
    TOKEN_PROGRAM_ADDRESS,
    [expectedPayerAta, expectedMint, expectedRecipientAta, expected.payer, ...expected.references],
    'USDC transferChecked',
  )

  return { createAtaIndex, transferIndex }
}

/**
 * Decodes a compiled unsigned v0 atomic transaction right before signing and verifies that its
 * fee payer, sole signer, recipient USDC ATA, mint, decimals, exact amount, ordered
 * read-only non-signer references, and EVERY Jupiter instruction match the security allowlist.
 */
export async function verifyCompiledAtomicPayTx(
  tx: CompiledAtomicPayTx,
  expected: ExpectedAtomicPayTx,
): Promise<VerifiedCompiledAtomicPayTx> {
  const { compiledMsg, decompiled, messageBytes, wireBytes } = decodeAndVerifyV0Header(tx, expected.payer, true)
  const { createAtaIndex, transferIndex } = await verifyTransferInstructionsInMessage(decompiled, compiledMsg, expected)

  const jupEntries = decompiled.instructions.flatMap((ix, idx) =>
    idx === createAtaIndex || idx === transferIndex ? [] : [{ ix, section: `compiled[${idx}]` }],
  )
  const hasSwapBeforeTransfer = decompiled.instructions.some(
    (ix, idx) => idx < createAtaIndex && ALLOWED_SWAP_PROGRAM_ADDRESSES.has(ix.programAddress),
  )
  if (!hasSwapBeforeTransfer) {
    throw new Error('Atomic payment transaction is missing an allowlisted Jupiter swap instruction before transfer')
  }

  const inputMint = assertValidAddress(tx.quote.inputMint, 'tx.quote.inputMint')
  await validateJupiterInstructions({
    allowSwapProgramInAnySection: true,
    inputMint,
    instructions: jupEntries,
    payer: expected.payer,
  })

  return { messageBytes, wireBytes }
}

/**
 * Decodes and verifies Transaction A (swap-only) in the two-transaction fallback / split payment
 * right before signing: fee payer, sole signer, v0 message, allowlisted Jupiter swap program
 * (never trusting `jupBuild.swapInstruction.programId`), all instructions validated against the
 * allowlist, and no SPL transferChecked.
 */
export async function verifyCompiledSwapOnlyTx(
  tx: CompiledAtomicPayTx,
  expected: { payer: Address; swapProgramAddress?: Address },
): Promise<VerifiedCompiledAtomicPayTx> {
  const { decompiled, messageBytes, wireBytes } = decodeAndVerifyV0Header(tx, expected.payer, true)

  if (expected.swapProgramAddress !== undefined && !ALLOWED_SWAP_PROGRAM_ADDRESSES.has(expected.swapProgramAddress)) {
    throw new Error(`Expected swap program (${expected.swapProgramAddress}) is not in the swap program allowlist`)
  }
  const jupSwapProgram = assertValidAddress(
    tx.quote.jupBuild.swapInstruction.programId,
    'jupBuild.swapInstruction.programId',
  )
  if (!ALLOWED_SWAP_PROGRAM_ADDRESSES.has(jupSwapProgram)) {
    throw new Error(`Jupiter swap program (${jupSwapProgram}) is not in the swap program allowlist`)
  }

  const hasSwapIx = decompiled.instructions.some((ix) =>
    expected.swapProgramAddress !== undefined
      ? ix.programAddress === expected.swapProgramAddress
      : ALLOWED_SWAP_PROGRAM_ADDRESSES.has(ix.programAddress),
  )
  if (!hasSwapIx) {
    throw new Error(
      `Swap transaction is missing an allowlisted Jupiter swap instruction (${expected.swapProgramAddress ?? jupSwapProgram})`,
    )
  }

  const hasTransferChecked = decompiled.instructions.some(
    (ix) => ix.programAddress === TOKEN_PROGRAM_ADDRESS && ix.data?.[0] === TRANSFER_CHECKED_DISCRIMINATOR,
  )
  if (hasTransferChecked) {
    throw new Error('Swap-only transaction must not include an SPL Token transferChecked instruction')
  }

  const inputMint = assertValidAddress(tx.quote.inputMint, 'tx.quote.inputMint')
  await validateJupiterInstructions({
    allowSwapProgramInAnySection: true,
    inputMint,
    instructions: decompiled.instructions.map((ix, idx) => ({ ix, section: `compiled[${idx}]` })),
    payer: expected.payer,
  })

  return { messageBytes, wireBytes }
}

function verifyTransferOnlyExtraInstructions(
  decompiled: Extract<ReturnType<typeof decompileTransactionMessage>, { version: 0 }>,
  createAtaIndex: number,
  transferIndex: number,
): void {
  for (let idx = 0; idx < decompiled.instructions.length; idx++) {
    if (idx === createAtaIndex || idx === transferIndex) continue
    assertValidComputeBudgetInstruction(decompiled.instructions[idx], `Transfer-only instruction[${idx}]`)
  }
}

/**
 * Verifies a payment made straight from the payer's USDC (no swap) right before signing: fee payer,
 * sole signer, idempotent recipient USDC ATA creation, exact transferChecked, ordered references,
 * and only valid ComputeBudget extra instructions.
 */
export async function verifyCompiledDirectUsdcTx(
  tx: Pick<CompiledAtomicPayTx, 'serializedBase64' | 'byteLength'>,
  expected: ExpectedAtomicPayTx,
): Promise<VerifiedCompiledAtomicPayTx> {
  // Without lookup tables the header check never reads a quote, and this transaction has none.
  const { compiledMsg, decompiled, messageBytes, wireBytes } = decodeAndVerifyV0Header(
    tx as CompiledAtomicPayTx,
    expected.payer,
    false,
  )
  const { createAtaIndex, transferIndex } = await verifyTransferInstructionsInMessage(decompiled, compiledMsg, expected)
  verifyTransferOnlyExtraInstructions(decompiled, createAtaIndex, transferIndex)
  return { messageBytes, wireBytes }
}

/**
 * Decodes and verifies Transaction B (transfer-only) in the two-transaction fallback right before signing:
 * fee payer, sole signer, idempotent recipient USDC ATA creation, exact transferChecked, ordered references,
 * and only valid ComputeBudget extra instructions.
 */
export async function verifyCompiledTransferOnlyTx(
  tx: CompiledAtomicPayTx,
  expected: ExpectedAtomicPayTx,
): Promise<VerifiedCompiledAtomicPayTx> {
  const { compiledMsg, decompiled, messageBytes, wireBytes } = decodeAndVerifyV0Header(tx, expected.payer, false)
  const { createAtaIndex, transferIndex } = await verifyTransferInstructionsInMessage(decompiled, compiledMsg, expected)
  verifyTransferOnlyExtraInstructions(decompiled, createAtaIndex, transferIndex)
  return { messageBytes, wireBytes }
}

/** Lighthouse assertion program that Phantom appends as transaction guards. */
export const LIGHTHOUSE_PROGRAM_ADDRESS = address('L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95')

/** Maximum number of guard instructions a wallet may append. */
const MAX_WALLET_GUARD_INSTRUCTIONS = 4

type ResolvedAccount = { key: string; signer: boolean; writable: boolean }

function resolveCompiledAccount(msg: CompiledV0Message, index: number): ResolvedAccount {
  const statics = msg.staticAccounts
  const { numSignerAccounts, numReadonlySignerAccounts, numReadonlyNonSignerAccounts } = msg.header
  if (index < statics.length) {
    const signer = index < numSignerAccounts
    const writable = signer
      ? index < numSignerAccounts - numReadonlySignerAccounts
      : index < statics.length - numReadonlyNonSignerAccounts
    return { key: `s:${statics[index]}`, signer, writable }
  }
  let offset = index - statics.length
  const lookups = msg.addressTableLookups ?? []
  for (const lookup of lookups) {
    if (offset < lookup.writableIndexes.length) {
      return { key: `w:${lookup.lookupTableAddress}:${lookup.writableIndexes[offset]}`, signer: false, writable: true }
    }
    offset -= lookup.writableIndexes.length
  }
  for (const lookup of lookups) {
    if (offset < lookup.readonlyIndexes.length) {
      return { key: `r:${lookup.lookupTableAddress}:${lookup.readonlyIndexes[offset]}`, signer: false, writable: false }
    }
    offset -= lookup.readonlyIndexes.length
  }
  throw new Error(`Account index ${index} is out of range in the signed transaction message.`)
}

function decodeV0Message(bytes: ReadonlyUint8ArrayLike, label: string): CompiledV0Message {
  const decoded = compiledMessageDecoder.decode(Uint8Array.from({ length: bytes.byteLength }, (_, i) => bytes[i]))
  if (decoded.version !== 0) {
    throw new Error(`${label} transaction message must be v0.`)
  }
  return decoded as CompiledV0Message
}

function sameBytes(a: ReadonlyUint8ArrayLike | undefined, b: ReadonlyUint8ArrayLike | undefined): boolean {
  const la = a?.byteLength ?? 0
  const lb = b?.byteLength ?? 0
  if (la !== lb) return false
  for (let i = 0; i < la; i++) if (a![i] !== b![i]) return false
  return true
}

/**
 * Verifies the message the wallet signed against the message we built.
 *
 * Byte-identical messages pass. The only modification accepted is the one Phantom makes: appending
 * up to {@link MAX_WALLET_GUARD_INSTRUCTIONS} Lighthouse assertion instructions after all of ours.
 * Everything else must match exactly: fee payer and signers, blockhash, lookup tables, and every
 * original instruction (program, resolved accounts with their signer/writable roles, and data).
 * The only new account the wallet may add is the Lighthouse program itself, and guard instructions
 * may only reference accounts our message already contains. Lighthouse instructions are read-only
 * assertions (Phantom checks the payer's balances with them). They cannot move funds or change
 * what our instructions do. They can only make the transaction fail.
 */
export function assertIdenticalTransactionMessageBytes(
  expectedMessageBytes: ReadonlyUint8ArrayLike,
  signedMessageBytes: ReadonlyUint8ArrayLike,
): void {
  if (sameBytes(expectedMessageBytes, signedMessageBytes)) {
    return
  }

  const modified = (detail: string) =>
    new Error(
      `Wallet modified the transaction message (expected ${expectedMessageBytes.byteLength} bytes, got ${signedMessageBytes.byteLength} bytes): ${detail}.`,
    )

  let expected: CompiledV0Message
  let signed: CompiledV0Message
  try {
    expected = decodeV0Message(expectedMessageBytes, 'Expected')
    signed = decodeV0Message(signedMessageBytes, 'Signed')
  } catch (error) {
    throw modified(error instanceof Error ? error.message : String(error))
  }

  if (
    signed.header.numSignerAccounts !== expected.header.numSignerAccounts ||
    signed.header.numReadonlySignerAccounts !== expected.header.numReadonlySignerAccounts
  ) {
    throw modified('signer set changed')
  }
  for (let i = 0; i < expected.header.numSignerAccounts; i++) {
    if (signed.staticAccounts[i] !== expected.staticAccounts[i]) {
      throw modified('fee payer or signer changed')
    }
  }
  if (signed.lifetimeToken !== expected.lifetimeToken) {
    throw modified('blockhash changed')
  }
  const expectedLookups = JSON.stringify(expected.addressTableLookups ?? [])
  if (JSON.stringify(signed.addressTableLookups ?? []) !== expectedLookups) {
    throw modified('address lookup tables changed')
  }

  const expectedStatics = new Set<string>(expected.staticAccounts)
  const added = signed.staticAccounts.filter((a) => !expectedStatics.has(a))
  if (added.length > 1 || (added.length === 1 && added[0] !== LIGHTHOUSE_PROGRAM_ADDRESS)) {
    throw modified('wallet added unexpected accounts')
  }
  if (signed.staticAccounts.length !== expected.staticAccounts.length + added.length) {
    throw modified('static accounts changed')
  }

  const extra = signed.instructions.length - expected.instructions.length
  if (extra <= 0 || extra > MAX_WALLET_GUARD_INSTRUCTIONS) {
    throw modified('instruction count changed')
  }

  expected.instructions.forEach((ix, i) => {
    const got = signed.instructions[i]
    const expProgram = resolveCompiledAccount(expected, ix.programAddressIndex)
    const gotProgram = resolveCompiledAccount(signed, got.programAddressIndex)
    if (expProgram.key !== gotProgram.key) {
      throw modified(`instruction ${i} program changed`)
    }
    const expAccounts = ix.accountIndices ?? []
    const gotAccounts = got.accountIndices ?? []
    if (expAccounts.length !== gotAccounts.length) {
      throw modified(`instruction ${i} accounts changed`)
    }
    expAccounts.forEach((idx, j) => {
      const a = resolveCompiledAccount(expected, idx)
      const b = resolveCompiledAccount(signed, gotAccounts[j])
      if (a.key !== b.key || a.signer !== b.signer || a.writable !== b.writable) {
        throw modified(`instruction ${i} account ${j} changed`)
      }
    })
    if (!sameBytes(ix.data, got.data)) {
      throw modified(`instruction ${i} data changed`)
    }
  })

  for (let i = expected.instructions.length; i < signed.instructions.length; i++) {
    const guard = signed.instructions[i]
    const program = resolveCompiledAccount(signed, guard.programAddressIndex)
    if (program.key !== `s:${LIGHTHOUSE_PROGRAM_ADDRESS}`) {
      throw modified(`appended instruction ${i} is not a Lighthouse guard`)
    }
    for (const idx of guard.accountIndices ?? []) {
      const account = resolveCompiledAccount(signed, idx)
      if (!account.key.startsWith('s:') || !expectedStatics.has(account.key.slice(2))) {
        throw modified(`appended guard instruction ${i} references an account outside the payment`)
      }
    }
  }
}

type ReadonlyUint8ArrayLike = {
  readonly byteLength: number
  readonly [index: number]: number
}

async function verifySingleSignedPayload(params: {
  expectedMessageBytes: Uint8Array
  label: string
  payer: Address
  signedWireBytes: Uint8Array
}): Promise<VerifiedSignedAtomicPayTx> {
  const { expectedMessageBytes, label, payer, signedWireBytes } = params

  if (!(signedWireBytes instanceof Uint8Array) || signedWireBytes.byteLength === 0) {
    throw new Error(`Wallet returned an empty or malformed signed ${label} transaction.`)
  }

  let decodedSignedTx: ReturnType<typeof transactionDecoder.decode>
  try {
    decodedSignedTx = transactionDecoder.decode(signedWireBytes)
  } catch (error) {
    throw new Error(
      `Failed to decode signed ${label} transaction from wallet: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  assertIdenticalTransactionMessageBytes(expectedMessageBytes, decodedSignedTx.messageBytes)

  const signerKeys = Object.keys(decodedSignedTx.signatures)
  if (signerKeys.length !== 1 || signerKeys[0] !== payer) {
    throw new Error(
      `Signed ${label} transaction must have only payer (${payer}) as signer, got [${signerKeys.join(', ')}].`,
    )
  }

  const signatureBytes = decodedSignedTx.signatures[payer]
  if (!signatureBytes || signatureBytes.byteLength !== 64) {
    throw new Error(`Wallet returned a ${label} transaction without a valid payer signature.`)
  }

  const publicKey = await getPublicKeyFromAddress(payer)
  const valid = await verifySignature(publicKey, signatureBytes, decodedSignedTx.messageBytes)
  if (!valid) {
    throw new Error(`Wallet returned an invalid Ed25519 signature for the ${label} transaction.`)
  }

  return {
    signatureBase58: base58Decoder.decode(signatureBytes),
    signedTransactionBase64: base64Decoder.decode(signedWireBytes),
  }
}

/**
 * Verifies the wallet's `signTransactions` response for a single atomic transaction.
 */
export async function verifySignedAtomicPayTx(params: {
  expectedMessageBytes: Uint8Array
  payer: Address
  signedPayloads: Uint8Array[]
}): Promise<VerifiedSignedAtomicPayTx> {
  const { expectedMessageBytes, payer, signedPayloads } = params

  if (!Array.isArray(signedPayloads) || signedPayloads.length !== 1) {
    throw new Error(
      `Wallet must return exactly 1 signed transaction, got ${Array.isArray(signedPayloads) ? signedPayloads.length : 0}.`,
    )
  }

  return verifySingleSignedPayload({
    expectedMessageBytes,
    label: 'payment',
    payer,
    signedWireBytes: signedPayloads[0],
  })
}

/**
 * Verifies the wallet's single `signTransactions` response for several transactions signed together
 * (a split payment): same count, each message byte-for-byte as sent, each signature valid for payer.
 */
export async function verifySignedTransactions(params: {
  expectedMessageBytes: Uint8Array[]
  payer: Address
  signedPayloads: Uint8Array[]
}): Promise<VerifiedSignedAtomicPayTx[]> {
  const { expectedMessageBytes, payer, signedPayloads } = params
  if (!Array.isArray(signedPayloads) || signedPayloads.length !== expectedMessageBytes.length) {
    throw new Error(
      `Wallet must return exactly ${expectedMessageBytes.length} signed transactions, got ${Array.isArray(signedPayloads) ? signedPayloads.length : 0}.`,
    )
  }
  return Promise.all(
    expectedMessageBytes.map((expected, i) =>
      verifySingleSignedPayload({
        expectedMessageBytes: expected,
        label: `Tx ${i + 1}`,
        payer,
        signedWireBytes: signedPayloads[i],
      }),
    ),
  )
}

/**
 * Verifies the wallet's single `signTransactions([A, B])` response for the two-transaction fallback:
 * count must be 2, both message bytes identical to what we sent, both Ed25519 signatures valid for payer.
 */
export async function verifySignedTwoTxFallback(params: {
  expectedMessageBytesA: Uint8Array
  expectedMessageBytesB: Uint8Array
  payer: Address
  signedPayloads: Uint8Array[]
}): Promise<VerifiedSignedTwoTxFallback> {
  const { expectedMessageBytesA, expectedMessageBytesB, payer, signedPayloads } = params

  if (!Array.isArray(signedPayloads) || signedPayloads.length !== 2) {
    throw new Error(
      `Wallet must return exactly 2 signed transactions for two-tx fallback, got ${Array.isArray(signedPayloads) ? signedPayloads.length : 0}.`,
    )
  }

  const [swap, transfer] = await Promise.all([
    verifySingleSignedPayload({
      expectedMessageBytes: expectedMessageBytesA,
      label: 'swap (Tx 1)',
      payer,
      signedWireBytes: signedPayloads[0],
    }),
    verifySingleSignedPayload({
      expectedMessageBytes: expectedMessageBytesB,
      label: 'transfer (Tx 2)',
      payer,
      signedWireBytes: signedPayloads[1],
    }),
  ])

  return { swap, transfer }
}
