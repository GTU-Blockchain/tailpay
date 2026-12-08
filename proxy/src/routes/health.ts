import { Hono } from 'hono'
import type { ProxyConfig } from '../config.js'
import type { HealthResponse } from '../contract.js'

export function createHealthRoutes(config: ProxyConfig, startedAtMs: number, now: () => number): Hono {
  const app = new Hono()

  app.get('/health', (c) => {
    const body: HealthResponse = {
      status: 'ok',
      uptimeSeconds: Math.max(0, Math.floor((now() - startedAtMs) / 1000)),
      services: {
        coingecko: Boolean(config.coingeckoApiKey),
        jupiter: Boolean(config.jupiterApiKey),
        rpc: Boolean(config.solanaRpcUrl),
      },
    }
    c.header('Cache-Control', 'no-store')
    return c.json(body, 200)
  })

  return app
}
