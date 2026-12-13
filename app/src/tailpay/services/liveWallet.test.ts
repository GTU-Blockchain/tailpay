import { describe, expect, it } from 'vitest'
import { NATIVE_SOL_MINT, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import type { LiveWalletData } from '@/src/engine/liveHoldings'
import type { TokenMarketSnapshot } from '@/src/engine/types'
import { formatBalance } from '../lib/format'
import { cardColorForMint, CARD_COLORS, paletteFor, paletteForColor } from '../theme/tokens'
import { buildLiveWallet, displayDecimals, formatChange, formatCompactUsd, formatPrice } from './liveWallet'

const OWNER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const UNPRICED = 'Unkn0wnMint1111111111111111111111111111111'

function market(overrides: Partial<TokenMarketSnapshot> = {}): TokenMarketSnapshot {
  return {
    coingeckoListed: true,
    liquidityUsd: 1_200_000,
    priceChange24hPct: 4.2,
    priceUsd: 1,
    volume24hUsd: 340_000,
    ...overrides,
  }
}

const DATA: LiveWalletData = {
  holdings: [
    { decimals: 9, isNativeSol: true, mint: NATIVE_SOL_MINT, name: 'Solana', symbol: 'SOL', uiBalance: 0.185 },
    { decimals: 5, mint: BONK, name: 'Bonk', symbol: 'Bonk', uiBalance: 1_450_000 },
    {
      decimals: 6,
      imageUrl: 'https://example.com/wif.png',
      mint: WIF,
      name: 'dogwifhat',
      symbol: 'WIF',
      uiBalance: 18.5,
    },
    { decimals: 0, mint: UNPRICED, name: 'Unkn…1111', symbol: 'Unkn…1111', uiBalance: 42 },
    { decimals: 6, mint: SKR_MINT, name: 'Seeker', symbol: 'SKR', uiBalance: 100 },
  ],
  marketByMint: {
    [BONK]: market({ priceUsd: 0.000022 }),
    [WIF]: market({ priceUsd: 2 }),
    [SKR_MINT]: market({ priceUsd: 0.05 }),
  },
  usdcBalance: 14.5,
}

const SOL_MARKET = { change24hPct: -1.1, priceUsd: 168 }

describe('buildLiveWallet', () => {
  const wallet = buildLiveWallet(OWNER, DATA, SOL_MARKET)

  it('keeps USDC and SOL under their fixed ids with real balances', () => {
    expect(wallet.coins.usdc).toMatchObject({ balance: 14.5, priceUsd: 1, usd: 14.5 })
    expect(wallet.coins.sol).toMatchObject({ balance: 0.185, priceStr: '$168.00', spendable: false })
    expect(wallet.usds.sol).toBe(31.08)
  })

  it('reuses the bundled artwork for known mints', () => {
    expect(wallet.coins.bonk).toMatchObject({ mint: BONK, name: 'BONK', priceUsd: 0.000022 })
    expect(wallet.coins.bonk.logo).toBeDefined()
    // Demo-only quote data never reaches a live coin.
    expect(wallet.coins.bonk.quote).toBeUndefined()
    expect(wallet.coins.bonk.risk).toBeUndefined()
  })

  it('keys other coins by mint, with the CoinGecko logo and facts', () => {
    expect(wallet.coins[WIF]).toMatchObject({
      change24h: '+4.2%',
      liquidityText: 'About $1.2M sits in trading pools, and $340K traded in the last 24 hours.',
      logo: { uri: 'https://example.com/wif.png' },
      name: 'WIF',
      noLogo: false,
      priceStr: '$2.00',
      spendable: true,
      usd: 37,
    })
  })

  it('marks coins without a CoinGecko price instead of guessing a value', () => {
    expect(wallet.coins[UNPRICED]).toMatchObject({ noLogo: true, priceStr: '—', priceUsd: null, usd: 0 })
    expect(wallet.coins[UNPRICED].liquidityText).toMatch(/no market data/)
  })

  it('keeps locked coins out of payments, with Settings copy for SKR and never-spends copy for wSOL', () => {
    expect(wallet.coins[SKR_MINT]).toMatchObject({ note: 'Off for payments, see Settings', spendable: false })
    expect(wallet.coins[SKR_MINT].liquidityText).toMatch(/off for payments.*Settings/i)
    expect(wallet.coins[SKR_MINT].liquidityText).not.toMatch(/never spends/i)

    const withWsol = buildLiveWallet(
      OWNER,
      {
        ...DATA,
        holdings: [
          ...DATA.holdings,
          { decimals: 9, mint: WSOL_MINT, name: 'Wrapped SOL', symbol: 'wSOL', uiBalance: 1 },
        ],
      },
      SOL_MARKET,
    )
    expect(withWsol.coins[WSOL_MINT].liquidityText).toBe(
      'tailpay never spends this coin, so it is kept out of payments.',
    )
    expect(withWsol.coins.sol.liquidityText).toMatch(/SOL cannot be spent/)
  })

  it('orders spendable coins by value, then locked coins, with SOL last', () => {
    expect(wallet.order).toEqual([WIF, 'bonk', 'usdc', UNPRICED, SKR_MINT, 'sol'])
  })

  it('shows zero SOL value when SOL has no price', () => {
    const noSol = buildLiveWallet(OWNER, DATA, { change24hPct: null, priceUsd: null })
    expect(noSol.usds.sol).toBe(0)
    expect(noSol.coins.sol.priceStr).toBe('—')
  })
})

describe('formatting live coins', () => {
  it('prices small coins with two significant digits', () => {
    expect(formatPrice(0.000022)).toBe('$0.000022')
    expect(formatPrice(0.84)).toBe('$0.84')
    expect(formatPrice(168)).toBe('$168.00')
    expect(formatPrice(null)).toBe('—')
  })

  it('signs the 24h change without -0.0%', () => {
    expect(formatChange(4.2)).toBe('+4.2%')
    expect(formatChange(-1.84)).toBe('-1.8%')
    expect(formatChange(-0.04)).toBe('0.0%')
    expect(formatChange(0)).toBe('0.0%')
    expect(formatChange(Number.NaN)).toBe('—')
    expect(formatChange(null)).toBe('—')
  })

  it('formats compact USD totals with clean tier boundaries', () => {
    expect(formatCompactUsd(999.5)).toBe('$1K')
    expect(formatCompactUsd(999_500)).toBe('$1.0M')
    expect(formatCompactUsd(999_950_000)).toBe('$1.0B')
    expect(formatCompactUsd(1_500_000_000)).toBe('$1.5B')
    expect(formatCompactUsd(-5_000)).toBe('—')
    expect(formatCompactUsd(Number.NaN)).toBe('—')
  })

  it('shows balances to about a cent of precision', () => {
    expect(displayDecimals(0.000022, 5)).toBe(0)
    expect(displayDecimals(0.84, 6)).toBe(2)
    expect(displayDecimals(168, 9)).toBe(4)
    expect(displayDecimals(2, 0)).toBe(0)
    expect(displayDecimals(null, 9)).toBe(4)
  })

  it('trims whole numbers and trailing zeros', () => {
    const coin = { decimals: 2, trimInt: true, trimTrailing: true }
    expect(formatBalance(coin, 42)).toBe('42')
    expect(formatBalance(coin, 18.5)).toBe('18.5')
  })
})

describe('card colors', () => {
  it('gives every mint a stable color from the palette', () => {
    expect(cardColorForMint(WIF)).toBe(cardColorForMint(WIF))
    expect(CARD_COLORS).toContain(cardColorForMint(WIF))
  })

  it('picks the text color that reads better', () => {
    expect(paletteForColor('#F2B82E').fg).toBe('#151210')
    expect(paletteForColor('#25346B').fg).toBe('#FFFFFF')
  })

  it('keeps hand-tuned palettes for known coins', () => {
    expect(paletteFor({ id: 'bonk', mint: BONK }).bg).toBe('#F06A1A')
    expect(paletteFor({ id: WIF, mint: WIF }).bg).toBe(cardColorForMint(WIF))
  })
})
