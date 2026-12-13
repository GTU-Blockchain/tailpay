import {
  escapeHtml,
  renderFiveDashMotif,
  renderSiteDocument,
  SITE_RELEASES_URL,
  SITE_REPO_URL,
  STORE_SCREENSHOT_BASE,
} from './site-layout.js'

interface StepItem {
  number: string
  colorClass: string
  title: string
  body: string
}

interface FeatureItem {
  title: string
  body: string
  iconBg: string
  iconSvg: string
}

interface ScreenshotItem {
  file: string
  label: string
  caption: string
  alt: string
}

const STEPS: readonly StepItem[] = [
  {
    number: '01',
    colorClass: 'step-orange',
    title: 'Scan',
    body: 'Point at any Solana Pay QR code at checkout or paste a payment link.',
  },
  {
    number: '02',
    colorClass: 'step-blue',
    title: 'See the cheapest coin and why',
    body: 'tailpay compares live Jupiter quotes with CoinGecko liquidity, volume, and risk data.',
  },
  {
    number: '03',
    colorClass: 'step-green',
    title: 'One approval in your wallet',
    body: 'Push the coin card into the slot and sign once via Mobile Wallet Adapter.',
  },
  {
    number: '04',
    colorClass: 'step-yellow',
    title: 'They get exact USDC',
    body: 'Swap and payment execute in one atomic transaction, with leftover change returned to you.',
  },
]

const FEATURES: readonly FeatureItem[] = [
  {
    title: 'CoinGecko-powered ranking & risk labels',
    body: 'Ranks your tokens by swap cost and explains every Low, Medium, or High risk rating using liquidity, 24h volume, and 24h movement.',
    iconBg: '#F06A1A',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V10"/><path d="M18 20V4"/><path d="M6 20v-4"/></svg>',
  },
  {
    title: 'Swap + payment in one atomic transaction',
    body: 'Routes through Jupiter to convert your chosen coin and deliver exact USDC to the recipient in a single on-chain transaction.',
    iconBg: '#1A5DC8',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>',
  },
  {
    title: 'Practice mode on by default',
    body: 'Simulates real quotes without broadcasting or spending funds so you can explore the full checkout flow safely before going live.',
    iconBg: '#17523C',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
  },
  {
    title: 'Split across two coins',
    body: 'When no single token balance is enough to cover the bill, tailpay combines two coins from your wallet automatically.',
    iconBg: '#D96D66',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="10" rx="2.5"/><path d="M8 19h11a2 2 0 0 0 2-2V9"/></svg>',
  },
  {
    title: 'Request money in your own currency',
    body: 'Type an amount in TRY, USD, or EUR using a live CoinGecko rate to generate a Solana Pay QR code that pays you in USDC.',
    iconBg: '#C48A08',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3z"/><path d="M18 18h3v3h-3z"/><path d="M14 20h1"/><path d="M20 14h1"/></svg>',
  },
  {
    title: 'Keys never leave your wallet',
    body: 'Non-custodial and built for Solana Seeker with Mobile Wallet Adapter. No accounts, no analytics trackers, and no seed phrases.',
    iconBg: '#465066',
    iconSvg:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="10" rx="2.5"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  },
]

const SCREENSHOTS: readonly ScreenshotItem[] = [
  {
    file: '01-home.png',
    label: 'Home',
    caption: 'Wallet balance, tokens, and quick Pay or Request actions.',
    alt: 'tailpay Home screen showing total wallet balance, USDC, JUP, BONK, and SOL balances, and Pay and Request buttons',
  },
  {
    file: '02-choose-recommended.png',
    label: 'Pick a coin',
    caption: 'Cheapest coin ranked with CoinGecko liquidity and risk breakdown.',
    alt: 'tailpay coin chooser screen recommending BONK on an orange matte card with a Low risk badge and CoinGecko rating breakdown',
  },
  {
    file: '03-confirm.png',
    label: 'Push into slot',
    caption: 'Slide your coin card up into the slot with Practice mode ready.',
    alt: 'tailpay confirmation screen showing a BONK coin card below a recessed payment slot in Practice mode',
  },
  {
    file: '04-paid.png',
    label: 'Receipt',
    caption: 'Exact USDC delivered, change returned, and a Solscan link.',
    alt: 'tailpay paid receipt screen confirming 0.25 USDC delivered to Corner Cafe, BONK spent, USDC change returned, and Solscan link',
  },
  {
    file: '05-request-qr.png',
    label: 'Request in fiat',
    caption: 'Enter TRY, USD, or EUR with a live CoinGecko rate to receive USDC.',
    alt: 'tailpay request screen showing a Solana Pay QR code for 250.00 TRY converted to 4.89 USDC with a live CoinGecko rate',
  },
]

const DOWNLOAD_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>'

const GITHUB_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.21-3.37-1.21-.45-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.31.1-2.73 0 0 .84-.28 2.75 1.05a9.35 9.35 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2z"/></svg>'

const LANDING_CSS = `
.hero {
  position: relative;
  overflow-x: clip;
  padding: 56px 0 44px;
}

.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  align-items: center;
  gap: 48px;
}

.hero-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 13px;
  border-radius: 999px;
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--muted);
  margin-bottom: 20px;
}

.eyebrow-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tail-orange);
  flex-shrink: 0;
}

.hero h1 {
  margin: 0 0 18px;
  font-size: clamp(2.25rem, 4.5vw, 3.45rem);
  font-weight: 800;
  line-height: 1.08;
  letter-spacing: -0.03em;
  color: var(--ink);
}

.hero-dashes {
  margin-bottom: 20px;
}

.hero-lead {
  margin: 0 0 28px;
  max-width: 540px;
  font-size: 1.1rem;
  line-height: 1.62;
  color: var(--muted);
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.hero-note {
  margin: 14px 0 0;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--muted);
}

/* Hero phone + matte coin card composition */
.hero-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 510px;
  padding: 12px 0;
}

.hero-glow {
  position: absolute;
  inset: 8% 4%;
  border-radius: 50%;
  background:
    radial-gradient(circle at 38% 42%, var(--hero-glow-orange), transparent 60%),
    radial-gradient(circle at 70% 62%, var(--hero-glow-blue), transparent 58%);
  filter: blur(22px);
  pointer-events: none;
}

.phone-frame {
  position: relative;
  z-index: 3;
  width: 256px;
  padding: 9px;
  border-radius: 36px;
  background: #0e1014;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: var(--shadow-phone);
}

.phone-screen {
  border-radius: 28px;
  overflow: hidden;
  background: #e4e7ea;
}

.phone-screen img {
  width: 100%;
  height: auto;
  display: block;
}

/* Matte physical coin cards modeled on app/src/tailpay/components/CoinCard.tsx */
.coin-card {
  position: relative;
  border-radius: 16px;
  padding: 15px 16px 16px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-shadow: var(--shadow-card);
  user-select: none;
}

.coin-card::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--card-bevel, rgba(255, 255, 255, 0.24));
}

.coin-card-bonk {
  background: #f06a1a;
  color: #151210;
  --card-sub: #2b180b;
  --card-bevel: rgba(255, 255, 255, 0.34);
}

.coin-card-jup {
  background: #114d3a;
  color: #f7faf8;
  --card-sub: #c8e2d7;
  --card-bevel: rgba(255, 255, 255, 0.2);
}

.coin-card-usdc {
  background: #1a5dc8;
  color: #ffffff;
  --card-sub: #dce9fe;
  --card-bevel: rgba(255, 255, 255, 0.24);
}

.coin-card-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  position: relative;
  z-index: 2;
}

.coin-name {
  font-size: 1rem;
  font-weight: 800;
  letter-spacing: -0.015em;
  line-height: 1.1;
}

.coin-fiat {
  font-family: var(--font-num);
  font-size: 0.9rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.coin-bottom {
  position: relative;
  z-index: 2;
}

.coin-figure {
  font-family: var(--font-num);
  font-size: 1.48rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.08;
  font-variant-numeric: tabular-nums;
}

.coin-unit {
  font-family: var(--font-text);
  font-size: 0.85rem;
  font-weight: 800;
  margin-left: 3px;
}

.coin-sub {
  margin-top: 5px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--card-sub);
}

.coin-watermark {
  position: absolute;
  right: -8px;
  bottom: -14px;
  font-family: var(--font-text);
  font-size: 3.4rem;
  font-weight: 800;
  letter-spacing: -0.045em;
  line-height: 0.9;
  opacity: 0.14;
  pointer-events: none;
}

.risk-badge {
  display: inline-flex;
  align-items: center;
  margin-top: 7px;
  padding: 2px 9px;
  border-radius: 999px;
  background: #1b6b34;
  color: #ffffff;
  border: 1.5px solid #ffffff;
  font-size: 0.75rem;
  font-weight: 800;
  line-height: 1.3;
}

.hero-card {
  position: absolute;
  width: 196px;
  height: 122px;
  z-index: 2;
}

.hero-card-left {
  left: -4px;
  bottom: 58px;
  transform: rotate(-9deg);
}

.hero-card-right {
  right: -4px;
  top: 66px;
  transform: rotate(9deg);
  text-align: right;
}

.hero-card-right .coin-card-top {
  flex-direction: row-reverse;
}

.hero-card-right .coin-watermark {
  right: auto;
  left: -8px;
}

/* Section rhythm */
.section {
  padding: 56px 0;
}

.section-header {
  max-width: 640px;
  margin-bottom: 32px;
}

.section-kicker {
  margin: 0 0 8px;
  font-size: 0.82rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--link);
}

.section-title {
  margin: 0 0 10px;
  font-size: clamp(1.65rem, 3vw, 2.25rem);
  font-weight: 800;
  line-height: 1.18;
  letter-spacing: -0.025em;
}

.section-sub {
  margin: 0;
  font-size: 1.02rem;
  color: var(--muted);
}

/* How it works */
.steps-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.step-card {
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 18px;
  padding: 22px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 28px;
  border-radius: 999px;
  font-family: var(--font-num);
  font-size: 0.82rem;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.step-orange { background: #f06a1a; color: #151210; }
.step-blue { background: #1a5dc8; color: #ffffff; }
.step-green { background: #17523c; color: #ffffff; }
.step-yellow { background: #f2b82e; color: #151210; }

.step-card h3 {
  margin: 0;
  font-size: 1.06rem;
  font-weight: 800;
  line-height: 1.28;
  letter-spacing: -0.015em;
}

.step-card p {
  margin: 0;
  font-size: 0.93rem;
  line-height: 1.55;
  color: var(--muted);
}

/* Tactile card-fan + slot centerpiece */
.card-deck-panel {
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 24px;
  padding: 32px 24px 36px;
  margin-bottom: 24px;
  overflow: hidden;
  text-align: center;
}

.slot-housing {
  max-width: 340px;
  margin: 0 auto 14px;
  height: 12px;
  border-radius: 999px;
  background: var(--slot-cavity);
  border-top: 1px solid var(--slot-rim-top);
  border-bottom: 1.5px solid var(--slot-rim-bottom);
  box-shadow: inset 0 4px 8px rgba(0, 0, 0, 0.72);
}

.slot-cue {
  margin: 0 0 26px;
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--muted);
}

.deck-fan {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 0 8px;
}

.deck-card {
  width: 248px;
  height: 148px;
  text-align: left;
  flex-shrink: 0;
}

.deck-card-left {
  transform: translateX(10px) translateY(12px) rotate(-6deg) scale(0.94);
  z-index: 1;
}

.deck-card-center {
  z-index: 3;
  transform: translateY(-2px);
}

.deck-card-right {
  transform: translateX(-10px) translateY(12px) rotate(6deg) scale(0.94);
  z-index: 2;
  text-align: right;
}

.deck-card-right .coin-card-top {
  flex-direction: row-reverse;
}

.deck-card-right .coin-watermark {
  right: auto;
  left: -8px;
}

/* Features grid */
.features-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.feature-card {
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 18px;
  padding: 22px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.feature-icon {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.feature-card h3 {
  margin: 0;
  font-size: 1.04rem;
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: -0.015em;
}

.feature-card p {
  margin: 0;
  font-size: 0.93rem;
  line-height: 1.58;
  color: var(--muted);
}

/* Screenshots strip */
.shots-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 16px;
}

.shot-item {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.shot-frame {
  padding: 6px;
  border-radius: 22px;
  background: #0e1014;
  border: 1px solid var(--hairline-strong);
  box-shadow: var(--shadow-card);
  transition: transform 180ms ease;
}

.shot-frame:hover {
  transform: translateY(-4px);
}

.shot-frame img {
  width: 100%;
  height: auto;
  aspect-ratio: 1080 / 2272;
  object-fit: cover;
  border-radius: 16px;
  background: #e4e7ea;
}

.shot-caption {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shot-caption strong {
  font-size: 0.94rem;
  font-weight: 800;
  color: var(--ink);
}

.shot-caption span {
  font-size: 0.84rem;
  line-height: 1.45;
  color: var(--muted);
}

/* Closing CTA */
.cta-band {
  margin-top: 24px;
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 24px;
  padding: 40px 28px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.cta-band h2 {
  margin: 0;
  font-size: clamp(1.55rem, 3vw, 2.05rem);
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.18;
}

.cta-band p {
  margin: 0;
  max-width: 520px;
  color: var(--muted);
  font-size: 1rem;
}

.cta-band .hero-actions {
  justify-content: center;
  margin-top: 6px;
}

.cta-band .hero-note {
  margin-top: 2px;
}

@media (max-width: 1024px) {
  .hero-grid {
    grid-template-columns: 1fr;
    gap: 36px;
  }

  .hero-stage {
    min-height: 460px;
  }

  .hero-card-left {
    left: calc(50% - 245px);
  }

  .hero-card-right {
    right: calc(50% - 245px);
  }

  .steps-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .features-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .shots-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 700px) {
  .hero {
    padding: 32px 0 28px;
  }

  .hero-lead {
    font-size: 1rem;
    margin-bottom: 22px;
  }

  .hero-actions {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }

  .hero-actions .btn {
    width: 100%;
    white-space: nowrap;
  }

  .hero-stage {
    min-height: 430px;
    padding: 8px 0;
    overflow: hidden;
  }

  .phone-frame {
    width: 214px;
    padding: 7px;
    border-radius: 30px;
  }

  .phone-screen {
    border-radius: 23px;
  }

  .hero-card {
    width: 152px;
    height: 98px;
    padding: 11px 12px;
    border-radius: 13px;
  }

  .hero-card .coin-name {
    font-size: 0.85rem;
  }

  .hero-card .coin-fiat {
    font-size: 0.78rem;
  }

  .hero-card .coin-figure {
    font-size: 1.12rem;
  }

  .hero-card .coin-unit {
    font-size: 0.72rem;
  }

  .hero-card .coin-sub {
    font-size: 0.7rem;
  }

  .hero-card-left {
    left: 2px;
    bottom: 42px;
  }

  .hero-card-right {
    right: 2px;
    top: 46px;
  }

  .section {
    padding: 38px 0;
  }

  .steps-grid,
  .features-grid {
    grid-template-columns: 1fr;
  }

  .card-deck-panel {
    padding: 24px 14px 28px;
  }

  .deck-card {
    width: 196px;
    height: 124px;
    padding: 12px 13px;
  }

  .deck-card .coin-figure {
    font-size: 1.18rem;
  }

  .deck-card-left {
    transform: translateX(52px) translateY(10px) rotate(-8deg) scale(0.86);
  }

  .deck-card-right {
    transform: translateX(-52px) translateY(10px) rotate(8deg) scale(0.86);
  }

  .shots-grid {
    display: flex;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scroll-padding-inline: 18px;
    gap: 14px;
    padding: 4px 18px 12px;
    margin: 0 -18px;
    -webkit-overflow-scrolling: touch;
  }

  .shot-item {
    flex: 0 0 218px;
    scroll-snap-align: start;
  }

  .cta-band {
    padding: 30px 20px;
  }
}
`

export function renderLandingHtml(): string {
  const stepsHtml = STEPS.map(
    (step) => `            <article class="step-card">
              <span class="step-num ${step.colorClass}">${escapeHtml(step.number)}</span>
              <h3>${escapeHtml(step.title)}</h3>
              <p>${escapeHtml(step.body)}</p>
            </article>`,
  ).join('\n')

  const featuresHtml = FEATURES.map(
    (feature) => `            <article class="feature-card">
              <span class="feature-icon" style="background: ${feature.iconBg}">${feature.iconSvg}</span>
              <h3>${escapeHtml(feature.title)}</h3>
              <p>${escapeHtml(feature.body)}</p>
            </article>`,
  ).join('\n')

  const shotsHtml = SCREENSHOTS.map(
    (shot) => `            <figure class="shot-item">
              <div class="shot-frame">
                <img
                  src="${STORE_SCREENSHOT_BASE}/${shot.file}"
                  alt="${escapeHtml(shot.alt)}"
                  decoding="async"
                  width="1080"
                  height="2272"
                />
              </div>
              <figcaption class="shot-caption">
                <strong>${escapeHtml(shot.label)}</strong>
                <span>${escapeHtml(shot.caption)}</span>
              </figcaption>
            </figure>`,
  ).join('\n')

  const bodyHtml = `      <section class="hero">
        <div class="container hero-grid">
          <div class="hero-copy">
            <div class="hero-eyebrow">
              <span class="eyebrow-dot" aria-hidden="true"></span>
              <span>Built on Solana for Seeker</span>
            </div>
            <h1>Pay anyone with any coin in your wallet.</h1>
            ${renderFiveDashMotif('tail-dashes hero-dashes')}
            <p class="hero-lead">
              Scan a Solana Pay QR code. tailpay picks the cheapest coin using CoinGecko data, swaps via Jupiter, and
              pays the exact USDC in one transaction — one wallet approval.
            </p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="${SITE_RELEASES_URL}" rel="noopener noreferrer">
                ${DOWNLOAD_ICON_SVG}
                <span>Download APK</span>
              </a>
              <a class="btn btn-secondary" href="${SITE_REPO_URL}" rel="noopener noreferrer">
                ${GITHUB_ICON_SVG}
                <span>View on GitHub</span>
              </a>
            </div>
            <p class="hero-note">Coming to the Solana dApp Store</p>
          </div>

          <div class="hero-stage" aria-label="tailpay app preview">
            <div class="hero-glow" aria-hidden="true"></div>
            <div class="coin-card coin-card-usdc hero-card hero-card-left" aria-hidden="true">
              <div class="coin-card-top">
                <span class="coin-name">USDC</span>
                <span class="coin-fiat">$1.00</span>
              </div>
              <div class="coin-bottom">
                <div class="coin-figure">0.25<span class="coin-unit">USDC</span></div>
                <div class="coin-sub">Direct payment</div>
              </div>
              <span class="coin-watermark">USDC</span>
            </div>
            <div class="coin-card coin-card-jup hero-card hero-card-right" aria-hidden="true">
              <div class="coin-card-top">
                <span class="coin-name">JUP</span>
                <span class="coin-fiat">$0.50</span>
              </div>
              <div class="coin-bottom">
                <div class="coin-figure">1.30<span class="coin-unit">JUP</span></div>
                <div class="coin-sub">Deep liquidity</div>
              </div>
              <span class="coin-watermark">JUP</span>
            </div>
            <div class="phone-frame">
              <div class="phone-screen">
                <img
                  src="${STORE_SCREENSHOT_BASE}/02-choose-recommended.png"
                  alt="tailpay choosing BONK as the cheapest coin to pay 0.25 USDC to Corner Cafe with a Low risk CoinGecko rating"
                  width="1080"
                  height="2272"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section" id="how-it-works">
        <div class="container">
          <div class="section-header">
            <p class="section-kicker">How it works</p>
            <h2 class="section-title">Scan, pick, push into the slot.</h2>
            <p class="section-sub">
              Every step is transparent before you sign: what you spend, why it ranked first, and the exact USDC the
              recipient receives.
            </p>
          </div>
          <div class="steps-grid">
${stepsHtml}
          </div>
        </div>
      </section>

      <section class="section" id="features">
        <div class="container">
          <div class="section-header">
            <p class="section-kicker">Built for real payments</p>
            <h2 class="section-title">Your tokens, ranked like cards in a wallet.</h2>
            <p class="section-sub">
              tailpay turns long-tail Solana balances into everyday spending power without hiding swap costs or risk.
            </p>
          </div>

          <div class="card-deck-panel" aria-hidden="true">
            <div class="slot-housing"></div>
            <p class="slot-cue">Push card up into slot</p>
            <div class="deck-fan">
              <div class="coin-card coin-card-usdc deck-card deck-card-left">
                <div class="coin-card-top">
                  <span class="coin-name">USDC</span>
                  <span class="coin-fiat">$1.00</span>
                </div>
                <div class="coin-bottom">
                  <div class="coin-figure">0.25<span class="coin-unit">USDC</span></div>
                  <div class="coin-sub">No swap needed</div>
                </div>
                <span class="coin-watermark">USDC</span>
              </div>
              <div class="coin-card coin-card-bonk deck-card deck-card-center">
                <div class="coin-card-top">
                  <span class="coin-name">BONK</span>
                  <span class="coin-fiat">$0.26</span>
                </div>
                <div class="coin-bottom">
                  <div class="coin-figure">135,497<span class="coin-unit">BONK</span></div>
                  <span class="risk-badge">Low risk</span>
                </div>
                <span class="coin-watermark">BONK</span>
              </div>
              <div class="coin-card coin-card-jup deck-card deck-card-right">
                <div class="coin-card-top">
                  <span class="coin-name">JUP</span>
                  <span class="coin-fiat">$0.50</span>
                </div>
                <div class="coin-bottom">
                  <div class="coin-figure">1.30<span class="coin-unit">JUP</span></div>
                  <div class="coin-sub">Listed on CoinGecko</div>
                </div>
                <span class="coin-watermark">JUP</span>
              </div>
            </div>
          </div>

          <div class="features-grid">
${featuresHtml}
          </div>
        </div>
      </section>

      <section class="section" id="screenshots">
        <div class="container">
          <div class="section-header">
            <p class="section-kicker">Inside the app</p>
            <h2 class="section-title">Designed for Solana Seeker.</h2>
            <p class="section-sub">
              From wallet overview to checkout receipt and fiat payment requests, everything fits a single hand.
            </p>
          </div>
          <div class="shots-grid">
${shotsHtml}
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="cta-band">
            ${renderFiveDashMotif()}
            <h2>Try tailpay in practice mode today.</h2>
            <p>
              Free, open-source, and non-custodial. Practice mode is enabled by default so you can test real quotes
              without spending funds.
            </p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="${SITE_RELEASES_URL}" rel="noopener noreferrer">
                ${DOWNLOAD_ICON_SVG}
                <span>Download APK</span>
              </a>
              <a class="btn btn-secondary" href="${SITE_REPO_URL}" rel="noopener noreferrer">
                ${GITHUB_ICON_SVG}
                <span>View on GitHub</span>
              </a>
            </div>
            <p class="hero-note">Coming to the Solana dApp Store</p>
          </div>
        </div>
      </section>`

  return renderSiteDocument({
    title: 'tailpay — Pay anyone with any coin in your wallet.',
    description:
      'Scan a Solana Pay QR code. tailpay picks the cheapest coin using CoinGecko data, swaps via Jupiter, and pays exact USDC in one transaction on Solana Seeker.',
    activePath: '/',
    bodyHtml,
    extraCss: LANDING_CSS,
  })
}
