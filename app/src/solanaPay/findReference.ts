/**
 * Request money: find the payment for a Solana Pay `reference` and check it
 * (docs/TECHNICAL.md "Ekranlar" → Para iste). Mirrors the Solana Pay spec's
 * `findReference` + `validateTransfer`, through the proxy's RPC.
 */
import type { ProxyClient } from '@/src/api/proxyClient'
import { extractActualBalanceDeltasFromTransaction, formatBaseUnitsDecimal } from '@/src/payment/balanceMath'
import { USDC_DECIMALS } from '@/src/payment/types'
import { assertValidTransferAmount, parseDecimalToBaseUnits } from '@/src/payment/validation'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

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

/** Checks one landed transaction against the request. */
export function validateTransfer(
  tx: unknown,
  expected: ExpectedTransfer,
  signature: string,
  blockTime: number | null = null,
): ReferenceCheck {
  const meta = (tx as { meta?: { err?: unknown } } | null)?.meta
  const mint = expected.splToken ?? USDC_MAINNET_MINT
  const wanted = parseDecimalToBaseUnits(expected.amount, USDC_DECIMALS)
  assertValidTransferAmount(wanted)
  if (!meta || meta.err) return { status: 'mismatch', signature, receivedUsdc: '0.00' }

  const { actualChangeBaseUnits } = extractActualBalanceDeltasFromTransaction({
    outputMint: mint,
    payer: expected.recipient,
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
 * request. One RPC call while nothing has arrived; never cached (CLAUDE.md).
 */
export async function findReference(client: ProxyClient, expected: ExpectedTransfer): Promise<ReferenceCheck> {
  assertValidTransferAmount(parseDecimalToBaseUnits(expected.amount, USDC_DECIMALS))
  const sigs = await client.rpc<SignatureInfo[] | null>('getSignaturesForAddress', [
    expected.reference,
    { commitment: 'confirmed', limit: 10 },
  ])
  if (!Array.isArray(sigs) || sigs.length === 0) return { status: 'waiting' }

  let mismatch: ReferenceCheck | null = null
  // Oldest first: the payer's first attempt is the one that counts.
  for (const info of [...sigs].reverse()) {
    if (info.err) continue
    const tx = await client.rpc('getTransaction', [
      info.signature,
      { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
    ])
    if (!tx) continue
    const check = validateTransfer(tx, expected, info.signature, info.blockTime ?? null)
    if (check.status === 'paid') return check
    mismatch ??= check
  }
  return mismatch ?? { status: 'waiting' }
}
