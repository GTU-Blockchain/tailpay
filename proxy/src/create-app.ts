import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { TtlCache } from './cache.js'
import type { ProxyConfig } from './config.js'
import { jsonError, ProxyError } from './errors.js'
import { type ClientIpResolver, createRateLimitMiddleware, defaultClientIpResolver, RateLimiter } from './rate-limit.js'
import { createCoinGeckoRoutes } from './routes/coingecko.js'
import { createHealthRoutes } from './routes/health.js'
import { createJupiterRoutes } from './routes/jupiter.js'
import { createPublicRoutes } from './routes/public.js'
import { createRpcRoutes } from './routes/rpc.js'
import { createSecurityHeadersMiddleware } from './security-headers.js'
import type { FetchLike } from './upstream.js'

export interface AppDependencies {
  app?: Hono
  fetchFn?: FetchLike
  now?: () => number
  cache?: TtlCache
  rateLimiter?: RateLimiter
  jupRateLimiter?: RateLimiter
  getClientIp?: ClientIpResolver
}

export function createApp(config: ProxyConfig, deps: AppDependencies = {}): Hono {
  const fetchFn = deps.fetchFn ?? fetch
  const now = deps.now ?? (() => Date.now())
  const startedAtMs = now()
  const cache = deps.cache ?? new TtlCache({ now })
  const rateLimiter = deps.rateLimiter ?? new RateLimiter({ limitPerMin: config.rateLimitPerMin, now })
  const jupRateLimiter = deps.jupRateLimiter ?? new RateLimiter({ limitPerMin: config.jupRateLimitPerMin, now })
  const getClientIp = deps.getClientIp ?? defaultClientIpResolver

  const app = deps.app ?? new Hono()

  app.use('*', createSecurityHeadersMiddleware())

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (config.allowedOrigins.length === 0) return undefined
        if (config.allowedOrigins.includes('*')) return '*'
        return config.allowedOrigins.includes(origin) ? origin : undefined
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )

  const rateLimitMiddleware = createRateLimitMiddleware(rateLimiter, getClientIp)
  const jupRateLimitMiddleware = createRateLimitMiddleware(jupRateLimiter, getClientIp)
  app.use('/cg/*', rateLimitMiddleware)
  app.use('/jup/*', rateLimitMiddleware)
  app.use('/jup/*', jupRateLimitMiddleware)
  app.use('/rpc', rateLimitMiddleware)

  app.route('/', createPublicRoutes())
  app.route('/', createHealthRoutes(config, startedAtMs, now))
  app.route('/', createCoinGeckoRoutes({ config, cache, fetchFn }))
  app.route('/', createJupiterRoutes({ config, fetchFn }))
  app.route('/', createRpcRoutes({ config, fetchFn }))

  app.notFound((c) => jsonError(c, 404, 'NOT_FOUND', 'Route not found'))

  app.onError((error, c) => {
    if (error instanceof ProxyError) {
      return jsonError(c, error.status, error.code, error.message)
    }
    return jsonError(c, 500, 'INTERNAL_ERROR', 'Internal server error')
  })

  return app
}
