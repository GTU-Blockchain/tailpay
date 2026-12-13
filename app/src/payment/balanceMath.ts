import { USDC_DECIMALS } from '@/src/payment/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

interface RpcTokenBalanceEntry {
  accountIndex?: number
  mint?: string
  owner?: string
  uiTokenAmount?: {
    amount?: string
    decimals?: number
  }
}

interface RpcLoadedAddresses {
  writable?: unknown
  readonly?: unknown
}

interface RpcTransactionResponse {
  meta?: {
    preTokenBalances?: RpcTokenBalanceEntry[] | null
    postTokenBalances?: RpcTokenBalanceEntry[] | null
    loadedAddresses?: RpcLoadedAddresses | null
  } | null
  transaction?: {
    message?: {
      accountKeys?: unknown[]
    } | null
  } | null
}

/**
 * Extracts all account public keys referenced by a `getTransaction` RPC response in Solana v0
 * index order: static `message.accountKeys`, followed by `meta.loadedAddresses.writable` and
 * `meta.loadedAddresses.readonly`. Supports both `json` (string) and `jsonParsed` (`{ pubkey }`)
 * static key formats.
 */
export function extractTransactionAccountKeys(transaction: unknown): string[] {
  if (!transaction || typeof transaction !== 'object') {
    return []
  }

  const txObj = transaction as RpcTransactionResponse
  const keys: string[] = []
  const rawStatic = txObj.transaction?.message?.accountKeys
  if (Array.isArray(rawStatic)) {
    for (const entry of rawStatic) {
      if (typeof entry === 'string') {
        keys.push(entry)
      } else if (entry && typeof entry === 'object' && typeof (entry as { pubkey?: unknown }).pubkey === 'string') {
        keys.push((entry as { pubkey: string }).pubkey)
      }
    }
  }

  const loaded = txObj.meta?.loadedAddresses
  if (loaded && typeof loaded === 'object') {
    if (Array.isArray(loaded.writable)) {
      for (const key of loaded.writable) {
        if (typeof key === 'string') keys.push(key)
      }
    }
    if (Array.isArray(loaded.readonly)) {
      for (const key of loaded.readonly) {
        if (typeof key === 'string') keys.push(key)
      }
    }
  }

  return keys
}

export interface ActualBalanceDeltas {
  actualChangeBaseUnits: bigint | null
  actualChangeUsdc: string | null
  actualInputSpentBaseUnits: bigint | null
  actualInputSpentUi: string | null
}

/**
 * Formats an integer token base-unit amount into a decimal string using exact BigInt arithmetic.
 */
export function formatBaseUnitsDecimal(
  baseUnits: bigint,
  decimals: number,
  options?: { minFractionDigits?: number },
): string {
  const safeBaseUnits = baseUnits < 0n ? 0n : baseUnits
  if (decimals <= 0) {
    return safeBaseUnits.toString()
  }

  const scale = 10n ** BigInt(decimals)
  const whole = safeBaseUnits / scale
  const frac = (safeBaseUnits % scale).toString().padStart(decimals, '0')
  const trimmed = frac.replace(/0+$/, '')
  const minDigits = options?.minFractionDigits ?? 0
  const padded = trimmed.length < minDigits ? trimmed.padEnd(Math.min(minDigits, decimals), '0') : trimmed

  return padded.length > 0 ? `${whole.toString()}.${padded}` : whole.toString()
}

function parseEntryAmount(entry: RpcTokenBalanceEntry): bigint | null {
  const raw = entry.uiTokenAmount?.amount
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    return null
  }
  return BigInt(raw)
}

function sumOwnerMintBalances(
  entries: RpcTokenBalanceEntry[] | null | undefined,
  owner: string,
  mint: string,
  tokenAccountFilter?: { accountKeys: readonly string[]; expectedAccount: string },
): { found: boolean; total: bigint; decimals: number | null } {
  if (!Array.isArray(entries)) {
    return { decimals: null, found: false, total: 0n }
  }

  let found = false
  let total = 0n
  let decimals: number | null = null

  for (const entry of entries) {
    if (entry && entry.owner === owner && entry.mint === mint) {
      if (tokenAccountFilter) {
        const idx = entry.accountIndex
        if (
          typeof idx !== 'number' ||
          !Number.isInteger(idx) ||
          idx < 0 ||
          tokenAccountFilter.accountKeys[idx] !== tokenAccountFilter.expectedAccount
        ) {
          continue
        }
      }
      const amount = parseEntryAmount(entry)
      if (amount !== null) {
        found = true
        total += amount
        if (typeof entry.uiTokenAmount?.decimals === 'number' && Number.isInteger(entry.uiTokenAmount.decimals)) {
          decimals = entry.uiTokenAmount.decimals
        }
      }
    }
  }

  return { decimals, found, total }
}

/**
 * Computes actual USDC change ("üstü": post - pre) and actual input token spent (pre - post)
 * from a `getTransaction` (`jsonParsed`) RPC response for the payer's token accounts.
 *
 * When `outputTokenAccount` is provided (e.g. a derived recipient USDC ATA in `validateTransfer`),
 * only token balance entries whose `accountIndex` resolves to that exact account are counted.
 *
 * Handles newly created ATAs that have no `preTokenBalances` entry (treated as `0n` pre-balance)
 * and closed input ATAs that have no `postTokenBalances` entry (treated as `0n` post-balance).
 */
export function extractActualBalanceDeltasFromTransaction(params: {
  transaction: unknown
  payer: string
  inputMint?: string
  inputDecimals?: number
  outputMint?: string
  /** Optional exact token account address (e.g. derived ATA) to restrict output balance counting to. */
  outputTokenAccount?: string
}): ActualBalanceDeltas {
  const empty: ActualBalanceDeltas = {
    actualChangeBaseUnits: null,
    actualChangeUsdc: null,
    actualInputSpentBaseUnits: null,
    actualInputSpentUi: null,
  }

  if (!params.transaction || typeof params.transaction !== 'object') {
    return empty
  }

  const meta = (params.transaction as RpcTransactionResponse).meta
  if (!meta || typeof meta !== 'object') {
    return empty
  }

  const outputMint = params.outputMint ?? USDC_MAINNET_MINT
  const outputFilter = params.outputTokenAccount
    ? {
        accountKeys: extractTransactionAccountKeys(params.transaction),
        expectedAccount: params.outputTokenAccount,
      }
    : undefined
  const preUsdc = sumOwnerMintBalances(meta.preTokenBalances, params.payer, outputMint, outputFilter)
  const postUsdc = sumOwnerMintBalances(meta.postTokenBalances, params.payer, outputMint, outputFilter)

  let actualChangeBaseUnits: bigint | null = null
  let actualChangeUsdc: string | null = null

  if (preUsdc.found || postUsdc.found) {
    // New ATA created during this tx has no preTokenBalances entry -> pre balance is 0n.
    const delta = postUsdc.total - preUsdc.total
    actualChangeBaseUnits = delta > 0n ? delta : 0n
    actualChangeUsdc = formatBaseUnitsDecimal(actualChangeBaseUnits, USDC_DECIMALS, { minFractionDigits: 4 })
  }

  let actualInputSpentBaseUnits: bigint | null = null
  let actualInputSpentUi: string | null = null

  if (params.inputMint) {
    const preInput = sumOwnerMintBalances(meta.preTokenBalances, params.payer, params.inputMint)
    const postInput = sumOwnerMintBalances(meta.postTokenBalances, params.payer, params.inputMint)
    if (preInput.found || postInput.found) {
      // Closed input ATA has no postTokenBalances entry -> post balance is 0n.
      const spent = preInput.total - postInput.total
      actualInputSpentBaseUnits = spent > 0n ? spent : 0n
      const resolvedDecimals = params.inputDecimals ?? preInput.decimals ?? postInput.decimals
      if (resolvedDecimals !== null && resolvedDecimals !== undefined) {
        actualInputSpentUi = formatBaseUnitsDecimal(actualInputSpentBaseUnits, resolvedDecimals)
      }
    }
  }

  return {
    actualChangeBaseUnits,
    actualChangeUsdc,
    actualInputSpentBaseUnits,
    actualInputSpentUi,
  }
}
