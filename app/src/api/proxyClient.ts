import {
  AllowedRpcMethod,
  ApiErrorCode,
  ApiErrorResponse,
  CgFiatResponse,
  CgPoolsResponse,
  CgPricesResponse,
  HealthResponse,
  JsonRpcBatchRequest,
  JsonRpcRequest,
  JsonRpcResponse,
  JupBuildQuery,
  JupBuildResponse,
} from '@/src/api/contract'
import {
  getMockFiatRates,
  getMockJupBuild,
  getMockPools,
  getMockPrices,
  getMockRpcResult,
  MOCK_HEALTH,
} from '@/src/api/mockFixtures'

export const DEFAULT_PROXY_URL = 'http://10.0.2.2:8787'
/** Production proxy used by release builds when `EXPO_PUBLIC_PROXY_URL` is not set. */
export const RELEASE_PROXY_URL = 'https://tailpaysol.vercel.app'

export interface ProxyClientOptions {
  /** Proxy base URL without trailing slash. Defaults to EXPO_PUBLIC_PROXY_URL. */
  baseUrl?: string
  /** When true, returns deterministic local fixtures instead of calling the proxy. */
  useMocks?: boolean
  /** Injectable fetch implementation for tests. */
  fetchFn?: typeof fetch
  /** A request that takes longer is aborted and counts as a network error. Default 15 s. */
  requestTimeoutMs?: number
  /**
   * Waits before each retry of a request that failed to reach the proxy at all (default 0.5, 1 and
   * 2 s). Only network errors are retried, never an answer from the proxy, and never a transaction send.
   */
  networkRetryDelaysMs?: readonly number[]
  /** Injectable wait for tests. */
  delayFn?: (ms: number) => Promise<void>
}

/** Default per-request timeout: a stalled connection must not leave a screen loading forever. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000

/**
 * Default waits between retries of a request that never reached the proxy. On Android, an app that
 * was in the background (e.g. while the wallet showed its approval) can be without network for a
 * moment after it returns. Reads are safe to repeat; sending a transaction is not retried here
 * (see `NO_RETRY_RPC_METHODS`).
 */
export const DEFAULT_NETWORK_RETRY_DELAYS_MS = [500, 1_000, 2_000] as const

/**
 * RPC calls that are never retried on a network error. `sendTransaction`: a lost answer may hide a
 * transaction that landed, and a blind resend can come back "already processed", which looks like a
 * rejection before sending and would offer the user a second payment. `sendAndConfirm` follows a
 * send up by its signature instead. `getSignatureStatuses`: the confirmation loop polls again anyway.
 */
export const NO_RETRY_RPC_METHODS: ReadonlySet<string> = new Set(['sendTransaction', 'getSignatureStatuses'])

export class ProxyApiError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | 'NETWORK_ERROR' | 'RPC_ERROR'

  constructor(status: number, code: ApiErrorCode | 'NETWORK_ERROR' | 'RPC_ERROR', message: string) {
    super(message)
    this.name = 'ProxyApiError'
    this.status = status
    this.code = code
  }
}

export interface ProxyClient {
  readonly baseUrl: string
  readonly useMocks: boolean
  /** GET /health */
  getHealth: () => Promise<HealthResponse>
  /** GET /cg/prices?addresses=... */
  getPrices: (addresses: string[]) => Promise<CgPricesResponse>
  /** GET /cg/pools?addresses=... */
  getPools: (addresses: string[]) => Promise<CgPoolsResponse>
  /** GET /cg/fiat?vs=... */
  getFiatRates: (vs?: string[]) => Promise<CgFiatResponse>
  /** GET /jup/build?... */
  buildSwap: (query: JupBuildQuery) => Promise<JupBuildResponse>
  /** POST /rpc (single JSON-RPC 2.0 call) */
  rpc: <T = unknown>(
    method: AllowedRpcMethod,
    params?: unknown[] | Record<string, unknown>,
    id?: string | number,
  ) => Promise<T>
  /** POST /rpc (batch JSON-RPC 2.0 call, max 20 items) */
  rpcBatch: (requests: JsonRpcBatchRequest) => Promise<JsonRpcResponse[]>
}

function isDevRuntime(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__)
}

function resolveProxyBaseUrl(explicitBaseUrl: string | undefined, useMocks: boolean): string {
  const isDev = isDevRuntime()
  const raw = (explicitBaseUrl ?? process.env.EXPO_PUBLIC_PROXY_URL)?.trim()
  const normalized = raw && raw.length > 0 ? raw.replace(/\/+$/, '') : isDev ? DEFAULT_PROXY_URL : RELEASE_PROXY_URL

  if (useMocks) {
    return normalized
  }

  if (!normalized) {
    throw new Error('Proxy URL is not configured. Set EXPO_PUBLIC_PROXY_URL to an https:// URL for release builds.')
  }

  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error(`Invalid proxy URL "${normalized}". Expected a valid ${isDev ? 'http(s)' : 'https'}:// URL.`)
  }

  if (!parsed.hostname) {
    throw new Error(`Invalid proxy URL "${normalized}": missing hostname.`)
  }

  if (!isDev && parsed.protocol !== 'https:') {
    throw new Error(`Release builds require an https:// proxy URL, got "${normalized}".`)
  }

  if (isDev && parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Proxy URL must use http:// or https://, got "${normalized}".`)
  }

  return normalized
}

function readEnvUseMocks(): boolean {
  return process.env.EXPO_PUBLIC_USE_MOCKS?.trim().toLowerCase() === 'true'
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (!value || typeof value !== 'object') return false
  const err = (value as { error?: unknown }).error
  return (
    !!err &&
    typeof err === 'object' &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  )
}

export function createProxyClient(options: ProxyClientOptions = {}): ProxyClient {
  const useMocks = options.useMocks ?? readEnvUseMocks()
  const baseUrl = resolveProxyBaseUrl(options.baseUrl, useMocks)
  const fetchFn = options.fetchFn ?? fetch
  const timeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const retryDelays = options.networkRetryDelaysMs ?? DEFAULT_NETWORK_RETRY_DELAYS_MS
  const delayFn = options.delayFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let nextRpcId = 1

  /**
   * One attempt, body included: the timeout also covers a response that stalls while its body
   * arrives. A network failure or timeout becomes NETWORK_ERROR.
   */
  async function fetchOnce(url: string, init?: RequestInit): Promise<{ response: Response; body: unknown }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchFn(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...init?.headers,
        },
        signal: controller.signal,
      })
      let body: unknown = null
      try {
        body = await response.json()
      } catch {
        if (controller.signal.aborted) throw new Error('aborted')
        body = null
      }
      return { body, response }
    } catch (error) {
      const message = controller.signal.aborted
        ? `Request timed out after ${timeoutMs / 1000} s`
        : error instanceof Error
          ? error.message
          : 'Network request failed'
      throw new ProxyApiError(0, 'NETWORK_ERROR', message)
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * `retry: false` for requests that must not be repeated blindly: a `sendTransaction` whose answer
   * was lost may have landed, and the payment flow already follows it up by its signature (and
   * resends the same bytes itself). Status polls are also not retried: the flow polls again anyway.
   */
  async function requestJson<T>(path: string, init?: RequestInit, { retry = true } = {}): Promise<T> {
    const url = `${baseUrl}${path}`
    let answer: { response: Response; body: unknown } | undefined
    for (let attempt = 0; !answer; attempt++) {
      try {
        answer = await fetchOnce(url, init)
      } catch (error) {
        if (!retry || attempt >= retryDelays.length) throw error
        await delayFn(retryDelays[attempt])
      }
    }
    const { body, response } = answer

    if (!response.ok) {
      if (isApiErrorResponse(body)) {
        throw new ProxyApiError(response.status, body.error.code, body.error.message)
      }
      throw new ProxyApiError(response.status, 'INTERNAL_ERROR', `Proxy request failed with HTTP ${response.status}`)
    }

    return body as T
  }

  return {
    baseUrl,
    useMocks,

    async getHealth() {
      if (useMocks) {
        return { ...MOCK_HEALTH, services: { ...MOCK_HEALTH.services } }
      }
      return requestJson<HealthResponse>('/health')
    },

    async getPrices(addresses) {
      if (useMocks) {
        return getMockPrices(addresses)
      }
      const query = new URLSearchParams({ addresses: addresses.join(',') }).toString()
      return requestJson<CgPricesResponse>(`/cg/prices?${query}`)
    },

    async getPools(addresses) {
      if (useMocks) {
        return getMockPools(addresses)
      }
      const query = new URLSearchParams({ addresses: addresses.join(',') }).toString()
      return requestJson<CgPoolsResponse>(`/cg/pools?${query}`)
    },

    async getFiatRates(vs = ['usd', 'eur', 'try']) {
      if (useMocks) {
        return getMockFiatRates(vs)
      }
      const query = new URLSearchParams({ vs: vs.join(',') }).toString()
      return requestJson<CgFiatResponse>(`/cg/fiat?${query}`)
    },

    async buildSwap(query) {
      if (useMocks) {
        return getMockJupBuild(query)
      }
      const params = new URLSearchParams({
        amount: query.amount,
        inputMint: query.inputMint,
        outputMint: query.outputMint,
        taker: query.taker,
      })
      if (query.slippageBps !== undefined) {
        params.set('slippageBps', query.slippageBps)
      }
      if (query.maxAccounts !== undefined) {
        params.set('maxAccounts', query.maxAccounts)
      }
      return requestJson<JupBuildResponse>(`/jup/build?${params.toString()}`)
    },

    async rpc<T = unknown>(
      method: AllowedRpcMethod,
      params?: unknown[] | Record<string, unknown>,
      id?: string | number,
    ): Promise<T> {
      const requestId = id ?? nextRpcId++
      if (useMocks) {
        return getMockRpcResult(method, requestId).result as T
      }
      const payload: JsonRpcRequest = {
        id: requestId,
        jsonrpc: '2.0',
        method,
        ...(params !== undefined ? { params } : {}),
      }
      const response = await requestJson<JsonRpcResponse>(
        '/rpc',
        { body: JSON.stringify(payload), method: 'POST' },
        { retry: !NO_RETRY_RPC_METHODS.has(method) },
      )
      if ('error' in response) {
        throw new ProxyApiError(
          200,
          'RPC_ERROR',
          `RPC ${method} error (${response.error.code}): ${response.error.message}`,
        )
      }
      return response.result as T
    },

    async rpcBatch(requests) {
      if (useMocks) {
        return requests.map((req) => getMockRpcResult(req.method, req.id))
      }
      return requestJson<JsonRpcResponse[]>(
        '/rpc',
        { body: JSON.stringify(requests), method: 'POST' },
        { retry: !requests.some((req) => NO_RETRY_RPC_METHODS.has(req.method)) },
      )
    },
  }
}

function createLazyDefaultProxyClient(): ProxyClient {
  let cached: ProxyClient | null = null
  const resolve = (): ProxyClient => {
    if (!cached) {
      cached = createProxyClient()
    }
    return cached
  }
  return {
    get baseUrl() {
      return resolve().baseUrl
    },
    get useMocks() {
      return cached ? cached.useMocks : readEnvUseMocks()
    },
    getHealth: () => resolve().getHealth(),
    getPrices: (addresses) => resolve().getPrices(addresses),
    getPools: (addresses) => resolve().getPools(addresses),
    getFiatRates: (vs) => resolve().getFiatRates(vs),
    buildSwap: (query) => resolve().buildSwap(query),
    rpc: (method, params, id) => resolve().rpc(method, params, id),
    rpcBatch: (requests) => resolve().rpcBatch(requests),
  }
}

/** Default proxy client configured from EXPO_PUBLIC_PROXY_URL and EXPO_PUBLIC_USE_MOCKS. */
export const proxyClient: ProxyClient = createLazyDefaultProxyClient()
