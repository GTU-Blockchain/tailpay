import type { Context, MiddlewareHandler } from 'hono'
import { jsonError } from './errors.js'

interface RateLimitBucket {
  count: number
  resetAt: number
}

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  resetAt: number
  retryAfterSeconds: number
}

export interface RateLimiterOptions {
  limitPerMin: number
  windowMs?: number
  maxKeys?: number
  now?: () => number
}

/**
 * In-memory per-IP fixed-window rate limiter.
 *
 * NOTE: On serverless platforms such as Vercel, each function instance maintains its own
 * in-memory map (state is not shared across concurrent instances and resets on cold start).
 * For global edge enforcement across all instances, configure Vercel Firewall rate-limit
 * rules in the Vercel dashboard.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>()
  private readonly limitPerMin: number
  private readonly windowMs: number
  private readonly maxKeys: number
  private readonly now: () => number

  constructor(options: RateLimiterOptions) {
    this.limitPerMin = options.limitPerMin
    this.windowMs = options.windowMs ?? 60_000
    this.maxKeys = options.maxKeys ?? 5_000
    this.now = options.now ?? (() => Date.now())
  }

  consume(key: string): RateLimitResult {
    const currentTime = this.now()
    const existing = this.buckets.get(key)

    if (!existing || currentTime >= existing.resetAt) {
      if (this.buckets.size >= this.maxKeys) {
        this.prune(currentTime)
      }
      const resetAt = currentTime + this.windowMs
      this.buckets.set(key, { count: 1, resetAt })
      return {
        allowed: true,
        limit: this.limitPerMin,
        remaining: Math.max(0, this.limitPerMin - 1),
        resetAt,
        retryAfterSeconds: 0,
      }
    }

    if (existing.count >= this.limitPerMin) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - currentTime) / 1000))
      return {
        allowed: false,
        limit: this.limitPerMin,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSeconds,
      }
    }

    existing.count += 1
    return {
      allowed: true,
      limit: this.limitPerMin,
      remaining: Math.max(0, this.limitPerMin - existing.count),
      resetAt: existing.resetAt,
      retryAfterSeconds: 0,
    }
  }

  private prune(currentTime: number): void {
    for (const [key, bucket] of this.buckets.entries()) {
      if (currentTime >= bucket.resetAt) {
        this.buckets.delete(key)
      }
    }
    if (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey)
      }
    }
  }
}

export type ClientIpResolver = (c: Context) => string

function firstForwardedIp(headerValue: string | undefined): string | undefined {
  if (!headerValue) return undefined
  const firstIp = headerValue.split(',')[0]?.trim()
  return firstIp || undefined
}

export function defaultClientIpResolver(c: Context): string {
  // Prefer Vercel-managed edge headers first (`x-vercel-forwarded-for`, `x-real-ip`,
  // `x-forwarded-for`) so clients cannot spoof third-party headers like `cf-connecting-ip`
  // to bypass per-IP rate limiting on Vercel.
  const vercelForwardedFor = firstForwardedIp(c.req.header('x-vercel-forwarded-for'))
  if (vercelForwardedFor) return vercelForwardedFor

  const realIp = c.req.header('x-real-ip')?.trim()
  if (realIp) return realIp

  const forwardedFor = firstForwardedIp(c.req.header('x-forwarded-for'))
  if (forwardedFor) return forwardedFor

  const cfConnectingIp = c.req.header('cf-connecting-ip')?.trim()
  if (cfConnectingIp) return cfConnectingIp

  return 'unknown'
}

export function createLocalClientIpResolver(
  getSocketAddress: (c: Context) => string | undefined,
  isVercel: boolean = Boolean(process.env.VERCEL),
): ClientIpResolver {
  return (c) => {
    if (isVercel) {
      const headerIp = defaultClientIpResolver(c)
      if (headerIp !== 'unknown') return headerIp
    }
    try {
      const socketIp = getSocketAddress(c)?.trim()
      if (socketIp) return socketIp
    } catch {
      // Ignore conninfo lookup failures and fall through.
    }
    return isVercel ? 'unknown' : defaultClientIpResolver(c)
  }
}

export function createRateLimitMiddleware(
  limiter: RateLimiter,
  resolveIp: ClientIpResolver = defaultClientIpResolver,
): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method === 'OPTIONS') {
      await next()
      return
    }

    const clientIp = resolveIp(c)
    const result = limiter.consume(clientIp)

    const existingRemainingHeader = c.res.headers.get('X-RateLimit-Remaining')
    const existingRemaining =
      existingRemainingHeader !== null ? Number(existingRemainingHeader) : Number.POSITIVE_INFINITY
    const shouldWriteHeaders =
      !result.allowed || !Number.isFinite(existingRemaining) || result.remaining < existingRemaining

    if (shouldWriteHeaders) {
      c.header('X-RateLimit-Limit', String(result.limit))
      c.header('X-RateLimit-Remaining', String(result.remaining))
      c.header('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)))
    }

    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds))
      return jsonError(c, 429, 'RATE_LIMITED', 'Rate limit exceeded. Try again later.')
    }

    await next()
  }
}
