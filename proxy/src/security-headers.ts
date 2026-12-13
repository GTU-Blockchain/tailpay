import { createHash } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'

const INLINE_SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi

/**
 * Computes CSP `'sha256-...'` hashes for every non-empty inline `<script>` tag in an HTML document.
 * Allows inline scripts (such as the landing page card-push demo) without `'unsafe-inline'`.
 */
export function extractInlineScriptHashes(html: string): string[] {
  const hashes: string[] = []
  const seen = new Set<string>()
  for (const match of html.matchAll(INLINE_SCRIPT_RE)) {
    const attrs = match[1] ?? ''
    const body = match[2] ?? ''
    if (/\bsrc\s*=/i.test(attrs)) continue
    if (body.length === 0) continue
    const digest = createHash('sha256').update(body, 'utf8').digest('base64')
    const token = `'sha256-${digest}'`
    if (!seen.has(token)) {
      seen.add(token)
      hashes.push(token)
    }
  }
  return hashes
}

/**
 * Builds the Content-Security-Policy header for public HTML pages (`/`, `/privacy`, `/terms`).
 * - Locks down scripts to exact SHA-256 hashes of inline scripts present in the document (or `'none'`).
 * - Permits inline styles/style attributes and Google Fonts stylesheets/woff2 files.
 * - Permits same-origin images (`/icon.png`) and GitHub raw store screenshots.
 * - Blocks framing (`frame-ancestors 'none'`), plugins, forms, base hijacking, and network fetches.
 */
export function buildHtmlCsp(html: string): string {
  const scriptHashes = extractInlineScriptHashes(html)
  const scriptSrc = scriptHashes.length > 0 ? scriptHashes.join(' ') : "'none'"
  return [
    "default-src 'none'",
    `script-src ${scriptSrc}`,
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' https://raw.githubusercontent.com",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/**
 * Global security headers middleware applied to every proxy response (HTML, JSON, PNG, errors).
 */
export function createSecurityHeadersMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    await next()
    c.res.headers.set('X-Content-Type-Options', 'nosniff')
    c.res.headers.set('Referrer-Policy', 'no-referrer')
    c.res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    c.res.headers.set('X-Frame-Options', 'DENY')
  }
}
