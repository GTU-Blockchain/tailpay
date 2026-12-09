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
import { convertLookupTables } from '@/src/payment/validation'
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
 * Decodes a compiled unsigned v0 transaction right before signing and verifies that its
 * fee payer, sole signer, recipient USDC ATA, mint, decimals, exact amount, and ordered
 * read-only non-signer references match the payment request shown on screen.
 */
export async function verifyCompiledAtomicPayTx(
  tx: CompiledAtomicPayTx,
  expected: ExpectedAtomicPayTx,
): Promise<VerifiedCompiledAtomicPayTx> {
  const expectedMint = expected.outputMint ?? address(USDC_MAINNET_MINT)
  if (expectedMint !== USDC_MAINNET_MINT) {
    throw new Error(`Expected output mint must be mainnet USDC (${USDC_MAINNET_MINT}), got ${expectedMint}`)
  }

  const wireBytes = new Uint8Array(base64Encoder.encode(tx.serializedBase64))
  if (wireBytes.byteLength !== tx.byteLength) {
    throw new Error(
      `Compiled transaction byteLength mismatch: header says ${tx.byteLength} bytes, decoded ${wireBytes.byteLength} bytes`,
    )
  }

  const decodedTx = transactionDecoder.decode(wireBytes)
  const requiredSigners = Object.keys(decodedTx.signatures)
  if (requiredSigners.length !== 1 || requiredSigners[0] !== expected.payer) {
    throw new Error(
      `Transaction must require only payer (${expected.payer}) as signer, got [${requiredSigners.join(', ')}]`,
    )
  }

  const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)
  if (compiledMsg.version !== 0) {
    throw new Error(`Expected a v0 transaction message, got version ${String(compiledMsg.version)}`)
  }
  if (compiledMsg.staticAccounts[0] !== expected.payer) {
    throw new Error(
      `Transaction fee payer (${compiledMsg.staticAccounts[0]}) does not match wallet (${expected.payer})`,
    )
  }
  if (compiledMsg.header.numSignerAccounts !== 1 || compiledMsg.header.numReadonlySignerAccounts !== 0) {
    throw new Error(
      `Transaction header must have exactly 1 writable signer, got ${compiledMsg.header.numSignerAccounts} total / ${compiledMsg.header.numReadonlySignerAccounts} readonly`,
    )
  }

  const lookupTables = convertLookupTables(tx.quote.jupBuild.addressesByLookupTableAddress)
  const decompiled = decompileTransactionMessage(compiledMsg, {
    addressesByLookupTableAddress: lookupTables,
  })
  if (decompiled.version !== 0) {
    throw new Error(`Expected a v0 decompiled transaction message, got version ${String(decompiled.version)}`)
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

  return {
    messageBytes: new Uint8Array(decodedTx.messageBytes),
    wireBytes,
  }
}

/**
 * Verifies that the signed transaction message bytes returned by the wallet are byte-for-byte
 * identical to the compiled message bytes we sent.
 *
 * Isolated in one function because some wallets (e.g. Phantom Lighthouse) may prepend/append
 * guard instructions; we will verify exact device behavior before relaxing this check.
 */
export function assertIdenticalTransactionMessageBytes(
  expectedMessageBytes: ReadonlyUint8ArrayLike,
  signedMessageBytes: ReadonlyUint8ArrayLike,
): void {
  if (expectedMessageBytes.byteLength !== signedMessageBytes.byteLength) {
    throw new Error(
      `Wallet modified the transaction message (expected ${expectedMessageBytes.byteLength} bytes, got ${signedMessageBytes.byteLength} bytes).`,
    )
  }
  for (let i = 0; i < expectedMessageBytes.byteLength; i++) {
    if (expectedMessageBytes[i] !== signedMessageBytes[i]) {
      throw new Error(`Wallet modified the transaction message bytes (first difference at byte ${i}).`)
    }
  }
}

type ReadonlyUint8ArrayLike = {
  readonly byteLength: number
  readonly [index: number]: number
}

/**
 * Verifies the wallet's `signTransactions` response:
 * 1. Exactly one non-empty transaction returned.
 * 2. Transaction message bytes are identical to what we sent.
 * 3. Only the expected payer signature is present and passes Ed25519 verification.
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

  const signedWireBytes = signedPayloads[0]
  if (!(signedWireBytes instanceof Uint8Array) || signedWireBytes.byteLength === 0) {
    throw new Error('Wallet returned an empty or malformed signed transaction.')
  }

  let decodedSignedTx: ReturnType<typeof transactionDecoder.decode>
  try {
    decodedSignedTx = transactionDecoder.decode(signedWireBytes)
  } catch (error) {
    throw new Error(
      `Failed to decode signed transaction from wallet: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  assertIdenticalTransactionMessageBytes(expectedMessageBytes, decodedSignedTx.messageBytes)

  const signerKeys = Object.keys(decodedSignedTx.signatures)
  if (signerKeys.length !== 1 || signerKeys[0] !== payer) {
    throw new Error(`Signed transaction must have only payer (${payer}) as signer, got [${signerKeys.join(', ')}].`)
  }

  const signatureBytes = decodedSignedTx.signatures[payer]
  if (!signatureBytes || signatureBytes.byteLength !== 64) {
    throw new Error('Wallet returned a transaction without a valid payer signature.')
  }

  const publicKey = await getPublicKeyFromAddress(payer)
  const valid = await verifySignature(publicKey, signatureBytes, decodedSignedTx.messageBytes)
  if (!valid) {
    throw new Error('Wallet returned an invalid Ed25519 signature for this transaction.')
  }

  return {
    signatureBase58: base58Decoder.decode(signatureBytes),
    signedTransactionBase64: base64Decoder.decode(signedWireBytes),
  }
}
