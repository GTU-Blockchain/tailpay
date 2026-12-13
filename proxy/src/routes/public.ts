import { Hono, type Context } from 'hono'
import { APP_ICON_PNG_BYTES } from '../icon-data.js'
import { renderLandingHtml, renderPrivacyPolicyHtml } from '../privacy-policy.js'
import { buildHtmlCsp } from '../security-headers.js'
import { renderTermsOfServiceHtml } from '../terms-of-service.js'

export const ANDROID_PACKAGE_NAME = 'com.gtublockchain.tailpay'

/**
 * SHA-256 certificate fingerprint of the Android release keystore (`tailpay-release.keystore`).
 * Public value served at `/.well-known/assetlinks.json`.
 */
export const ANDROID_RELEASE_CERT_SHA256 =
  '24:93:12:9C:2A:3D:4E:7A:1E:CF:5A:AC:B0:60:01:16:1E:12:84:B3:89:3D:47:64:2F:70:97:D1:18:47:42:61'

export interface DigitalAssetLinkStatement {
  relation: readonly string[]
  target: {
    namespace: 'android_app'
    package_name: string
    sha256_cert_fingerprints: readonly string[]
  }
}

export function buildAssetLinks(): DigitalAssetLinkStatement[] {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE_NAME,
        sha256_cert_fingerprints: [ANDROID_RELEASE_CERT_SHA256],
      },
    },
  ]
}

function sendPublicHtml(c: Context, html: string): Response {
  c.header('Cache-Control', 'public, max-age=300')
  c.header('Content-Security-Policy', buildHtmlCsp(html))
  return c.html(html, 200)
}

export function createPublicRoutes(): Hono {
  const app = new Hono()

  app.get('/', (c) => sendPublicHtml(c, renderLandingHtml()))

  app.get('/privacy', (c) => sendPublicHtml(c, renderPrivacyPolicyHtml()))

  app.get('/terms', (c) => sendPublicHtml(c, renderTermsOfServiceHtml()))

  app.get('/icon.png', () => {
    const body = new Uint8Array(APP_ICON_PNG_BYTES)
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400',
      },
    })
  })

  app.get('/.well-known/assetlinks.json', (c) => {
    c.header('Cache-Control', 'public, max-age=300')
    return c.json(buildAssetLinks(), 200)
  })

  return app
}
