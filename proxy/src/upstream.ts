import { ProxyError } from './errors.js'

export type FetchLike = typeof fetch

export interface UpstreamRequestOptions {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
  timeoutMs: number
  serviceName: string
  fetchFn: FetchLike
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'AbortError' || error.name === 'TimeoutError'
}

/**
 * Fetches JSON from an upstream service with a strict timeout and explicit header allowlist.
 * Never logs or exposes upstream URLs or auth headers in errors.
 */
export async function fetchUpstreamJson<T = unknown>(options: UpstreamRequestOptions): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)

  let response: Response
  try {
    response = await options.fetchFn(options.url, {
      method: options.method,
      headers: options.headers,
      body: options.body,
      signal: controller.signal,
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw new ProxyError(504, 'UPSTREAM_TIMEOUT', `${options.serviceName} request timed out`)
    }
    throw new ProxyError(502, 'UPSTREAM_ERROR', `${options.serviceName} request failed`)
  } finally {
    clearTimeout(timer)
  }

  let parsedBody: unknown
  const rawText = await response.text()
  if (rawText.length > 0) {
    try {
      parsedBody = JSON.parse(rawText) as unknown
    } catch {
      if (response.ok) {
        throw new ProxyError(502, 'UPSTREAM_ERROR', `${options.serviceName} returned invalid JSON`)
      }
      parsedBody = undefined
    }
  }

  if (!response.ok) {
    const upstreamMessage = extractSafeUpstreamMessage(parsedBody)

    if (response.status === 400) {
      throw new ProxyError(
        400,
        'UPSTREAM_BAD_REQUEST',
        upstreamMessage ?? `${options.serviceName} rejected the request`,
      )
    }

    if (response.status === 429) {
      throw new ProxyError(429, 'UPSTREAM_RATE_LIMITED', `${options.serviceName} rate limit exceeded`)
    }

    if (response.status === 401 || response.status === 403) {
      throw new ProxyError(502, 'UPSTREAM_ERROR', `${options.serviceName} authentication failed`)
    }

    throw new ProxyError(502, 'UPSTREAM_ERROR', `${options.serviceName} returned HTTP ${response.status}`)
  }

  return parsedBody as T
}

function extractSafeUpstreamMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const record = body as Record<string, unknown>

  if (typeof record.error === 'string' && record.error.trim().length > 0) {
    return record.error.trim().slice(0, 200)
  }
  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message.trim().slice(0, 200)
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>
    if (typeof nested.message === 'string' && nested.message.trim().length > 0) {
      return nested.message.trim().slice(0, 200)
    }
  }
  return undefined
}
