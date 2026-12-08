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

export interface ProxyClientOptions {
  /** Proxy base URL without trailing slash. Defaults to EXPO_PUBLIC_PROXY_URL. */
  baseUrl?: string
  /** When true, returns deterministic local fixtures instead of calling the proxy. */
  useMocks?: boolean
  /** Injectable fetch implementation for tests. */
  fetchFn?: typeof fetch
}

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

function readEnvProxyUrl(): string {
  const raw = process.env.EXPO_PUBLIC_PROXY_URL?.trim()
  return raw && raw.length > 0 ? raw.replace(/\/+$/, '') : DEFAULT_PROXY_URL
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
  const baseUrl = (options.baseUrl ?? readEnvProxyUrl()).replace(/\/+$/, '')
  const useMocks = options.useMocks ?? readEnvUseMocks()
  const fetchFn = options.fetchFn ?? fetch
  let nextRpcId = 1

  async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${baseUrl}${path}`
    let response: Response
    try {
      response = await fetchFn(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...init?.headers,
        },
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Network request failed'
      throw new ProxyApiError(0, 'NETWORK_ERROR', message)
    }

    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }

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
      const response = await requestJson<JsonRpcResponse>('/rpc', {
        body: JSON.stringify(payload),
        method: 'POST',
      })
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
      return requestJson<JsonRpcResponse[]>('/rpc', {
        body: JSON.stringify(requests),
        method: 'POST',
      })
    },
  }
}

/** Default proxy client configured from EXPO_PUBLIC_PROXY_URL and EXPO_PUBLIC_USE_MOCKS. */
export const proxyClient: ProxyClient = createProxyClient()
