interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export interface TtlCacheOptions {
  maxEntries?: number
  now?: () => number
}

export class TtlCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>()
  private readonly maxEntries: number
  private readonly now: () => number

  constructor(options: TtlCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? 500
    this.now = options.now ?? (() => Date.now())
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined

    if (this.now() >= entry.expiresAt) {
      this.store.delete(key)
      return undefined
    }

    return entry.value
  }

  set(key: string, value: T, ttlSeconds: number): void {
    if (ttlSeconds <= 0) return

    const expiresAt = this.now() + ttlSeconds * 1000
    if (this.store.has(key)) {
      this.store.delete(key)
    } else if (this.store.size >= this.maxEntries) {
      this.evict()
    }

    this.store.set(key, { value, expiresAt })
  }

  clear(): void {
    this.store.clear()
  }

  get size(): number {
    return this.store.size
  }

  private evict(): void {
    const currentTime = this.now()
    for (const [key, entry] of this.store.entries()) {
      if (currentTime >= entry.expiresAt) {
        this.store.delete(key)
      }
    }

    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey)
      }
    }
  }
}
