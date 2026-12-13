/**
 * Request money: find the payment for a Solana Pay `reference` and check it
 * (docs/TECHNICAL.md "Ekranlar" → Para iste). Mirrors the Solana Pay spec's
 * `findReference` + `validateTransfer`, through the proxy's RPC.
 */
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import type { ProxyClient } from '@/src/api/proxyClient'
import {
  extractActualBalanceDeltasFromTransaction,
  extractTransactionAccountKeys,
  formatBaseUnitsDecimal,
} from '@/src/payment/balanceMath'
import { USDC_DECIMALS } from '@/src/payment/types'
import { assertValidAddress, assertValidTransferAmount, parseDecimalToBaseUnits } from '@/src/payment/validation'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

/** Signatures fetched per `getSignaturesForAddress` page. */
export const SIGNATURES_PAGE_LIMIT = 10

/** Maximum backwards pages scanned so spam transactions cannot hide a legitimate payment. */
export const MAX_SIGNATURE_PAGES = 5

export interface ExpectedTransfer {
  /** The wallet that should receive the USDC. */
  recipient: string
  /** The requested USDC amount, as in the QR (e.g. "4.90"). */
  amount: string
  reference: string
  splToken?: string
}

export type ReferenceCheck =
  /** No transaction mentions the reference yet. */
  | { status: 'waiting' }
  /** A transaction with the reference landed and paid the recipient at least the amount. */
  | {
      status: 'paid'
      signature: string
      /** The fee payer, shown as "From". */
      sender: string | null
      receivedBaseUnits: bigint
      receivedUsdc: string
      blockTime: number | null
    }
  /** A transaction with the reference landed but did not pay the full amount. */
  | { status: 'mismatch'; signature: string; receivedUsdc: string }

interface SignatureInfo {
  signature: string
  err: unknown
  blockTime?: number | null
}

function feePayer(tx: unknown): string | null {
  const keys = (tx as { transaction?: { message?: { accountKeys?: unknown[] } } })?.transaction?.message?.accountKeys
  const first = Array.isArray(keys) ? keys[0] : null
  if (typeof first === 'string') return first
  if (first && typeof first === 'object' && typeof (first as { pubkey?: unknown }).pubkey === 'string') {
    return (first as { pubkey: string }).pubkey
  }
  return null
}

/**
 * Checks one landed transaction against the request:
 * - Transaction succeeded (`meta.err === null`)
 * - Reference key appears in the transaction's account keys (static or v0 loaded addresses)
 * - Only the recipient's derived USDC ATA is counted for the received balance delta (`>= amount`)
 */
export async function validateTransfer(
  tx: unknown,
  expected: ExpectedTransfer,
  signature: string,
  blockTime: number | null = null,
): Promise<ReferenceCheck> {
  const recipient = assertValidAddress(expected.recipient, 'expected.recipient')
  const reference = assertValidAddress(expected.reference, 'expected.reference')
  const mint = assertValidAddress(expected.splToken ?? USDC_MAINNET_MINT, 'expected.splToken')
  const wanted = parseDecimalToBaseUnits(expected.amount, USDC_DECIMALS)
  assertValidTransferAmount(wanted)

  const meta = (tx as { meta?: { err?: unknown } } | null)?.meta
  if (!meta || meta.err) return { status: 'mismatch', signature, receivedUsdc: '0.00' }

  const accountKeys = extractTransactionAccountKeys(tx)
  if (!accountKeys.includes(reference)) {
    return { status: 'mismatch', signature, receivedUsdc: '0.00' }
  }

  const [recipientAta] = await findAssociatedTokenPda({
    mint,
    owner: recipient,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })

  const { actualChangeBaseUnits } = extractActualBalanceDeltasFromTransaction({
    outputMint: mint,
    outputTokenAccount: recipientAta,
    payer: recipient,
    transaction: tx,
  })
  const received = actualChangeBaseUnits ?? 0n
  const receivedUsdc = formatBaseUnitsDecimal(received, USDC_DECIMALS, { minFractionDigits: 2 })
  if (received < wanted) return { status: 'mismatch', signature, receivedUsdc }
  return {
    status: 'paid',
    signature,
    sender: feePayer(tx),
    receivedBaseUnits: received,
    receivedUsdc,
    blockTime: blockTime ?? (tx as { blockTime?: number | null }).blockTime ?? null,
  }
}

/**
 * Looks for transactions that mention the reference and returns the first that pays the
 * request. Paginates `getSignaturesForAddress` backwards (`before`) up to 5 pages of 10 so
 * spam transactions cannot hide a real payment. One RPC call while nothing has arrived;
 * never cached (CLAUDE.md).
 */
export async function findReference(client: ProxyClient, expected: ExpectedTransfer): Promise<ReferenceCheck> {
  assertValidAddress(expected.recipient, 'expected.recipient')
  assertValidAddress(expected.reference, 'expected.reference')
  assertValidAddress(expected.splToken ?? USDC_MAINNET_MINT, 'expected.splToken')
  assertValidTransferAmount(parseDecimalToBaseUnits(expected.amount, USDC_DECIMALS))

  let before: string | undefined
  let mismatch: ReferenceCheck | null = null
  const seenSignatures = new Set<string>()

  for (let page = 0; page < MAX_SIGNATURE_PAGES; page++) {
    const queryOptions: { commitment: 'confirmed'; limit: number; before?: string } = {
      commitment: 'confirmed',
      limit: SIGNATURES_PAGE_LIMIT,
      ...(before ? { before } : {}),
    }
    const sigs = await client.rpc<SignatureInfo[] | null>('getSignaturesForAddress', [expected.reference, queryOptions])
    if (!Array.isArray(sigs) || sigs.length === 0) break

    // Oldest first within each page: the payer's first attempt is the one that counts.
    for (const info of [...sigs].reverse()) {
      if (!info?.signature || seenSignatures.has(info.signature)) continue
      seenSignatures.add(info.signature)
      if (info.err) continue
      const tx = await client.rpc('getTransaction', [
        info.signature,
        { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
      ])
      if (!tx) continue
      const check = await validateTransfer(tx, expected, info.signature, info.blockTime ?? null)
      if (check.status === 'paid') return check
      mismatch ??= check
    }

    if (sigs.length < SIGNATURES_PAGE_LIMIT) break
    const oldestSig = sigs[sigs.length - 1]?.signature
    if (!oldestSig || oldestSig === before) break
    before = oldestSig
  }

  return mismatch ?? { status: 'waiting' }
}
