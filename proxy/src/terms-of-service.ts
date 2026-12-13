import { APP_NAME, ISSUES_URL, REPO_URL } from './privacy-policy.js'
import { escapeHtml, renderLegalDocument } from './site-layout.js'

export const TERMS_OF_SERVICE_UPDATED = '13 December 2026'

export interface TermsSection {
  heading: string
  items: readonly string[]
}

export const TERMS_OF_SERVICE_INTRO = `tailpay is free, open-source (${REPO_URL}), non-custodial Solana Mobile software. By using tailpay, you agree to these terms.`

export const TERMS_OF_SERVICE_SECTIONS: readonly TermsSection[] = [
  {
    heading: 'Non-custodial software and your responsibility',
    items: [
      'tailpay does not hold your funds, custody your assets, or have access to your private keys or seed phrases.',
      'You review and sign every transaction inside your own wallet app via Mobile Wallet Adapter (MWA), and you are solely responsible for every transaction you approve.',
      'Blockchain transactions on Solana are irreversible. Once signed and broadcast, tailpay cannot cancel, reverse, or refund a payment or swap.',
    ],
  },
  {
    heading: 'Quotes, market data, and token risk',
    items: [
      'Swap quotes and routes are provided by Jupiter, and token prices, fiat rates, and risk labels are derived from CoinGecko data.',
      'All prices, swap estimates, rankings, and risk labels are informational only, may be inaccurate, incomplete, or delayed, and do not constitute financial, investment, or legal advice.',
      'Digital asset prices are volatile, and actual swap execution amounts may differ from estimates due to market movement, liquidity, slippage, or network fees.',
    ],
  },
  {
    heading: 'Practice mode and live payment limits',
    items: [
      'Practice mode simulates transactions using live quotes without broadcasting them or spending funds.',
      'Live payments may be limited to a per-payment USDC safety cap configured in the app (shown in Settings). Practice mode has no payment cap.',
    ],
  },
  {
    heading: 'Third-party services',
    items: [
      'tailpay relies on third-party services including Jupiter, CoinGecko, Solana RPC providers, and your chosen wallet app. Each third-party service is governed by its own terms and policies, and we are not responsible for their availability or behavior.',
    ],
  },
  {
    heading: 'Compliance with local laws',
    items: [
      'You are responsible for ensuring that your use of tailpay and digital assets complies with all laws and regulations applicable in your jurisdiction.',
    ],
  },
  {
    heading: 'No warranty and limitation of liability',
    items: [
      'tailpay is provided "as is" and "as available" without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or non-infringement.',
      'To the fullest extent permitted by law, the tailpay contributors are not liable for any indirect, incidental, special, consequential, or financial losses arising from your use of the app, including lost funds, failed or delayed transactions, slippage, or third-party service outages.',
    ],
  },
  {
    heading: 'Changes and contact',
    items: [
      'We may update these Terms of Service from time to time. Updated terms take effect when posted on this page with a revised date.',
      `Questions or feedback: open an issue at ${ISSUES_URL}.`,
    ],
  },
]

function linkifyHtml(text: string): string {
  const urls = [ISSUES_URL, REPO_URL]
  const pattern = new RegExp(urls.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  let result = ''
  let lastIndex = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    result += escapeHtml(text.slice(lastIndex, index))
    const url = escapeHtml(match[0])
    result += `<a href="${url}" rel="noopener noreferrer">${url}</a>`
    lastIndex = index + match[0].length
  }
  result += escapeHtml(text.slice(lastIndex))
  return result
}

export function renderTermsOfServiceMarkdown(): string {
  const lines: string[] = [
    `# Terms of Service — ${APP_NAME}`,
    '',
    `Last updated: ${TERMS_OF_SERVICE_UPDATED}`,
    '',
    TERMS_OF_SERVICE_INTRO,
  ]

  for (const section of TERMS_OF_SERVICE_SECTIONS) {
    lines.push('', `## ${section.heading}`, '')
    for (const item of section.items) {
      lines.push(`- ${item}`)
    }
  }

  lines.push('')
  return lines.join('\n')
}

export function renderTermsOfServiceHtml(): string {
  const sectionsHtml = TERMS_OF_SERVICE_SECTIONS.map((section) => {
    const itemsHtml = section.items.map((item) => `              <li>${linkifyHtml(item)}</li>`).join('\n')
    return `          <section class="legal-section">\n            <h2>${escapeHtml(section.heading)}</h2>\n            <ul>\n${itemsHtml}\n            </ul>\n          </section>`
  }).join('\n')

  return renderLegalDocument({
    pageTitle: `Terms of Service — ${APP_NAME}`,
    heading: `Terms of Service — ${APP_NAME}`,
    updated: TERMS_OF_SERVICE_UPDATED,
    introHtml: linkifyHtml(TERMS_OF_SERVICE_INTRO),
    sectionsHtml,
    activePath: '/terms',
    description: 'Terms of Service for tailpay, a free, open-source, non-custodial Solana Mobile payment app.',
  })
}
