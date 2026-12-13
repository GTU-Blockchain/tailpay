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

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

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
    const itemsHtml = section.items.map((item) => `        <li>${linkifyHtml(item)}</li>`).join('\n')
    return `      <section>\n        <h2>${escapeHtml(section.heading)}</h2>\n        <ul>\n${itemsHtml}\n        </ul>\n      </section>`
  }).join('\n')

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Privacy Policy — ${APP_NAME}</title>
    <link rel="icon" type="image/png" href="/icon.png" />
    <style>
      :root {
        color-scheme: light dark;
      }
      body {
        margin: 0;
        padding: 24px 16px 48px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        line-height: 1.6;
        color: #14171c;
        background: #f5f6f8;
      }
      @media (prefers-color-scheme: dark) {
        body {
          color: #eef1f5;
          background: #14171c;
        }
        main {
          background: #1c2028;
          border-color: #2b313d;
        }
        .meta,
        footer {
          color: #9ba4b4;
        }
        a {
          color: #ff9a4d;
        }
      }
      main {
        max-width: 680px;
        margin: 0 auto;
        padding: 28px 24px;
        background: #ffffff;
        border: 1px solid #e1e5eb;
        border-radius: 16px;
      }
      header {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 12px;
      }
      header img {
        width: 40px;
        height: 40px;
        border-radius: 10px;
      }
      h1 {
        margin: 0;
        font-size: 1.5rem;
        line-height: 1.25;
      }
      h2 {
        margin: 24px 0 8px;
        font-size: 1.1rem;
      }
      .meta {
        margin: 0 0 16px;
        font-size: 0.9rem;
        color: #5a6475;
      }
      ul {
        margin: 0;
        padding-left: 20px;
      }
      li {
        margin-bottom: 8px;
      }
      a {
        color: #c95200;
        word-break: break-word;
      }
      footer {
        margin-top: 28px;
        padding-top: 16px;
        border-top: 1px solid #e1e5eb;
        font-size: 0.9rem;
        color: #5a6475;
      }
    </style>
  </head>
  <body>
    <main>
      <header>
        <img src="/icon.png" alt="${APP_NAME} icon" width="40" height="40" />
        <h1>Privacy Policy — ${APP_NAME}</h1>
      </header>
      <p class="meta">Last updated: ${escapeHtml(PRIVACY_POLICY_UPDATED)}</p>
      <p>${escapeHtml(PRIVACY_POLICY_INTRO)}</p>
${sectionsHtml}
      <footer>
        <a href="/">Home</a> · <a href="/terms">Terms of Service</a> · <a href="${escapeHtml(REPO_URL)}" rel="noopener noreferrer">GitHub</a>
      </footer>
    </main>
  </body>
</html>
`
}

export function renderLandingHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${APP_NAME}</title>
    <link rel="icon" type="image/png" href="/icon.png" />
    <style>
      :root {
        color-scheme: light dark;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        line-height: 1.5;
        color: #14171c;
        background: #f5f6f8;
      }
      @media (prefers-color-scheme: dark) {
        body {
          color: #eef1f5;
          background: #14171c;
        }
        main {
          background: #1c2028;
          border-color: #2b313d;
        }
        p {
          color: #b4bdcc;
        }
        a {
          color: #ff9a4d;
        }
      }
      main {
        max-width: 460px;
        width: 100%;
        padding: 32px 24px;
        text-align: center;
        background: #ffffff;
        border: 1px solid #e1e5eb;
        border-radius: 16px;
      }
      img {
        width: 72px;
        height: 72px;
        border-radius: 16px;
        margin-bottom: 12px;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 1.75rem;
      }
      p {
        margin: 0 0 20px;
        color: #4a5363;
      }
      nav {
        display: flex;
        justify-content: center;
        gap: 18px;
        font-weight: 500;
      }
      a {
        color: #c95200;
        text-decoration: none;
      }
      a:hover {
        text-decoration: underline;
      }
    </style>
  </head>
  <body>
    <main>
      <img src="/icon.png" alt="${APP_NAME} icon" width="72" height="72" />
      <h1>${APP_NAME}</h1>
      <p>Pay any Solana Pay QR code with any coin in your wallet — swap and exact USDC payment in one signature.</p>
      <nav>
        <a href="/privacy">Privacy Policy</a>
        <a href="/terms">Terms of Service</a>
        <a href="${escapeHtml(REPO_URL)}" rel="noopener noreferrer">GitHub</a>
      </nav>
    </main>
  </body>
</html>
`
}
