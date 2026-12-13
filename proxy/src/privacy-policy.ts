import { escapeHtml, renderLegalDocument } from './site-layout.js'

export { renderLandingHtml } from './landing-page.js'

export const APP_NAME = 'tailpay'
export const PRIVACY_POLICY_UPDATED = '13 December 2026'
export const REPO_URL = 'https://github.com/GTU-Blockchain/tap-swap-pay'
export const ISSUES_URL = `${REPO_URL}/issues`

export interface PrivacyPolicySection {
  heading: string
  items: readonly string[]
}

export const PRIVACY_POLICY_INTRO =
  'tailpay is a non-custodial Solana Mobile payment app. We do not require accounts and we do not collect personal data.'

export const PRIVACY_POLICY_SECTIONS: readonly PrivacyPolicySection[] = [
  {
    heading: 'What we do not collect',
    items: [
      'No user accounts, names, email addresses, phone numbers, or contact lists.',
      'No analytics SDKs, advertising trackers, or crash-reporting services.',
      'No private keys or seed phrases — keys never leave your wallet app. All transactions are signed inside your wallet through Mobile Wallet Adapter (MWA).',
    ],
  },
  {
    heading: 'Network requests and third-party services',
    items: [
      'The app talks only to our proxy server and your wallet app via Mobile Wallet Adapter (plus external pages only when you explicitly tap a link, such as Solscan or CoinGecko, and token logo images returned by CoinGecko).',
      'Our proxy forwards allowlisted requests to CoinGecko (token prices, pool metrics, and fiat rates), Jupiter (swap quotes and swap instructions), and a Solana RPC provider (balances, transaction simulation, transaction broadcast, and payment confirmation).',
      'To fetch balances, quotes, and send transactions, your wallet public address, token mint addresses, balances, and payment details are sent through the proxy to those services. Any transaction you choose to send is public on the Solana blockchain.',
    ],
  },
  {
    heading: 'Proxy storage, caching, and logging',
    items: [
      'The proxy has no database and stores no persistent user records.',
      'The proxy keeps a short-lived in-memory cache for CoinGecko market and fiat responses (never wallet balances, swaps, or RPC calls) and in-memory per-IP rate limiting counters to prevent abuse.',
      'Our proxy application code does not log requests, wallet addresses, or transaction payloads. The proxy is hosted on Vercel, which may process standard HTTP request metadata and platform logs under Vercel policies.',
    ],
  },
  {
    heading: 'Camera',
    items: [
      'Camera access is used only on your device to scan Solana Pay QR codes. No photos or video are stored or uploaded.',
    ],
  },
  {
    heading: 'Data stored on your device',
    items: [
      'App settings (appearance/theme preference and the "Pay with SKR" toggle) and your local payment activity list (up to 50 recent live payments per wallet address, containing transaction signatures and payment summaries) are stored locally on your device using Android AsyncStorage. Practice-mode payments are not saved.',
      'Uninstalling the app or clearing app storage removes all locally stored settings and activity.',
    ],
  },
  {
    heading: 'Contact',
    items: [`Questions or privacy requests: open an issue at ${ISSUES_URL}.`],
  },
]

function linkifyHtml(text: string): string {
  const escaped = escapeHtml(text)
  return escaped.replaceAll(
    escapeHtml(ISSUES_URL),
    `<a href="${escapeHtml(ISSUES_URL)}" rel="noopener noreferrer">${escapeHtml(ISSUES_URL)}</a>`,
  )
}

export function renderPrivacyPolicyMarkdown(): string {
  const lines: string[] = [
    `# Privacy Policy — ${APP_NAME}`,
    '',
    `Last updated: ${PRIVACY_POLICY_UPDATED}`,
    '',
    PRIVACY_POLICY_INTRO,
  ]

  for (const section of PRIVACY_POLICY_SECTIONS) {
    lines.push('', `## ${section.heading}`, '')
    for (const item of section.items) {
      lines.push(`- ${item}`)
    }
  }

  lines.push('')
  return lines.join('\n')
}

export function renderPrivacyPolicyHtml(): string {
  const sectionsHtml = PRIVACY_POLICY_SECTIONS.map((section) => {
    const itemsHtml = section.items.map((item) => `              <li>${linkifyHtml(item)}</li>`).join('\n')
    return `          <section class="legal-section">\n            <h2>${escapeHtml(section.heading)}</h2>\n            <ul>\n${itemsHtml}\n            </ul>\n          </section>`
  }).join('\n')

  return renderLegalDocument({
    pageTitle: `Privacy Policy — ${APP_NAME}`,
    heading: `Privacy Policy — ${APP_NAME}`,
    updated: PRIVACY_POLICY_UPDATED,
    introHtml: escapeHtml(PRIVACY_POLICY_INTRO),
    sectionsHtml,
    activePath: '/privacy',
    description: PRIVACY_POLICY_INTRO,
  })
}
