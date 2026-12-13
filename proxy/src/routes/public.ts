import { Hono } from 'hono'
import { APP_ICON_PNG_BYTES } from '../icon-data.js'
import { renderLandingHtml, renderPrivacyPolicyHtml } from '../privacy-policy.js'

export const ANDROID_PACKAGE_NAME = 'com.gtublockchain.tailpay'

/**
 * SHA-256 certificate fingerprint of the Android release keystore (`tailpay-release.keystore`).
 * Public value served at `/.well-known/assetlinks.json`; fill in once the release keystore is created.
 */
export const ANDROID_RELEASE_CERT_SHA256 = 'TODO:RELEASE_CERT_SHA256'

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
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE_NAME,
        sha256_cert_fingerprints: [ANDROID_RELEASE_CERT_SHA256],
      },
    },
  ]
}

export function createPublicRoutes(): Hono {
  const app = new Hono()

  app.get('/', (c) => {
    c.header('Cache-Control', 'public, max-age=300')
    return c.html(renderLandingHtml(), 200)
  })

  app.get('/privacy', (c) => {
    c.header('Cache-Control', 'public, max-age=300')
    return c.html(renderPrivacyPolicyHtml(), 200)
  })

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
