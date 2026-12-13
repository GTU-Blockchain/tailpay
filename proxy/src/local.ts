import 'dotenv/config'
import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { createApp } from './create-app.js'
import { loadConfig } from './config.js'
import { createLocalClientIpResolver } from './rate-limit.js'

const config = loadConfig()

const app = createApp(config, {
  getClientIp: createLocalClientIpResolver((c) => getConnInfo(c).remote.address),
})

serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    // Log only non-sensitive readiness flags; never log API keys or RPC URLs.
    console.log(
      `[proxy] listening on http://localhost:${info.port} ` +
        `(coingecko=${Boolean(config.coingeckoApiKey)}, ` +
        `jupiter=${Boolean(config.jupiterApiKey)}, ` +
        `rpc=${Boolean(config.solanaRpcUrl)})`,
    )
  },
)
