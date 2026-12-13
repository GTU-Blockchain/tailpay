import { Hono } from 'hono'
import type { ProxyConfig } from '../config.js'
import { ALLOWED_RPC_METHODS, type AllowedRpcMethod, type JsonRpcRequest, type RpcResponseBody } from '../contract.js'
import { ProxyError } from '../errors.js'
import { type FetchLike, fetchUpstreamJson } from '../upstream.js'
import { CLASSIC_SPL_PROGRAM_ID, isSolanaAddress, isSolanaSignature, USDC_MAINNET_MINT } from '../validation.js'

/** Maximum request body size for POST /rpc (64 KB — >30x a 1232-byte base64 v0 tx). */
export const MAX_RPC_BODY_BYTES = 64 * 1024

/** Maximum keys allowed per `getMultipleAccounts` call (for ALT lookups). */
export const MAX_MULTIPLE_ACCOUNTS_KEYS = 10

/** Maximum `limit` allowed for `getSignaturesForAddress`. */
export const MAX_SIGNATURES_FOR_ADDRESS_LIMIT = 20

/** Maximum signatures allowed per `getSignatureStatuses` call. */
export const MAX_SIGNATURE_STATUSES_KEYS = 10

/** Maximum base64 length for a serialized Solana transaction (~3 KB raw, well above 1232-byte v0 cap). */
const MAX_TX_BASE64_LENGTH = 4096

const ALLOWED_RPC_METHOD_SET: ReadonlySet<string> = new Set(ALLOWED_RPC_METHODS)
const ALLOWED_COMMITMENTS: ReadonlySet<string> = new Set(['processed', 'confirmed', 'finalized'])
const ALLOWED_ACCOUNT_ENCODINGS: ReadonlySet<string> = new Set(['jsonParsed', 'base64', 'base64+zstd'])
const ALLOWED_TX_RESPONSE_ENCODINGS: ReadonlySet<string> = new Set(['jsonParsed', 'json', 'base64', 'base58'])
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/

export interface RpcRouteDeps {
  config: ProxyConfig
  fetchFn: FetchLike
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value) as unknown
  return proto === Object.prototype || proto === null
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new ProxyError(400, 'BAD_REQUEST', `${label} contains unsupported option: ${key}`)
    }
  }
}

function assertOptionalCommitment(obj: Record<string, unknown>, key: string, label: string): void {
  const value = obj[key]
  if (value === undefined) return
  if (typeof value !== 'string' || !ALLOWED_COMMITMENTS.has(value)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${label}.${key} must be one of: processed, confirmed, finalized`)
  }
}

function assertOptionalMinContextSlot(obj: Record<string, unknown>, label: string): void {
  const value = obj.minContextSlot
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ProxyError(400, 'BAD_REQUEST', `${label}.minContextSlot must be a non-negative integer`)
  }
}

function assertOptionalBoolean(obj: Record<string, unknown>, key: string, label: string): void {
  const value = obj[key]
  if (value === undefined) return
  if (typeof value !== 'boolean') {
    throw new ProxyError(400, 'BAD_REQUEST', `${label}.${key} must be a boolean`)
  }
}

function assertParamsArray(params: unknown, method: string, minLen: number, maxLen: number): unknown[] {
  if (!Array.isArray(params)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${method} params must be an array`)
  }
  if (params.length < minLen || params.length > maxLen) {
    throw new ProxyError(
      400,
      'BAD_REQUEST',
      `${method} expects between ${minLen} and ${maxLen} parameter(s), got ${params.length}`,
    )
  }
  return params
}

function assertBase64Transaction(value: unknown, method: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_TX_BASE64_LENGTH ||
    !BASE64_RE.test(value)
  ) {
    throw new ProxyError(
      400,
      'BAD_REQUEST',
      `${method} first parameter must be a non-empty base64 transaction (max ${MAX_TX_BASE64_LENGTH} chars)`,
    )
  }
  return value
}

function assertCommitmentConfig(value: unknown, label: string): void {
  if (!isPlainObject(value)) {
    throw new ProxyError(400, 'BAD_REQUEST', `${label} must be an object`)
  }
  assertAllowedKeys(value, new Set(['commitment', 'minContextSlot']), label)
  assertOptionalCommitment(value, 'commitment', label)
  assertOptionalMinContextSlot(value, label)
}

function validateMethodParams(method: AllowedRpcMethod, params: unknown): unknown[] | undefined {
  switch (method) {
    case 'getBlockHeight':
    case 'getLatestBlockhash': {
      if (params === undefined) return undefined
      const arr = assertParamsArray(params, method, 0, 1)
      if (arr.length === 1) {
        assertCommitmentConfig(arr[0], `${method} config`)
      }
      return arr
    }

    case 'getBalance': {
      const arr = assertParamsArray(params, method, 1, 2)
      if (typeof arr[0] !== 'string' || !isSolanaAddress(arr[0])) {
        throw new ProxyError(400, 'BAD_REQUEST', 'getBalance address must be a valid base58 Solana address')
      }
      if (arr.length === 2) {
        assertCommitmentConfig(arr[1], 'getBalance config')
      }
      return arr
    }

    case 'getTokenAccountsByOwner': {
      const arr = assertParamsArray(params, method, 2, 3)
      if (typeof arr[0] !== 'string' || !isSolanaAddress(arr[0])) {
        throw new ProxyError(400, 'BAD_REQUEST', 'getTokenAccountsByOwner owner must be a valid base58 Solana address')
      }
      const filter = arr[1]
      if (!isPlainObject(filter)) {
        throw new ProxyError(400, 'BAD_REQUEST', 'getTokenAccountsByOwner filter must be an object')
      }
      const filterKeys = Object.keys(filter)
      const isClassicProgramFilter =
        filterKeys.length === 1 && filterKeys[0] === 'programId' && filter.programId === CLASSIC_SPL_PROGRAM_ID
      const isUsdcMintFilter = filterKeys.length === 1 && filterKeys[0] === 'mint' && filter.mint === USDC_MAINNET_MINT
      if (!isClassicProgramFilter && !isUsdcMintFilter) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          `getTokenAccountsByOwner filter must be { programId: "${CLASSIC_SPL_PROGRAM_ID}" } or { mint: "${USDC_MAINNET_MINT}" }`,
        )
      }
      if (arr.length === 3) {
        const cfg = arr[2]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getTokenAccountsByOwner config must be an object')
        }
        assertAllowedKeys(cfg, new Set(['commitment', 'encoding', 'minContextSlot']), 'getTokenAccountsByOwner config')
        assertOptionalCommitment(cfg, 'commitment', 'getTokenAccountsByOwner config')
        assertOptionalMinContextSlot(cfg, 'getTokenAccountsByOwner config')
        if (cfg.encoding !== undefined) {
          if (typeof cfg.encoding !== 'string' || !ALLOWED_ACCOUNT_ENCODINGS.has(cfg.encoding)) {
            throw new ProxyError(
              400,
              'BAD_REQUEST',
              'getTokenAccountsByOwner config.encoding must be jsonParsed, base64, or base64+zstd',
            )
          }
        }
      }
      return arr
    }

    case 'simulateTransaction': {
      const arr = assertParamsArray(params, method, 1, 2)
      assertBase64Transaction(arr[0], method)
      if (arr.length === 2) {
        const cfg = arr[1]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'simulateTransaction config must be an object')
        }
        assertAllowedKeys(
          cfg,
          new Set([
            'commitment',
            'encoding',
            'sigVerify',
            'replaceRecentBlockhash',
            'innerInstructions',
            'minContextSlot',
          ]),
          'simulateTransaction config',
        )
        assertOptionalCommitment(cfg, 'commitment', 'simulateTransaction config')
        assertOptionalMinContextSlot(cfg, 'simulateTransaction config')
        assertOptionalBoolean(cfg, 'sigVerify', 'simulateTransaction config')
        assertOptionalBoolean(cfg, 'replaceRecentBlockhash', 'simulateTransaction config')
        assertOptionalBoolean(cfg, 'innerInstructions', 'simulateTransaction config')
        if (cfg.encoding !== undefined && cfg.encoding !== 'base64') {
          throw new ProxyError(400, 'BAD_REQUEST', 'simulateTransaction config.encoding must be "base64"')
        }
      }
      return arr
    }

    case 'sendTransaction': {
      const arr = assertParamsArray(params, method, 1, 2)
      assertBase64Transaction(arr[0], method)
      if (arr.length === 2) {
        const cfg = arr[1]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'sendTransaction config must be an object')
        }
        assertAllowedKeys(
          cfg,
          new Set(['encoding', 'skipPreflight', 'preflightCommitment', 'maxRetries', 'minContextSlot']),
          'sendTransaction config',
        )
        assertOptionalCommitment(cfg, 'preflightCommitment', 'sendTransaction config')
        assertOptionalMinContextSlot(cfg, 'sendTransaction config')
        assertOptionalBoolean(cfg, 'skipPreflight', 'sendTransaction config')
        if (cfg.encoding !== undefined && cfg.encoding !== 'base64') {
          throw new ProxyError(400, 'BAD_REQUEST', 'sendTransaction config.encoding must be "base64"')
        }
        if (cfg.maxRetries !== undefined) {
          if (
            typeof cfg.maxRetries !== 'number' ||
            !Number.isInteger(cfg.maxRetries) ||
            cfg.maxRetries < 0 ||
            cfg.maxRetries > 5
          ) {
            throw new ProxyError(
              400,
              'BAD_REQUEST',
              'sendTransaction config.maxRetries must be an integer between 0 and 5',
            )
          }
        }
      }
      return arr
    }

    case 'getSignaturesForAddress': {
      const arr = assertParamsArray(params, method, 2, 2)
      if (typeof arr[0] !== 'string' || !isSolanaAddress(arr[0])) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          'getSignaturesForAddress address must be a valid base58 Solana address',
        )
      }
      const cfg = arr[1]
      if (!isPlainObject(cfg)) {
        throw new ProxyError(400, 'BAD_REQUEST', 'getSignaturesForAddress config object with limit is required')
      }
      assertAllowedKeys(
        cfg,
        new Set(['commitment', 'limit', 'before', 'until', 'minContextSlot']),
        'getSignaturesForAddress config',
      )
      assertOptionalCommitment(cfg, 'commitment', 'getSignaturesForAddress config')
      assertOptionalMinContextSlot(cfg, 'getSignaturesForAddress config')
      if (
        typeof cfg.limit !== 'number' ||
        !Number.isInteger(cfg.limit) ||
        cfg.limit < 1 ||
        cfg.limit > MAX_SIGNATURES_FOR_ADDRESS_LIMIT
      ) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          `getSignaturesForAddress config.limit must be an integer between 1 and ${MAX_SIGNATURES_FOR_ADDRESS_LIMIT}`,
        )
      }
      if (cfg.before !== undefined && (typeof cfg.before !== 'string' || !isSolanaSignature(cfg.before))) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          'getSignaturesForAddress config.before must be a valid Solana signature',
        )
      }
      if (cfg.until !== undefined && (typeof cfg.until !== 'string' || !isSolanaSignature(cfg.until))) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          'getSignaturesForAddress config.until must be a valid Solana signature',
        )
      }
      return arr
    }

    case 'getTransaction': {
      const arr = assertParamsArray(params, method, 1, 2)
      if (typeof arr[0] !== 'string' || !isSolanaSignature(arr[0])) {
        throw new ProxyError(400, 'BAD_REQUEST', 'getTransaction signature must be a valid base58 Solana signature')
      }
      if (arr.length === 2) {
        const cfg = arr[1]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getTransaction config must be an object')
        }
        assertAllowedKeys(
          cfg,
          new Set(['commitment', 'encoding', 'maxSupportedTransactionVersion']),
          'getTransaction config',
        )
        assertOptionalCommitment(cfg, 'commitment', 'getTransaction config')
        if (cfg.encoding !== undefined) {
          if (typeof cfg.encoding !== 'string' || !ALLOWED_TX_RESPONSE_ENCODINGS.has(cfg.encoding)) {
            throw new ProxyError(
              400,
              'BAD_REQUEST',
              'getTransaction config.encoding must be jsonParsed, json, base64, or base58',
            )
          }
        }
        if (cfg.maxSupportedTransactionVersion !== undefined && cfg.maxSupportedTransactionVersion !== 0) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getTransaction config.maxSupportedTransactionVersion must be 0')
        }
      }
      return arr
    }

    case 'getSignatureStatuses': {
      const arr = assertParamsArray(params, method, 1, 2)
      const signatures = arr[0]
      if (!Array.isArray(signatures) || signatures.length === 0 || signatures.length > MAX_SIGNATURE_STATUSES_KEYS) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          `getSignatureStatuses requires an array of 1 to ${MAX_SIGNATURE_STATUSES_KEYS} signatures`,
        )
      }
      for (const sig of signatures) {
        if (typeof sig !== 'string' || !isSolanaSignature(sig)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getSignatureStatuses contains an invalid Solana signature')
        }
      }
      if (arr.length === 2) {
        const cfg = arr[1]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getSignatureStatuses config must be an object')
        }
        assertAllowedKeys(cfg, new Set(['searchTransactionHistory']), 'getSignatureStatuses config')
        assertOptionalBoolean(cfg, 'searchTransactionHistory', 'getSignatureStatuses config')
      }
      return arr
    }

    case 'getMultipleAccounts': {
      const arr = assertParamsArray(params, method, 1, 2)
      const keys = arr[0]
      if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_MULTIPLE_ACCOUNTS_KEYS) {
        throw new ProxyError(
          400,
          'BAD_REQUEST',
          `getMultipleAccounts requires an array of 1 to ${MAX_MULTIPLE_ACCOUNTS_KEYS} addresses`,
        )
      }
      for (const key of keys) {
        if (typeof key !== 'string' || !isSolanaAddress(key)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getMultipleAccounts contains an invalid base58 Solana address')
        }
      }
      if (arr.length === 2) {
        const cfg = arr[1]
        if (!isPlainObject(cfg)) {
          throw new ProxyError(400, 'BAD_REQUEST', 'getMultipleAccounts config must be an object')
        }
        assertAllowedKeys(
          cfg,
          new Set(['commitment', 'encoding', 'dataSlice', 'minContextSlot']),
          'getMultipleAccounts config',
        )
        assertOptionalCommitment(cfg, 'commitment', 'getMultipleAccounts config')
        assertOptionalMinContextSlot(cfg, 'getMultipleAccounts config')
        if (cfg.encoding !== undefined) {
          if (typeof cfg.encoding !== 'string' || !ALLOWED_ACCOUNT_ENCODINGS.has(cfg.encoding)) {
            throw new ProxyError(
              400,
              'BAD_REQUEST',
              'getMultipleAccounts config.encoding must be jsonParsed, base64, or base64+zstd',
            )
          }
        }
        if (cfg.dataSlice !== undefined) {
          if (!isPlainObject(cfg.dataSlice)) {
            throw new ProxyError(400, 'BAD_REQUEST', 'getMultipleAccounts config.dataSlice must be an object')
          }
          assertAllowedKeys(cfg.dataSlice, new Set(['offset', 'length']), 'getMultipleAccounts config.dataSlice')
          const { offset, length } = cfg.dataSlice
          if (
            typeof offset !== 'number' ||
            !Number.isSafeInteger(offset) ||
            offset < 0 ||
            typeof length !== 'number' ||
            !Number.isSafeInteger(length) ||
            length < 0
          ) {
            throw new ProxyError(
              400,
              'BAD_REQUEST',
              'getMultipleAccounts config.dataSlice.offset and length must be non-negative integers',
            )
          }
        }
      }
      return arr
    }
  }
}

function validateAndSanitizeRpcItem(item: unknown): JsonRpcRequest {
  if (!isPlainObject(item)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC request must be a JSON object')
  }

  if (item.jsonrpc !== '2.0') {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "jsonrpc" field must be "2.0"')
  }

  if (typeof item.method !== 'string' || item.method.trim().length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "method" field must be a non-empty string')
  }

  if (!ALLOWED_RPC_METHOD_SET.has(item.method)) {
    throw new ProxyError(403, 'RPC_METHOD_FORBIDDEN', `RPC method not allowed: ${item.method}`)
  }

  const id = item.id
  if (id !== undefined && id !== null && typeof id !== 'string' && typeof id !== 'number') {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "id" must be a string, number, or null')
  }

  const method = item.method as AllowedRpcMethod
  const validatedParams = validateMethodParams(method, item.params)

  const sanitized: JsonRpcRequest = {
    jsonrpc: '2.0',
    id: id === undefined ? null : id,
    method,
  }
  if (validatedParams !== undefined) {
    sanitized.params = validatedParams
  }

  return sanitized
}

async function readBodyTextWithLimit(req: Request, maxBytes: number): Promise<string> {
  const contentLengthHeader = req.headers.get('content-length')
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ProxyError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds maximum size of ${maxBytes} bytes`)
    }
  }

  if (!req.body) {
    const text = await req.text()
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ProxyError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds maximum size of ${maxBytes} bytes`)
    }
    return text
  }

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new ProxyError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds maximum size of ${maxBytes} bytes`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

export function createRpcRoutes({ config, fetchFn }: RpcRouteDeps): Hono {
  const app = new Hono()

  /**
   * POST /rpc
   * Forwards single allowlisted Solana JSON-RPC requests (with validated params and a 64 KB
   * body cap) to SOLANA_RPC_URL. Never cached. Batch arrays are rejected with 400; disallowed
   * methods return 403.
   */
  app.post('/rpc', async (c) => {
    if (!config.solanaRpcUrl) {
      throw new ProxyError(503, 'UPSTREAM_NOT_CONFIGURED', 'SOLANA_RPC_URL is not configured')
    }

    let rawBody: unknown
    try {
      const text = await readBodyTextWithLimit(c.req.raw, MAX_RPC_BODY_BYTES)
      if (!text.trim()) {
        throw new ProxyError(400, 'INVALID_JSON', 'Request body is required')
      }
      rawBody = JSON.parse(text) as unknown
    } catch (error) {
      if (error instanceof ProxyError) throw error
      throw new ProxyError(400, 'INVALID_JSON', 'Request body must be valid JSON')
    }

    if (Array.isArray(rawBody)) {
      throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC batch requests are not supported')
    }

    const sanitizedPayload = validateAndSanitizeRpcItem(rawBody)

    const upstream = await fetchUpstreamJson<RpcResponseBody>({
      url: config.solanaRpcUrl,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(sanitizedPayload),
      timeoutMs: config.upstreamTimeoutMs,
      serviceName: 'Solana RPC',
      fetchFn,
    })

    c.header('Cache-Control', 'no-store')
    return c.json(upstream, 200)
  })

  return app
}
