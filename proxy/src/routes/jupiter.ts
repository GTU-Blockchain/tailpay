import { Hono } from 'hono'
import type { ProxyConfig } from '../config.js'
import type { JupBuildResponse } from '../contract.js'
import { ProxyError } from '../errors.js'
import { type FetchLike, fetchUpstreamJson } from '../upstream.js'
import {
  assertSolanaAddress,
  assertU64PositiveIntegerString,
  parseOptionalMaxAccounts,
  parseOptionalSlippageBps,
  USDC_MAINNET_MINT,
} from '../validation.js'

export interface JupiterRouteDeps {
  config: ProxyConfig
  fetchFn: FetchLike
}

export function createJupiterRoutes({ config, fetchFn }: JupiterRouteDeps): Hono {
  const app = new Hono()

  /**
   * GET /jup/build
   * Forwards to Jupiter Swap V2 GET /swap/v2/build (ExactIn to mainnet USDC only, never cached).
   * /order is intentionally not exposed.
   */
  app.get('/jup/build', async (c) => {
    if (!config.jupiterApiKey) {
      throw new ProxyError(503, 'UPSTREAM_NOT_CONFIGURED', 'JUPITER_API_KEY is not configured')
    }

    const swapMode = c.req.query('swapMode')?.trim()
    if (swapMode && swapMode !== 'ExactIn') {
      throw new ProxyError(400, 'BAD_REQUEST', 'Only ExactIn swaps are supported')
    }

    const taker = assertSolanaAddress(c.req.query('taker'), 'taker')
    const inputMint = assertSolanaAddress(c.req.query('inputMint'), 'inputMint')
    const outputMint = assertSolanaAddress(c.req.query('outputMint'), 'outputMint')
    if (outputMint !== USDC_MAINNET_MINT) {
      throw new ProxyError(400, 'BAD_REQUEST', `outputMint must be mainnet USDC (${USDC_MAINNET_MINT})`)
    }
    if (inputMint === outputMint) {
      throw new ProxyError(400, 'BAD_REQUEST', 'inputMint must differ from outputMint')
    }
    const amount = assertU64PositiveIntegerString(c.req.query('amount'), 'amount')
    const slippageBps = parseOptionalSlippageBps(c.req.query('slippageBps'))
    const maxAccounts = parseOptionalMaxAccounts(c.req.query('maxAccounts'))

    const searchParams = new URLSearchParams({
      taker,
      inputMint,
      outputMint,
      amount,
    })
    if (slippageBps !== undefined) {
      searchParams.set('slippageBps', slippageBps)
    }
    if (maxAccounts !== undefined) {
      searchParams.set('maxAccounts', maxAccounts)
    }

    const url = `${config.jupiterApiBase}/swap/v2/build?${searchParams.toString()}`

    const upstream = await fetchUpstreamJson<JupBuildResponse>({
      url,
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-key': config.jupiterApiKey,
      },
      timeoutMs: config.upstreamTimeoutMs,
      serviceName: 'Jupiter',
      fetchFn,
    })

    c.header('Cache-Control', 'no-store')
    return c.json(upstream, 200)
  })

  return app
}
