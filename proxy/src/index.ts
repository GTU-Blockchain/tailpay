import { Hono } from 'hono'
import { createApp } from './create-app.js'
import { loadConfig } from './config.js'

// Vercel zero-config Hono entrypoint:
// Vercel detects a default-exported `Hono` instance in `src/index.ts` and injects
// configured environment variables into `process.env` at runtime (no dotenv needed).
const app = new Hono()
createApp(loadConfig(), { app })

export default app
