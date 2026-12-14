export const SITE_REPO_URL = 'https://github.com/GTU-Blockchain/tailpay'
export const SITE_RELEASES_URL = 'https://github.com/GTU-Blockchain/tailpay/releases/latest'
export const SITE_X_URL = 'https://x.com/tailpay_sol'
export const COINGECKO_URL = 'https://www.coingecko.com/en/api?utm_source=tailpay&utm_medium=referral'
export const STORE_SCREENSHOT_BASE = 'https://raw.githubusercontent.com/GTU-Blockchain/tailpay/main/docs/store'

export type ActiveSitePath = '/' | '/privacy' | '/terms'

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Full tailpay wordmark (gecko-"T" + rounded geometric "ailpay" with orange dot),
 * derived from `app/src/tailpay/components/TailpayWordmark.tsx` and themed via CSS custom properties.
 */
export function renderWordmarkSvg(className = 'brand-wordmark'): string {
  return `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="-74 20 920 264" role="img" aria-label="tailpay">
  <g transform="translate(-100 -5) scale(.55)">
    <rect x="72" y="84" width="344" height="84" rx="42" fill="var(--wordmark-ink)"/>
    <path d="M174.0 205.0L174.1 206.6L174.2 208.1L174.3 209.6L174.4 211.2L174.5 212.7L174.6 214.3L174.8 215.8L174.9 217.3L175.0 218.8L175.1 220.4L175.2 221.9L175.4 223.4L175.5 224.9L175.6 226.4L175.7 227.9L175.9 229.4L176.0 230.9L176.1 232.4L176.3 233.9L176.4 235.4L176.5 236.9L176.7 238.4L176.8 239.9L177.0 241.4L177.1 242.9L177.3 244.3L177.4 245.8L177.6 247.3L177.7 248.8L177.9 250.3L178.1 251.7L178.2 253.2L178.4 254.7L178.6 256.2L178.8 257.6L178.9 259.1L179.1 260.6L179.3 262.1L179.5 263.5L179.7 265.0L179.9 266.5L180.1 267.9L180.3 269.4L180.5 270.9L180.7 272.4L180.9 273.8L181.1 275.3L181.3 276.8L181.5 278.2L181.7 279.7L182.0 281.2L182.2 282.7L182.4 284.1L182.6 285.6L182.9 287.1L183.1 288.6L183.4 290.0L183.6 291.5L183.9 293.0L184.1 294.2L185.3 301.4L186.8 309.3L188.7 317.0L190.9 324.5L193.4 331.8L196.2 338.8L199.3 345.6L271.6 314.9L270.6 311.5L269.8 307.8L269.1 304.0L268.6 300.0L268.2 295.8L268.0 291.4L267.9 285.8L267.8 284.2L267.8 282.9L267.8 281.6L267.7 280.3L267.7 278.9L267.7 277.6L267.6 276.3L267.6 275.0L267.6 273.7L267.6 272.4L267.6 271.1L267.6 269.8L267.6 268.5L267.6 267.2L267.6 265.9L267.6 264.6L267.6 263.3L267.6 262.0L267.6 260.7L267.6 259.4L267.6 258.1L267.6 256.8L267.6 255.4L267.7 254.1L267.7 252.8L267.7 251.5L267.7 250.2L267.8 248.9L267.8 247.6L267.8 246.2L267.9 244.9L267.9 243.6L268.0 242.3L268.0 240.9L268.1 239.6L268.1 238.3L268.2 236.9L268.2 235.6L268.3 234.2L268.3 232.9L268.4 231.5L268.5 230.2L268.5 228.8L268.6 227.5L268.7 226.1L268.7 224.7L268.8 223.3L268.9 222.0L269.0 220.6L269.1 219.2L269.1 217.8L269.2 216.4L269.3 215.0L269.4 213.6L269.5 212.2L269.6 210.7L269.7 209.3L269.8 207.9L269.9 206.4L270.0 205.0Z" fill="#F06A1A"/>
    <path d="M199.3 345.6L202.7 352.0L206.3 358.3L210.1 364.2L214.2 369.9L218.6 375.3L223.1 380.4L227.8 385.2L232.7 389.7L237.7 393.9L242.9 397.7L248.2 401.3L253.6 404.6L259.1 407.6L264.7 410.3L270.4 412.7L276.1 414.9L281.9 416.7L287.7 418.3L306.8 354.5L304.1 353.3L301.5 352.0L298.9 350.6L296.4 349.0L294.0 347.3L291.7 345.5L289.5 343.6L287.4 341.6L285.3 339.5L283.4 337.3L281.5 334.9L279.8 332.5L278.1 329.9L276.6 327.2L275.2 324.3L273.9 321.3L272.6 318.2L271.6 314.9Z" fill="var(--tail-blue)"/>
    <path d="M287.7 418.3L293.5 419.5L299.3 420.5L305.1 421.3L310.9 421.8L316.7 422.0L322.5 421.9L328.2 421.6L333.9 421.0L339.6 420.1L345.2 419.0L350.7 417.6L356.1 416.0L361.4 414.1L366.6 412.0L371.8 409.6L376.7 406.9L381.6 403.9L386.2 400.7L390.8 397.3L395.1 393.5L360.1 351.3L357.9 352.6L355.7 353.9L353.3 355.0L350.9 355.9L348.4 356.8L345.8 357.6L343.2 358.2L340.5 358.7L337.8 359.1L335.0 359.3L332.2 359.4L329.4 359.4L326.5 359.2L323.6 359.0L320.8 358.5L317.9 358.0L315.1 357.3L312.3 356.5L309.5 355.6L306.8 354.5Z" fill="#EE8780"/>
    <path d="M395.1 393.5L399.2 389.5L403.1 385.3L406.7 380.8L410.1 376.1L413.2 371.2L416.0 366.0L418.6 360.6L420.8 355.1L422.6 349.3L424.2 343.5L425.4 337.4L426.2 331.2L426.7 324.9L426.9 318.5L426.7 312.3L426.4 308.4L426.1 304.9L425.6 301.5L425.0 298.2L424.2 294.9L423.4 291.8L422.4 288.7L421.3 285.7L420.1 282.8L418.8 280.0L380.2 296.7L380.6 297.8L380.8 299.1L381.1 300.4L381.3 301.8L381.4 303.2L381.5 304.8L381.6 306.5L381.5 308.2L381.5 310.1L381.3 311.7L380.8 316.1L380.2 319.9L379.3 323.5L378.3 326.9L377.2 330.0L375.9 332.9L374.6 335.6L373.1 338.1L371.5 340.5L369.8 342.6L368.0 344.6L366.2 346.5L364.2 348.2L362.2 349.8L360.1 351.3Z" fill="var(--tail-green)"/>
    <path d="M421.3 285.7L420.1 282.8L418.8 280.0L417.4 277.3L415.9 274.7L414.3 272.1L412.6 269.8L410.8 267.5L408.9 265.3L406.9 263.2L404.9 261.3L402.8 259.5L400.6 257.8L398.3 256.3L396.0 254.9L393.6 253.6L391.2 252.4L388.8 251.4L386.3 250.5L383.8 249.8L381.3 249.2L378.7 248.7L376.2 248.4L373.6 248.2L371.1 248.1L368.5 248.2L366.0 248.4L363.4 248.8L360.9 249.3L358.5 249.9L356.1 250.7L353.7 251.6L351.3 252.7L349.1 253.9L346.9 255.2L344.8 256.7L342.7 258.2L340.7 259.9L338.9 261.8L337.1 263.7L335.5 265.7L333.9 267.9L332.5 270.1L331.2 272.4L330.0 274.9L328.9 277.4L328.0 279.9L327.2 282.6L326.5 285.3L325.9 288.1L325.5 290.9L325.2 293.8L325.1 296.4L354.9 299.6L355.3 297.7L355.7 296.2L356.1 294.9L356.5 293.6L357.0 292.5L357.6 291.5L358.1 290.5L358.6 289.7L359.2 288.9L359.8 288.2L360.4 287.6L360.9 287.1L361.5 286.6L362.1 286.2L362.6 285.9L363.2 285.6L363.7 285.3L364.3 285.1L364.8 284.9L365.4 284.8L365.9 284.7L366.5 284.6L367.0 284.6L367.6 284.6L368.1 284.6L368.7 284.6L369.2 284.7L369.7 284.8L370.3 285.0L370.8 285.1L371.4 285.3L371.9 285.6L372.4 285.8L373.0 286.1L373.5 286.5L374.0 286.8L374.5 287.2L375.0 287.7L375.5 288.2L376.0 288.7L376.5 289.2L377.0 289.9L377.4 290.5L377.9 291.2L378.3 292.0L378.8 292.8L379.2 293.7L379.5 294.6L379.9 295.6L380.2 296.7L380.6 297.8L380.8 299.1Z" fill="#F2B82E"/>
    <circle cx="340.0" cy="298.0" r="15.0" fill="#F2B82E"/>
    <path d="M222 230C176 226 160 240 132 260" fill="none" stroke="#F06A1A" stroke-width="32" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="126" cy="264" r="8.8" fill="#F06A1A"/>
    <path d="M126 264L132.4 300.4" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="132.4" cy="300.4" r="12.5" fill="#F06A1A"/>
    <path d="M126 264L105.3 294.7" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="105.3" cy="294.7" r="12.5" fill="#F06A1A"/>
    <path d="M126 264L89.8 271.7" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="89.8" cy="271.7" r="12.5" fill="#F06A1A"/>
    <path d="M126 264L94.6 244.4" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="94.6" cy="244.4" r="12.5" fill="#F06A1A"/>
    <path d="M222 224C268 220 286 226 314 214" fill="none" stroke="#F06A1A" stroke-width="32" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="320" cy="212" r="8.8" fill="#F06A1A"/>
    <path d="M320 212L321.3 176.0" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="321.3" cy="176.0" r="12.5" fill="#F06A1A"/>
    <path d="M320 212L345.9 187.0" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="345.9" cy="187.0" r="12.5" fill="#F06A1A"/>
    <path d="M320 212L356.0 212.0" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="356.0" cy="212.0" r="12.5" fill="#F06A1A"/>
    <path d="M320 212L345.9 237.0" stroke="#F06A1A" stroke-width="11" stroke-linecap="round"/>
    <circle cx="345.9" cy="237.0" r="12.5" fill="#F06A1A"/>
    <path d="M172 132H272V206C272 244 262 266 222 266C182 266 172 244 172 206Z" fill="#F06A1A"/>
    <rect x="172" y="132" width="100" height="13" fill="#111316" opacity=".35"/>
  </g>
  <g fill="none" stroke="var(--wordmark-ink)" stroke-width="28" stroke-linecap="round">
    <path d="M274 100V200"/>
    <path d="M326 100V200"/>
    <path d="M378 40V200"/>
    <path d="M430 100V258"/>
    <path d="M676 100V200"/>
    <path d="M728 100V150a48 50 0 0 0 96 0V100"/>
    <path d="M824 150V206C824 244 804 262 764 262H752"/>
    <circle cx="224" cy="150" r="50"/>
    <circle cx="480" cy="150" r="50"/>
    <circle cx="626" cy="150" r="50"/>
  </g>
  <circle cx="326" cy="54" r="18" fill="#F06A1A"/>
</svg>`
}

export function renderFiveDashMotif(className = 'tail-dashes'): string {
  return `<div class="${className}" aria-hidden="true">
    <span class="dash dash-orange"></span>
    <span class="dash dash-blue"></span>
    <span class="dash dash-pink"></span>
    <span class="dash dash-green"></span>
    <span class="dash dash-yellow"></span>
  </div>`
}

const SHARED_CSS = `
:root {
  color-scheme: dark light;
  --bg: #14171c;
  --bg-elevated: #1c2027;
  --surface: #1e222a;
  --surface-hover: #252a34;
  --ink: #f2f4f7;
  --muted: #a1a9b6;
  --subtle: #8c95a3;
  --btn-bg: #f2f4f7;
  --btn-fg: #111316;
  --btn-bg-hover: #ffffff;
  --btn-sec-bg: #262b34;
  --btn-sec-fg: #f2f4f7;
  --btn-sec-hover: #303743;
  --hairline: rgba(242, 244, 247, 0.1);
  --hairline-strong: rgba(242, 244, 247, 0.22);
  --link: #ff9a52;
  --link-hover: #ffb47d;
  --focus-ring: #f06a1a;
  --wordmark-ink: #f2f4f7;
  --tail-orange: #f06a1a;
  --tail-blue: #4a86f0;
  --tail-pink: #ee8780;
  --tail-green: #4e9a4b;
  --tail-yellow: #f2b82e;
  --slot-cavity: #040507;
  --slot-rim-top: rgba(255, 255, 255, 0.14);
  --slot-rim-bottom: rgba(255, 255, 255, 0.3);
  --header-bg: rgba(20, 23, 28, 0.86);
  --shadow-card: 0 18px 40px rgba(0, 0, 0, 0.48);
  --shadow-phone: 0 28px 64px rgba(0, 0, 0, 0.56);
  --hero-glow-orange: rgba(240, 106, 26, 0.17);
  --hero-glow-blue: rgba(74, 134, 240, 0.11);
  --font-text: "Nunito", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-num: "Archivo", "Nunito", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

@media (prefers-color-scheme: light) {
  :root {
    --bg: #e4e7ea;
    --bg-elevated: #f6f7f8;
    --surface: #d5d9df;
    --surface-hover: #eceff2;
    --ink: #111316;
    --muted: #4b525c;
    --subtle: #575e68;
    --btn-bg: #111316;
    --btn-fg: #ffffff;
    --btn-bg-hover: #242931;
    --btn-sec-bg: #f6f7f8;
    --btn-sec-fg: #111316;
    --btn-sec-hover: #ffffff;
    --hairline: rgba(17, 19, 22, 0.1);
    --hairline-strong: rgba(17, 19, 22, 0.22);
    --link: #a63f00;
    --link-hover: #7f2f00;
    --wordmark-ink: #111316;
    --tail-blue: #1d5cc9;
    --tail-green: #17523c;
    --slot-cavity: #090b0d;
    --slot-rim-top: rgba(17, 19, 22, 0.14);
    --slot-rim-bottom: rgba(255, 255, 255, 0.82);
    --header-bg: rgba(228, 231, 234, 0.88);
    --shadow-card: 0 14px 32px rgba(17, 19, 22, 0.16);
    --shadow-phone: 0 24px 52px rgba(17, 19, 22, 0.2);
    --hero-glow-orange: rgba(240, 106, 26, 0.13);
    --hero-glow-blue: rgba(29, 92, 201, 0.08);
  }
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
  -webkit-text-size-adjust: 100%;
}

body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  font-family: var(--font-text);
  font-size: 16px;
  line-height: 1.6;
  color: var(--ink);
  background: var(--bg);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

img {
  max-width: 100%;
  display: block;
}

a {
  color: var(--link);
  text-decoration-thickness: 1.5px;
  text-underline-offset: 3px;
}

a:hover {
  color: var(--link-hover);
}

a:focus-visible,
button:focus-visible {
  outline: 2.5px solid var(--focus-ring);
  outline-offset: 3px;
  border-radius: 6px;
}

.skip-link {
  position: absolute;
  left: -9999px;
  top: 12px;
  z-index: 100;
  padding: 10px 16px;
  border-radius: 10px;
  background: var(--btn-bg);
  color: var(--btn-fg);
  font-weight: 700;
  text-decoration: none;
}

.skip-link:focus {
  left: 16px;
}

.container {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 24px;
}

.site-header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: var(--header-bg);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--hairline);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 68px;
  padding-top: 10px;
  padding-bottom: 10px;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  flex-shrink: 0;
}

.brand-wordmark {
  height: 30px;
  width: auto;
  display: block;
}

.site-nav {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.site-nav a {
  display: inline-flex;
  align-items: center;
  padding: 7px 12px;
  border-radius: 10px;
  font-size: 0.94rem;
  font-weight: 700;
  color: var(--muted);
  text-decoration: none;
  transition: color 140ms ease, background-color 140ms ease;
}

.site-nav a:hover {
  color: var(--ink);
  background: var(--hairline);
}

.site-nav a[aria-current="page"] {
  color: var(--ink);
  background: var(--hairline);
}

main {
  flex: 1;
}

.tail-dashes {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.tail-dashes .dash {
  width: 26px;
  height: 5px;
  border-radius: 999px;
  display: block;
}

.dash-orange { background: var(--tail-orange); }
.dash-blue { background: var(--tail-blue); }
.dash-pink { background: var(--tail-pink); }
.dash-green { background: var(--tail-green); }
.dash-yellow { background: var(--tail-yellow); }

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-height: 50px;
  padding: 0 22px;
  border-radius: 12px;
  font-family: var(--font-text);
  font-size: 0.98rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  text-decoration: none;
  border: 1px solid transparent;
  transition: transform 140ms ease, background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  cursor: pointer;
}

.btn:active {
  transform: scale(0.985);
}

.btn-primary {
  background: var(--btn-bg);
  color: var(--btn-fg);
}

.btn-primary:hover {
  background: var(--btn-bg-hover);
  color: var(--btn-fg);
  transform: translateY(-1px);
}

.btn-secondary {
  background: var(--btn-sec-bg);
  color: var(--btn-sec-fg);
  border-color: var(--hairline-strong);
}

.btn-secondary:hover {
  background: var(--btn-sec-hover);
  color: var(--btn-sec-fg);
  transform: translateY(-1px);
}

.site-footer {
  margin-top: 72px;
  border-top: 1px solid var(--hairline);
  padding: 40px 0 48px;
}

.footer-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 28px;
}

.footer-brand {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 440px;
}

.footer-brand .brand-wordmark {
  height: 26px;
}

.footer-tagline {
  margin: 0;
  font-size: 0.92rem;
  color: var(--muted);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  font-size: 0.94rem;
  font-weight: 700;
}

.footer-links a {
  color: var(--muted);
  text-decoration: none;
}

.footer-links a:hover {
  color: var(--ink);
  text-decoration: underline;
}

.footer-bottom {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid var(--hairline);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
  font-size: 0.88rem;
  color: var(--muted);
}

.footer-meta {
  margin: 0;
}

.coingecko-credit {
  margin: 0;
  font-weight: 600;
}

.coingecko-credit a {
  color: var(--ink);
  text-decoration: underline;
  text-decoration-color: var(--hairline-strong);
}

.coingecko-credit a:hover {
  color: var(--link);
  text-decoration-color: var(--link);
}

/* Legal article pages (/privacy, /terms) */
.legal-wrap {
  max-width: 768px;
  margin: 0 auto;
  padding: 44px 24px 16px;
}

.legal-card {
  background: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: 20px;
  padding: 40px 36px;
}

.legal-kicker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 18px;
}

.legal-updated {
  display: inline-flex;
  align-items: center;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--muted);
  background: var(--surface);
  border: 1px solid var(--hairline);
}

.legal-card h1 {
  margin: 0 0 14px;
  font-size: clamp(1.7rem, 3.2vw, 2.2rem);
  font-weight: 800;
  line-height: 1.2;
  letter-spacing: -0.025em;
}

.legal-intro {
  margin: 0 0 28px;
  font-size: 1.05rem;
  color: var(--muted);
  line-height: 1.65;
}

.legal-section {
  padding-top: 22px;
  margin-top: 22px;
  border-top: 1px solid var(--hairline);
}

.legal-section h2 {
  margin: 0 0 12px;
  font-size: 1.15rem;
  font-weight: 800;
  letter-spacing: -0.015em;
}

.legal-section ul {
  margin: 0;
  padding-left: 20px;
}

.legal-section li {
  margin-bottom: 10px;
  color: var(--ink);
  line-height: 1.65;
}

.legal-section li:last-child {
  margin-bottom: 0;
}

.legal-section a,
.legal-intro a {
  word-break: break-word;
}

.legal-crossnav {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid var(--hairline);
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 0.94rem;
  font-weight: 700;
}

@media (max-width: 700px) {
  .container {
    padding: 0 18px;
  }

  .header-inner {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding-top: 12px;
    padding-bottom: 12px;
  }

  .brand-wordmark {
    height: 26px;
  }

  .site-nav {
    width: 100%;
    gap: 2px;
    margin-left: -8px;
  }

  .site-nav a {
    padding: 6px 9px;
    font-size: 0.88rem;
  }

  .legal-wrap {
    padding: 24px 16px 8px;
  }

  .legal-card {
    padding: 26px 20px;
    border-radius: 16px;
  }

  .site-footer {
    margin-top: 48px;
    padding: 32px 0 40px;
  }
}

@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }
  *,
  *::before,
  *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
`

export interface SiteDocumentOptions {
  title: string
  description: string
  activePath: ActiveSitePath
  bodyHtml: string
  extraCss?: string
  extraScript?: string
}

export function renderSiteDocument(options: SiteDocumentOptions): string {
  const howItWorksHref = options.activePath === '/' ? '#how-it-works' : '/#how-it-works'
  const navCurrent = (path: ActiveSitePath) => (options.activePath === path ? ' aria-current="page"' : '')

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(options.title)}</title>
    <meta name="description" content="${escapeHtml(options.description)}" />
    <meta name="theme-color" content="#14171c" media="(prefers-color-scheme: dark)" />
    <meta name="theme-color" content="#e4e7ea" media="(prefers-color-scheme: light)" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${escapeHtml(options.title)}" />
    <meta property="og:description" content="${escapeHtml(options.description)}" />
    <link rel="icon" type="image/png" href="/icon.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Nunito:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <style>${SHARED_CSS}${options.extraCss ?? ''}</style>
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand-link" href="/" aria-label="tailpay home">
          ${renderWordmarkSvg()}
        </a>
        <nav class="site-nav" aria-label="Primary">
          <a href="${howItWorksHref}">How it works</a>
          <a href="/privacy"${navCurrent('/privacy')}>Privacy</a>
          <a href="/terms"${navCurrent('/terms')}>Terms</a>
          <a href="${SITE_REPO_URL}" rel="noopener noreferrer">GitHub</a>
          <a href="${SITE_X_URL}" rel="noopener noreferrer">X</a>
        </nav>
      </div>
    </header>
    <main id="main">
${options.bodyHtml}
    </main>
    <footer class="site-footer">
      <div class="container">
        <div class="footer-top">
          <div class="footer-brand">
            <a class="brand-link" href="/" aria-label="tailpay home">
              ${renderWordmarkSvg()}
            </a>
            ${renderFiveDashMotif()}
            <p class="footer-tagline">Pay anyone with any coin in your wallet.</p>
          </div>
          <nav class="footer-links" aria-label="Footer">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="${SITE_REPO_URL}" rel="noopener noreferrer">GitHub</a>
            <a href="${SITE_X_URL}" rel="noopener noreferrer">X</a>
          </nav>
        </div>
        <div class="footer-bottom">
          <p class="coingecko-credit">
            Data provided by <a href="${COINGECKO_URL}" rel="noopener noreferrer">CoinGecko</a>
          </p>
          <p class="footer-meta">Built for Solana Mobile · CoinGecko × Superteam Long Tail · Istanbul</p>
        </div>
      </div>
    </footer>${options.extraScript ? `\n    <script>${options.extraScript}</script>` : ''}
  </body>
</html>
`
}

export interface LegalDocumentOptions {
  pageTitle: string
  heading: string
  updated: string
  introHtml: string
  sectionsHtml: string
  activePath: '/privacy' | '/terms'
  description: string
}

export function renderLegalDocument(options: LegalDocumentOptions): string {
  const otherLink =
    options.activePath === '/privacy'
      ? '<a href="/terms">Terms of Service</a>'
      : '<a href="/privacy">Privacy Policy</a>'

  const bodyHtml = `      <div class="legal-wrap">
        <article class="legal-card">
          <div class="legal-kicker">
            ${renderFiveDashMotif()}
            <span class="legal-updated">Last updated: ${escapeHtml(options.updated)}</span>
          </div>
          <h1>${escapeHtml(options.heading)}</h1>
          <p class="legal-intro">${options.introHtml}</p>
${options.sectionsHtml}
          <nav class="legal-crossnav" aria-label="Legal navigation">
            <a href="/">Home</a>
            ${otherLink}
            <a href="${SITE_REPO_URL}" rel="noopener noreferrer">GitHub</a>
          </nav>
        </article>
      </div>`

  return renderSiteDocument({
    title: options.pageTitle,
    description: options.description,
    activePath: options.activePath,
    bodyHtml,
  })
}
