import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'
import { createApp } from '../src/create-app.js'
import {
  ISSUES_URL,
  PRIVACY_POLICY_SECTIONS,
  PRIVACY_POLICY_UPDATED,
  REPO_URL,
  renderPrivacyPolicyMarkdown,
} from '../src/privacy-policy.js'
import {
  TERMS_OF_SERVICE_SECTIONS,
  TERMS_OF_SERVICE_UPDATED,
  renderTermsOfServiceMarkdown,
} from '../src/terms-of-service.js'
import { ANDROID_PACKAGE_NAME, ANDROID_RELEASE_CERT_SHA256 } from '../src/routes/public.js'
import { COINGECKO_URL, SITE_RELEASES_URL, SITE_REPO_URL, SITE_X_URL } from '../src/site-layout.js'

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

describe('public store and wallet identity routes', () => {
  it('GET / renders a landing HTML page with links to /privacy, /terms, GitHub, X, and CoinGecko attribution', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('tailpay')
    expect(html).toContain('Pay anyone with any coin in your wallet.')
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('href="/terms"')
    expect(html).toContain(`href="${SITE_REPO_URL}"`)
    expect(html).toContain(`href="${SITE_RELEASES_URL}"`)
    expect(html).toContain(`href="${SITE_X_URL}"`)
    expect(html).toContain(`href="${COINGECKO_URL}"`)
    expect(html).toContain('Data by')
    expect(html).toContain('CoinGecko')
  })

  it('GET / renders the interactive coin-card slot demo with card buttons, push button, and aria-live region', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/')

    expect(res.status).toBe(200)
    const html = await res.text()

    expect(html).toContain('data-slot-demo')
    expect(html).toContain('class="slot-housing"')
    expect(html).toContain('Push card up into slot')
    expect(html).not.toContain('<div class="card-deck-panel" aria-hidden="true">')

    const cardButtons = html.match(/<button[^>]*data-slot-card[^>]*>/g) ?? []
    expect(cardButtons).toHaveLength(3)
    expect(cardButtons.some((tag) => tag.includes('data-coin="USDC"') && tag.includes('type="button"'))).toBe(true)
    expect(cardButtons.some((tag) => tag.includes('data-coin="BONK"') && tag.includes('aria-pressed="true"'))).toBe(
      true,
    )
    expect(cardButtons.some((tag) => tag.includes('data-coin="JUP"') && tag.includes('type="button"'))).toBe(true)

    expect(html).toMatch(/<button[^>]*data-slot-push[^>]*>[\s\S]*?Push[\s\S]*?into slot[\s\S]*?<\/button>/)
    expect(html).toMatch(/<button[^>]*data-slot-reset[^>]*>[\s\S]*?Try another card[\s\S]*?<\/button>/)
    expect(html).toMatch(/aria-live="polite"[^>]*data-slot-live/)

    const deckStart = html.indexOf('data-slot-demo')
    const deckEnd = html.indexOf('class="features-grid"')
    expect(deckStart).toBeGreaterThan(-1)
    expect(deckEnd).toBeGreaterThan(deckStart)
    expect(html.slice(deckStart, deckEnd)).not.toContain('coin-watermark')
  })

  it('GET /privacy renders the privacy policy HTML and matches PRIVACY.md', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/privacy')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('Privacy Policy — tailpay')
    expect(html).toContain(PRIVACY_POLICY_UPDATED)
    expect(html).toContain(ISSUES_URL)
    expect(html).toContain('href="/terms"')
    for (const section of PRIVACY_POLICY_SECTIONS) {
      expect(html).toContain(section.heading)
    }

    const privacyMdPath = resolve(import.meta.dirname, '../../PRIVACY.md')
    const privacyMd = readFileSync(privacyMdPath, 'utf8')
    expect(privacyMd).toBe(renderPrivacyPolicyMarkdown())
  })

  it('GET /terms renders the terms of service HTML and matches TERMS.md', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/terms')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('Terms of Service — tailpay')
    expect(html).toContain(TERMS_OF_SERVICE_UPDATED)
    expect(html).toContain(REPO_URL)
    expect(html).toContain(ISSUES_URL)
    expect(html).toContain('href="/privacy"')
    for (const section of TERMS_OF_SERVICE_SECTIONS) {
      expect(html).toContain(section.heading)
    }

    const termsMdPath = resolve(import.meta.dirname, '../../TERMS.md')
    const termsMd = readFileSync(termsMdPath, 'utf8')
    expect(termsMd).toBe(renderTermsOfServiceMarkdown())
  })

  it('GET /icon.png serves the bundled PNG icon matching proxy/assets/icon.png', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/icon.png')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_MAGIC_BYTES)

    const diskIconPath = resolve(import.meta.dirname, '../assets/icon.png')
    const diskBytes = new Uint8Array(readFileSync(diskIconPath))
    expect(bytes).toEqual(diskBytes)
  })

  it('GET /.well-known/assetlinks.json returns valid Android Digital Asset Links JSON', async () => {
    const app = createApp(loadConfig({}))
    const res = await app.request('/.well-known/assetlinks.json')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')

    const body = (await res.json()) as unknown
    expect(body).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
        target: {
          namespace: 'android_app',
          package_name: ANDROID_PACKAGE_NAME,
          sha256_cert_fingerprints: [ANDROID_RELEASE_CERT_SHA256],
        },
      },
    ])
    expect(ANDROID_PACKAGE_NAME).toBe('com.gtublockchain.tailpay')
  })

  it('serves public routes outside the rate limiter', async () => {
    const app = createApp(loadConfig({ RATE_LIMIT_PER_MIN: '1' }))
    const paths = ['/', '/privacy', '/terms', '/icon.png', '/.well-known/assetlinks.json']

    for (const path of paths) {
      for (let i = 0; i < 3; i++) {
        const res = await app.request(path, { headers: { 'x-real-ip': '203.0.113.10' } })
        expect(res.status).toBe(200)
        expect(res.headers.get('x-ratelimit-limit')).toBeNull()
      }
    }
  })
})
