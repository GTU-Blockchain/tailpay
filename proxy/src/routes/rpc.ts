import { Hono } from 'hono'
import type { ProxyConfig } from '../config.js'
import { ALLOWED_RPC_METHODS, type AllowedRpcMethod, type JsonRpcRequest, type RpcResponseBody } from '../contract.js'
import { ProxyError } from '../errors.js'
import { type FetchLike, fetchUpstreamJson } from '../upstream.js'

const MAX_RPC_BATCH_SIZE = 20
const ALLOWED_RPC_METHOD_SET: ReadonlySet<string> = new Set(ALLOWED_RPC_METHODS)

export interface RpcRouteDeps {
  config: ProxyConfig
  fetchFn: FetchLike
}

function validateAndSanitizeRpcItem(item: unknown): JsonRpcRequest {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC request must be a JSON object')
  }

  const record = item as Record<string, unknown>

  if (record.jsonrpc !== '2.0') {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "jsonrpc" field must be "2.0"')
  }

  if (typeof record.method !== 'string' || record.method.trim().length === 0) {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "method" field must be a non-empty string')
  }

  if (!ALLOWED_RPC_METHOD_SET.has(record.method)) {
    throw new ProxyError(403, 'RPC_METHOD_FORBIDDEN', `RPC method not allowed: ${record.method}`)
  }

  const id = record.id
  if (id !== undefined && id !== null && typeof id !== 'string' && typeof id !== 'number') {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "id" must be a string, number, or null')
  }

  const params = record.params
  if (params !== undefined && !Array.isArray(params) && (typeof params !== 'object' || params === null)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC "params" must be an array or object')
  }

  const sanitized: JsonRpcRequest = {
    jsonrpc: '2.0',
    id: id === undefined ? null : id,
    method: record.method as AllowedRpcMethod,
  }
  if (params !== undefined) {
    sanitized.params = params as unknown[] | Record<string, unknown>
  }

  return sanitized
}

export function createRpcRoutes({ config, fetchFn }: RpcRouteDeps): Hono {
  const app = new Hono()

  /**
   * POST /rpc
   * Forwards allowlisted Solana JSON-RPC requests (single or batch) to SOLANA_RPC_URL.
   * Never cached. Any disallowed method in a single request or batch array returns 403.
   */
  app.post('/rpc', async (c) => {
    if (!config.solanaRpcUrl) {
      throw new ProxyError(503, 'UPSTREAM_NOT_CONFIGURED', 'SOLANA_RPC_URL is not configured')
    }

    let rawBody: unknown
    try {
      const text = await c.req.text()
      if (!text.trim()) {
        throw new ProxyError(400, 'INVALID_JSON', 'Request body is required')
      }
      rawBody = JSON.parse(text) as unknown
    } catch (error) {
      if (error instanceof ProxyError) throw error
      throw new ProxyError(400, 'INVALID_JSON', 'Request body must be valid JSON')
    }

    let sanitizedPayload: JsonRpcRequest | JsonRpcRequest[]
    if (Array.isArray(rawBody)) {
      if (rawBody.length === 0) {
        throw new ProxyError(400, 'BAD_REQUEST', 'JSON-RPC batch array must not be empty')
      }
      if (rawBody.length > MAX_RPC_BATCH_SIZE) {
        throw new ProxyError(400, 'BAD_REQUEST', `JSON-RPC batch exceeds maximum size of ${MAX_RPC_BATCH_SIZE}`)
      }
      sanitizedPayload = rawBody.map((item) => validateAndSanitizeRpcItem(item))
    } else {
      sanitizedPayload = validateAndSanitizeRpcItem(rawBody)
    }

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
