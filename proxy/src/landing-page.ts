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
  isolation: isolate;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  box-shadow: var(--shadow-card);
  user-select: none;
  -webkit-user-select: none;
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
  display: block;
  position: relative;
  z-index: 2;
}

.coin-figure {
  display: block;
  font-family: var(--font-num);
  font-size: 1.48rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.08;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.coin-unit {
  font-family: var(--font-text);
  font-size: 0.85rem;
  font-weight: 800;
  margin-left: 3px;
}

.coin-sub {
  display: block;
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

/* Tactile interactive card-fan + slot centerpiece */
.card-deck-panel {
  --deck-card-w: 248px;
  --deck-card-h: 148px;
  --deck-step-1: 232px;
  --deck-step-2: 278px;
  --deck-runway-top: 76px;
  --deck-swallow-show: 54px;
  --success-fg: #4ade80;
  --success-bg: rgba(34, 197, 94, 0.13);
  --success-border: rgba(74, 222, 128, 0.3);
  position: relative;
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 24px;
  padding: 28px 24px 28px;
  margin-bottom: 24px;
  overflow: hidden;
  text-align: center;
}

@media (prefers-color-scheme: light) {
  .card-deck-panel {
    --success-fg: #17693a;
    --success-bg: rgba(23, 105, 58, 0.1);
    --success-border: rgba(23, 105, 58, 0.24);
  }
}

.slot-assembly {
  position: relative;
  width: 100%;
}

.slot-housing {
  position: relative;
  z-index: 4;
  max-width: 340px;
  width: 100%;
  margin: 0 auto;
  height: 12px;
  border-radius: 999px;
  background: var(--slot-cavity);
  border-top: 1px solid var(--slot-rim-top);
  border-bottom: 1.5px solid var(--slot-rim-bottom);
  box-shadow: inset 0 4px 8px rgba(0, 0, 0, 0.72);
  transition: transform 180ms ease;
}

.slot-housing.is-armed {
  transform: scaleX(1.018);
}

.slot-upper-lip {
  position: absolute;
  top: 0;
  left: 50%;
  width: min(340px, 100%);
  height: 6px;
  transform: translateX(-50%);
  border-radius: 999px 999px 0 0;
  background: var(--slot-cavity);
  z-index: 20;
  pointer-events: none;
  transition: transform 180ms ease;
}

.slot-upper-lip.is-armed {
  transform: translateX(-50%) scaleX(1.018);
}

.slot-runway {
  position: relative;
  margin: -6px -24px 0;
  padding: var(--deck-runway-top) 24px 30px;
  overflow: hidden;
  z-index: 8;
}

.slot-throat-shadow {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  width: calc(var(--deck-card-w) * 0.985);
  height: 28px;
  background: linear-gradient(
    to bottom,
    rgba(0, 0, 0, 0.58) 0%,
    rgba(0, 0, 0, 0.24) 44%,
    rgba(0, 0, 0, 0) 100%
  );
  opacity: 0;
  pointer-events: none;
  z-index: 18;
  transition: opacity 150ms ease;
}

.slot-cue {
  position: absolute;
  top: 22px;
  left: 16px;
  right: 16px;
  margin: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--muted);
  z-index: 2;
  pointer-events: none;
  transition: opacity 160ms ease;
}

.slot-cue-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.slot-release-cue {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 10px;
  margin: 0;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--muted);
  opacity: 0;
  pointer-events: none;
  z-index: 3;
  transition: opacity 140ms ease, color 140ms ease;
}

.slot-release-cue.is-armed {
  color: var(--ink);
}

.deck-fan {
  position: relative;
  height: calc(var(--deck-card-h) + 26px);
  width: 100%;
}

.deck-card {
  position: absolute;
  top: 0;
  left: 50%;
  margin-left: calc(var(--deck-card-w) / -2);
  width: var(--deck-card-w);
  height: var(--deck-card-h);
  border: 0;
  font: inherit;
  text-align: left;
  appearance: none;
  -webkit-appearance: none;
  -webkit-tap-highlight-color: transparent;
  touch-action: none;
  cursor: grab;
  will-change: transform;
  transition:
    transform 400ms cubic-bezier(0.22, 1.22, 0.36, 1),
    opacity 220ms ease,
    box-shadow 200ms ease;
}

.deck-card:focus-visible {
  outline: 2.5px solid var(--focus-ring);
  outline-offset: 4px;
  border-radius: 16px;
}

.deck-card[data-offset="0"] {
  z-index: 10;
  transform: translate3d(0, 0, 0) rotate(0deg) scale(1);
}

.deck-card[data-offset="-1"] {
  z-index: 6;
  transform: translate3d(calc(var(--deck-step-1) * -1), 14px, 0) rotate(-6deg) scale(0.93);
}

.deck-card[data-offset="1"] {
  z-index: 6;
  transform: translate3d(var(--deck-step-1), 14px, 0) rotate(6deg) scale(0.93);
}

.deck-card[data-offset="-2"] {
  z-index: 3;
  transform: translate3d(calc(var(--deck-step-2) * -1), 24px, 0) rotate(-10deg) scale(0.86);
}

.deck-card[data-offset="2"] {
  z-index: 3;
  transform: translate3d(var(--deck-step-2), 24px, 0) rotate(10deg) scale(0.86);
}

@media (hover: hover) {
  .card-deck-panel[data-state="idle"]:not(.is-dragging-deck) .deck-card[data-offset="-1"]:hover {
    transform: translate3d(calc(var(--deck-step-1) * -1), 8px, 0) rotate(-5deg) scale(0.95);
  }

  .card-deck-panel[data-state="idle"]:not(.is-dragging-deck) .deck-card[data-offset="1"]:hover {
    transform: translate3d(var(--deck-step-1), 8px, 0) rotate(5deg) scale(0.95);
  }

  .card-deck-panel[data-state="idle"]:not(.is-dragging-deck) .deck-card[data-offset="0"]:hover {
    transform: translate3d(0, -4px, 0) rotate(0deg) scale(1.01);
  }
}

.card-deck-panel.is-dragging-deck .deck-card:not(.is-dragging) {
  opacity: 0.42;
  pointer-events: none;
}

.deck-card.is-dragging {
  z-index: 16;
  cursor: grabbing;
  transition: box-shadow 160ms ease;
}

.deck-card.is-in-slot {
  box-shadow: 0 6px 14px rgba(0, 0, 0, 0.34);
}

.deck-card.is-committed {
  z-index: 14;
  cursor: default;
  pointer-events: none;
  transition:
    transform 340ms cubic-bezier(0.32, 0, 0.2, 1),
    box-shadow 220ms ease;
}

.deck-card.is-dismissed {
  opacity: 0;
  pointer-events: none;
}

/* First-view hint animation (stops permanently after first interaction) */
@keyframes deck-card-nudge {
  0%,
  100% {
    transform: translate3d(0, 0, 0) rotate(0deg) scale(1);
  }
  42% {
    transform: translate3d(0, -18px, 0) rotate(0deg) scale(1.015);
  }
  68% {
    transform: translate3d(0, 3px, 0) rotate(0deg) scale(0.996);
  }
}

@keyframes slot-cue-bob {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-4px);
  }
}

.card-deck-panel.is-hinting .deck-card[data-offset="0"] {
  animation: deck-card-nudge 1.15s cubic-bezier(0.22, 1, 0.36, 1) 260ms 1;
}

.card-deck-panel.is-hinting .slot-cue-arrow {
  animation: slot-cue-bob 1.8s ease-in-out infinite;
}

/* Success state nestled cleanly under the partially-swallowed card */
.deck-result {
  position: absolute;
  left: 20px;
  right: 20px;
  top: calc(var(--deck-swallow-show) + 40px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  opacity: 0;
  transform: translateY(10px);
  pointer-events: none;
  z-index: 15;
  transition: opacity 220ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

.card-deck-panel[data-state="paid"] .deck-result {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.deck-result-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  max-width: 100%;
  padding: 9px 15px;
  border-radius: 14px;
  background: var(--success-bg);
  border: 1px solid var(--success-border);
  color: var(--ink);
}

.deck-result-check {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--success-fg);
  color: #0b140e;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

@media (prefers-color-scheme: light) {
  .deck-result-check {
    color: #ffffff;
  }
}

.deck-result-text {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 700;
  line-height: 1.38;
  text-align: left;
}

.deck-reset-btn {
  min-height: 44px;
  padding: 0 20px;
  font-size: 0.92rem;
}

.deck-controls {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  transition: opacity 180ms ease;
}

.card-deck-panel[data-state="committing"] .deck-controls,
.card-deck-panel[data-state="paid"] .deck-controls {
  opacity: 0;
  pointer-events: none;
}

.deck-push-btn {
  min-height: 46px;
  padding: 0 22px;
  font-size: 0.95rem;
}

.deck-hint {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--muted);
}

@media (prefers-reduced-motion: reduce) {
  .card-deck-panel.is-hinting .deck-card[data-offset="0"],
  .card-deck-panel.is-hinting .slot-cue-arrow {
    animation: none;
  }

  .deck-result {
    transform: none;
  }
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

  .card-deck-panel {
    --deck-step-1: 192px;
    --deck-step-2: 236px;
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
    --deck-card-w: 204px;
    --deck-card-h: 128px;
    --deck-step-1: 78px;
    --deck-step-2: 104px;
    --deck-runway-top: 66px;
    --deck-swallow-show: 48px;
    padding: 22px 14px 24px;
  }

  .slot-runway {
    margin: -6px -14px 0;
    padding: var(--deck-runway-top) 14px 36px;
  }

  .deck-card {
    padding: 12px 13px;
  }

  .deck-card .coin-name {
    font-size: 0.92rem;
  }

  .deck-card .coin-fiat {
    font-size: 0.84rem;
  }

  .deck-card .coin-figure {
    font-size: 1.15rem;
  }

  .deck-card .coin-unit {
    font-size: 0.74rem;
  }

  .deck-card .coin-sub {
    font-size: 0.72rem;
  }

  .deck-result {
    left: 14px;
    right: 14px;
    top: calc(var(--deck-swallow-show) + 32px);
    gap: 12px;
  }

  .deck-result-badge {
    padding: 8px 12px;
  }

  .deck-result-text {
    font-size: 0.86rem;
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

const LANDING_SCRIPT = `(function () {
  var root = document.querySelector('[data-slot-demo]');
  if (!root) return;
  var housing = root.querySelector('[data-slot-housing]');
  var lip = root.querySelector('[data-slot-lip]');
  var runway = root.querySelector('[data-slot-runway]');
  var shadow = root.querySelector('[data-slot-shadow]');
  var cue = root.querySelector('[data-slot-cue]');
  var releaseCue = root.querySelector('[data-slot-release]');
  var fan = root.querySelector('[data-slot-fan]');
  var cards = Array.prototype.slice.call(root.querySelectorAll('[data-slot-card]'));
  var live = root.querySelector('[data-slot-live]');
  var resetBtn = root.querySelector('[data-slot-reset]');
  var pushBtn = root.querySelector('[data-slot-push]');
  var pushCoin = root.querySelector('[data-slot-push-coin]');
  if (!housing || !lip || !runway || !shadow || !cue || !releaseCue || !fan || !cards.length || !live || !resetBtn || !pushBtn || !pushCoin) return;

  var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var selectedIndex = 1;
  var isPaid = false;
  var isCommitting = false;
  var hasInteracted = false;
  var drag = null;
  var suppressClickUntil = 0;
  var commitTimer = 0;

  function stopHint() {
    if (hasInteracted) return;
    hasInteracted = true;
    root.classList.remove('is-hinting');
  }

  function cssNum(prop, fallback) {
    var v = parseFloat(getComputedStyle(root).getPropertyValue(prop));
    return isNaN(v) ? fallback : v;
  }

  function basePose(offset) {
    var step1 = cssNum('--deck-step-1', 196);
    var step2 = cssNum('--deck-step-2', 248);
    if (offset === 0) return { tx: 0, ty: 0, rot: 0, sc: 1 };
    if (offset === -1) return { tx: -step1, ty: 14, rot: -6, sc: 0.93 };
    if (offset === 1) return { tx: step1, ty: 14, rot: 6, sc: 0.93 };
    if (offset < -1) return { tx: -step2, ty: 24, rot: -10, sc: 0.86 };
    return { tx: step2, ty: 24, rot: 10, sc: 0.86 };
  }

  function measureGeom(card) {
    var runwayRect = runway.getBoundingClientRect();
    var fanRect = fan.getBoundingClientRect();
    var cardH = card.offsetHeight || 148;
    var restToMouth = Math.max(36, fanRect.top - runwayRect.top);
    var swallowShow = cssNum('--deck-swallow-show', 54);
    return {
      restToMouth: restToMouth,
      cardH: cardH,
      commitThreshold: -(restToMouth + cardH * 0.24),
      swallowY: -(restToMouth + cardH - swallowShow)
    };
  }

  function applyFan(idx) {
    selectedIndex = Math.max(0, Math.min(cards.length - 1, idx));
    cards.forEach(function (card, i) {
      card.dataset.offset = String(i - selectedIndex);
      card.setAttribute('aria-pressed', String(i === selectedIndex));
    });
    pushCoin.textContent = cards[selectedIndex].dataset.coin || 'BONK';
  }

  function setArmed(armed) {
    housing.classList.toggle('is-armed', armed);
    lip.classList.toggle('is-armed', armed);
  }

  function clearDragFeedback() {
    setArmed(false);
    releaseCue.style.opacity = '0';
    releaseCue.classList.remove('is-armed');
  }

  function commitCard(idx, existingGeom) {
    if (isPaid || isCommitting) return;
    stopHint();
    isCommitting = true;
    applyFan(idx);
    var card = cards[selectedIndex];
    var geom = existingGeom || measureGeom(card);
    var coin = card.dataset.coin || 'BONK';

    root.dataset.state = 'committing';
    cue.style.opacity = '0';
    shadow.style.opacity = '1';
    clearDragFeedback();

    cards.forEach(function (c, i) {
      c.tabIndex = -1;
      if (i === selectedIndex) {
        c.classList.add('is-committed', 'is-in-slot');
        c.classList.remove('is-dismissed');
      } else {
        c.classList.add('is-dismissed');
      }
    });
    pushBtn.disabled = true;
    pushBtn.tabIndex = -1;

    var sc = reducedMotion.matches ? 1 : 0.985;
    card.style.transform = 'translate3d(0px, ' + geom.swallowY.toFixed(1) + 'px, 0) scale(' + sc + ')';

    commitTimer = window.setTimeout(function () {
      isCommitting = false;
      isPaid = true;
      root.dataset.state = 'paid';
      live.textContent = 'Paid 0.25 USDC with ' + coin + ' · demo, nothing is sent';
      resetBtn.disabled = false;
      resetBtn.tabIndex = 0;
    }, reducedMotion.matches ? 20 : 250);
  }

  function resetDeck() {
    var shouldFocus = document.activeElement === resetBtn;
    window.clearTimeout(commitTimer);
    isPaid = false;
    isCommitting = false;
    root.dataset.state = 'idle';
    live.textContent = '';
    resetBtn.disabled = true;
    resetBtn.tabIndex = -1;
    pushBtn.disabled = false;
    pushBtn.tabIndex = 0;
    shadow.style.opacity = '0';
    cue.style.opacity = '';
    clearDragFeedback();

    cards.forEach(function (c) {
      c.classList.remove('is-committed', 'is-in-slot', 'is-dismissed', 'is-dragging');
      c.style.transform = '';
      c.tabIndex = 0;
    });

    if (shouldFocus) {
      cards[selectedIndex].focus();
    }
  }

  function handlePointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    var card = drag.card;
    var dx = e.clientX - drag.startX;
    var dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.active = true;
      root.classList.add('is-dragging-deck');
      card.classList.add('is-dragging');
    }

    var now = performance.now();
    var dt = Math.max(1, now - drag.lastT);
    var instVy = (e.clientY - drag.lastY) / dt;
    drag.vy = drag.vy * 0.5 + instVy * 0.5;
    drag.lastY = e.clientY;
    drag.lastT = now;

    var restToMouth = drag.geom.restToMouth;
    var mappedY = dy > 0
      ? Math.min(26, dy * 0.18)
      : dy >= -restToMouth
        ? dy
        : -restToMouth + (dy + restToMouth) * 0.72;
    mappedY = Math.max(drag.geom.swallowY - 14, mappedY);
    drag.mappedY = mappedY;

    var upProgress = Math.min(1, Math.max(0, -mappedY) / restToMouth);
    var enterDepth = Math.max(0, -mappedY - restToMouth);
    var enterRatio = Math.min(1, enterDepth / 60);

    var x = drag.base.tx * (1 - upProgress) + dx * (0.28 * (1 - enterRatio * 0.78));
    var y = drag.base.ty * (1 - upProgress) + mappedY;
    var rot = 0;
    var sc = 1;
    if (!reducedMotion.matches) {
      var tilt = Math.max(-5, Math.min(5, dx * 0.035)) * (1 - enterRatio * 0.85);
      rot = drag.base.rot * (1 - upProgress) + tilt;
      sc = drag.base.sc + (1 - drag.base.sc) * upProgress + upProgress * 0.015 - enterRatio * 0.028;
    }

    card.style.transform =
      'translate3d(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px, 0) rotate(' + rot.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
    card.classList.toggle('is-in-slot', enterDepth > 4);

    shadow.style.opacity = enterRatio.toFixed(3);
    cue.style.opacity = Math.max(0, 1 - Math.max(0, -mappedY) / 44).toFixed(3);

    var armed = mappedY <= drag.geom.commitThreshold;
    setArmed(armed);
    if (armed) {
      releaseCue.textContent = 'Release to pay 0.25 USDC';
      releaseCue.classList.add('is-armed');
      releaseCue.style.opacity = '1';
    } else if (enterDepth > 6) {
      releaseCue.textContent = 'Keep pushing to pay';
      releaseCue.classList.remove('is-armed');
      releaseCue.style.opacity = Math.min(1, (enterDepth - 4) / 28).toFixed(3);
    } else {
      releaseCue.style.opacity = '0';
      releaseCue.classList.remove('is-armed');
    }
  }

  function finishDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    var d = drag;
    var card = d.card;
    drag = null;
    try {
      card.releasePointerCapture(e.pointerId);
    } catch (_) {}
    if (!d.active) return;

    suppressClickUntil = performance.now() + 260;
    card.classList.remove('is-dragging');
    root.classList.remove('is-dragging-deck');
    clearDragFeedback();

    var committed =
      e.type === 'pointerup' &&
      (d.mappedY <= d.geom.commitThreshold || (d.mappedY <= -(d.geom.restToMouth - 12) && d.vy < -0.45));

    if (committed) {
      commitCard(d.idx, d.geom);
    } else {
      card.classList.remove('is-in-slot');
      card.style.transform = '';
      shadow.style.opacity = '0';
      cue.style.opacity = '';
    }
  }

  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', finishDrag);

  cards.forEach(function (card, idx) {
    card.addEventListener('pointerdown', function (e) {
      if (isPaid || isCommitting) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stopHint();
      var offset = parseInt(card.dataset.offset || '0', 10) || 0;
      drag = {
        card: card,
        idx: idx,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        lastT: performance.now(),
        vy: 0,
        active: false,
        mappedY: 0,
        geom: measureGeom(card),
        base: basePose(offset)
      };
      try {
        card.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    card.addEventListener('click', function () {
      if (performance.now() < suppressClickUntil || isPaid || isCommitting) return;
      stopHint();
      applyFan(idx);
    });

    card.addEventListener('keydown', function (e) {
      if (isPaid || isCommitting) return;
      if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault();
        stopHint();
        applyFan(idx - 1);
        cards[idx - 1].focus();
      } else if (e.key === 'ArrowRight' && idx < cards.length - 1) {
        e.preventDefault();
        stopHint();
        applyFan(idx + 1);
        cards[idx + 1].focus();
      }
    });
  });

  pushBtn.addEventListener('click', function () {
    commitCard(selectedIndex);
  });

  resetBtn.addEventListener('click', function () {
    resetDeck();
  });

  window.addEventListener('resize', function () {
    if (!isPaid && !isCommitting) return;
    var card = cards[selectedIndex];
    var geom = measureGeom(card);
    var sc = reducedMotion.matches ? 1 : 0.985;
    card.style.transform = 'translate3d(0px, ' + geom.swallowY.toFixed(1) + 'px, 0) scale(' + sc + ')';
  });

  if (!reducedMotion.matches && 'IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && !hasInteracted && !isPaid && !isCommitting) {
          root.classList.add('is-hinting');
          observer.disconnect();
        }
      });
    }, { threshold: 0.35 });
    observer.observe(root);
  }
})();`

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
            <p class="hero-note">Available on the Solana dApp Store</p>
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

          <div class="card-deck-panel" data-slot-demo data-state="idle">
            <div class="slot-assembly">
              <div class="slot-housing" data-slot-housing aria-hidden="true"></div>
              <div class="slot-upper-lip" data-slot-lip aria-hidden="true"></div>
              <div class="slot-runway" data-slot-runway>
                <div class="slot-throat-shadow" data-slot-shadow aria-hidden="true"></div>
                <p class="slot-cue" data-slot-cue>
                  <span class="slot-cue-arrow" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15 12 9l6 6"/></svg>
                  </span>
                  <span>Push card up into slot</span>
                </p>

                <div class="deck-fan" data-slot-fan role="group" aria-label="Coin cards ranked in your wallet">
                  <button
                    type="button"
                    class="coin-card coin-card-usdc deck-card"
                    data-slot-card
                    data-coin="USDC"
                    data-index="0"
                    data-offset="-1"
                    aria-pressed="false"
                  >
                    <span class="coin-card-top">
                      <span class="coin-name">USDC</span>
                      <span class="coin-fiat">$1.00</span>
                    </span>
                    <span class="coin-bottom">
                      <span class="coin-figure">0.25<span class="coin-unit">USDC</span></span>
                      <span class="coin-sub">No swap needed</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="coin-card coin-card-bonk deck-card"
                    data-slot-card
                    data-coin="BONK"
                    data-index="1"
                    data-offset="0"
                    aria-pressed="true"
                  >
                    <span class="coin-card-top">
                      <span class="coin-name">BONK</span>
                      <span class="coin-fiat">$0.26</span>
                    </span>
                    <span class="coin-bottom">
                      <span class="coin-figure">135,497<span class="coin-unit">BONK</span></span>
                      <span class="risk-badge">Low risk</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="coin-card coin-card-jup deck-card"
                    data-slot-card
                    data-coin="JUP"
                    data-index="2"
                    data-offset="1"
                    aria-pressed="false"
                  >
                    <span class="coin-card-top">
                      <span class="coin-name">JUP</span>
                      <span class="coin-fiat">$0.50</span>
                    </span>
                    <span class="coin-bottom">
                      <span class="coin-figure">1.30<span class="coin-unit">JUP</span></span>
                      <span class="coin-sub">Listed on CoinGecko</span>
                    </span>
                  </button>
                </div>

                <p class="slot-release-cue" data-slot-release aria-hidden="true"></p>

                <div class="deck-result" data-slot-result>
                  <div class="deck-result-badge">
                    <span class="deck-result-check" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>
                    </span>
                    <p class="deck-result-text" role="status" aria-live="polite" aria-atomic="true" data-slot-live></p>
                  </div>
                  <button type="button" class="btn btn-secondary deck-reset-btn" data-slot-reset disabled tabindex="-1">
                    Try another card
                  </button>
                </div>
              </div>
            </div>

            <div class="deck-controls" data-slot-controls>
              <button type="button" class="btn btn-primary deck-push-btn" data-slot-push>
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>
                <span>Push <span data-slot-push-coin>BONK</span> into slot</span>
              </button>
              <p class="deck-hint">Tap to select, or drag up · demo only</p>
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
            <p class="hero-note">Available on the Solana dApp Store</p>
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
    extraScript: LANDING_SCRIPT,
  })
}
