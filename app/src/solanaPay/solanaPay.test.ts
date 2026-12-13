import { describe, expect, it } from 'vitest'
import {
  buildSolanaPayUrl,
  generateReference,
  isValidSolanaAddress,
  isValidSolanaPayAmount,
  MAX_SOLANA_PAY_TEXT_LENGTH,
  parseSolanaPayUrl,
  sanitizeSolanaPayText,
  SolanaPayBuildError,
  USDC_MAINNET_MINT,
} from '@/src/solanaPay'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const REF_1 = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'
const REF_2 = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'

describe('solanaPay validation helpers', () => {
  it('validates 32-byte base58 Solana addresses', () => {
    expect(isValidSolanaAddress(RECIPIENT)).toBe(true)
    expect(isValidSolanaAddress(USDC_MAINNET_MINT)).toBe(true)
    expect(isValidSolanaAddress('')).toBe(false)
    expect(isValidSolanaAddress('short')).toBe(false)
    // Contains invalid base58 chars: 0, O, I, l
    expect(isValidSolanaAddress('0kwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')).toBe(false)
    expect(isValidSolanaAddress('OkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')).toBe(false)
    expect(isValidSolanaAddress('IkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')).toBe(false)
    expect(isValidSolanaAddress('lkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')).toBe(false)
  })

  it('validates non-negative decimal amounts without scientific notation', () => {
    expect(isValidSolanaPayAmount('0')).toBe(true)
    expect(isValidSolanaPayAmount('0.10')).toBe(true)
    expect(isValidSolanaPayAmount('3.50')).toBe(true)
    expect(isValidSolanaPayAmount('1000')).toBe(true)
    expect(isValidSolanaPayAmount('0.000001')).toBe(true)

    expect(isValidSolanaPayAmount('')).toBe(false)
    expect(isValidSolanaPayAmount('-1')).toBe(false)
    expect(isValidSolanaPayAmount('+1')).toBe(false)
    expect(isValidSolanaPayAmount('1e5')).toBe(false)
    expect(isValidSolanaPayAmount('1E-2')).toBe(false)
    expect(isValidSolanaPayAmount('.5')).toBe(false)
    expect(isValidSolanaPayAmount('5.')).toBe(false)
    expect(isValidSolanaPayAmount('01.5')).toBe(false)
    expect(isValidSolanaPayAmount('1,000')).toBe(false)
    expect(isValidSolanaPayAmount('NaN')).toBe(false)
    expect(isValidSolanaPayAmount('Infinity')).toBe(false)
  })

  it('generates unique valid 32-byte base58 references', () => {
    const a = generateReference()
    const b = generateReference()
    expect(isValidSolanaAddress(a)).toBe(true)
    expect(isValidSolanaAddress(b)).toBe(true)
    expect(a).not.toBe(b)
  })
})

describe('parseSolanaPayUrl', () => {
  it('parses a full transfer request URL with all supported parameters', () => {
    const url =
      `solana:${RECIPIENT}` +
      `?amount=3.50` +
      `&spl-token=${USDC_MAINNET_MINT}` +
      `&reference=${REF_1}` +
      `&reference=${REF_2}` +
      `&label=Michael%27s%20Coffee%20Shop` +
      `&message=Order%20%2342%20%E2%98%95` +
      `&memo=order-42`

    const result = parseSolanaPayUrl(url)
    expect(result).toEqual({
      ok: true,
      request: {
        amount: '3.50',
        label: "Michael's Coffee Shop",
        memo: 'order-42',
        message: 'Order #42 ☕',
        recipient: RECIPIENT,
        references: [REF_1, REF_2],
        splToken: USDC_MAINNET_MINT,
      },
      type: 'transfer',
    })
  })

  it('parses a recipient-only URL with missing amount and optional params', () => {
    const result = parseSolanaPayUrl(`solana:${RECIPIENT}`)
    expect(result).toEqual({
      ok: true,
      request: {
        recipient: RECIPIENT,
        references: [],
      },
      type: 'transfer',
    })
  })

  it('parses a URL with missing amount but present spl-token and label', () => {
    const result = parseSolanaPayUrl(`solana:${RECIPIENT}?spl-token=${USDC_MAINNET_MINT}&label=Tip%20Jar`)
    expect(result).toEqual({
      ok: true,
      request: {
        label: 'Tip Jar',
        recipient: RECIPIENT,
        references: [],
        splToken: USDC_MAINNET_MINT,
      },
      type: 'transfer',
    })
  })

  it('preserves multiple references in order', () => {
    const result = parseSolanaPayUrl(`solana:${RECIPIENT}?reference=${REF_2}&reference=${REF_1}`)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.request.references).toEqual([REF_2, REF_1])
    }
  })

  it('decodes URL-encoded labels (both %20 and +) and handles uppercase scheme', () => {
    const result = parseSolanaPayUrl(`  SOLANA:${RECIPIENT}?label=Tap+%26+Swap%20Pay  `)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.request.label).toBe('Tap & Swap Pay')
    }
  })

  it('returns "unsupported" for transaction-request HTTPS links (encoded, raw, and bare)', () => {
    const encoded = parseSolanaPayUrl('solana:https%3A%2F%2Fmerchant.example.com%2Fpay%3Fid%3D9')
    expect(encoded.ok).toBe(false)
    expect(encoded.type).toBe('unsupported')
    if (!encoded.ok && encoded.type === 'unsupported') {
      expect(encoded.link).toBe('https://merchant.example.com/pay?id=9')
    }

    const raw = parseSolanaPayUrl('solana:https://merchant.example.com/pay')
    expect(raw.ok).toBe(false)
    expect(raw.type).toBe('unsupported')

    const bare = parseSolanaPayUrl('https://merchant.example.com/pay?order=1')
    expect(bare.ok).toBe(false)
    expect(bare.type).toBe('unsupported')
  })

  it('returns typed error for empty input and invalid scheme', () => {
    const empty = parseSolanaPayUrl('   ')
    expect(empty).toMatchObject({ code: 'EMPTY_INPUT', ok: false, type: 'error' })

    const badScheme = parseSolanaPayUrl(`ethereum:${RECIPIENT}`)
    expect(badScheme).toMatchObject({ code: 'INVALID_SCHEME', ok: false, type: 'error' })
  })

  it('returns INVALID_RECIPIENT for invalid base58 recipient', () => {
    const res = parseSolanaPayUrl('solana:not-a-valid-address?amount=1')
    expect(res).toMatchObject({ code: 'INVALID_RECIPIENT', ok: false, type: 'error' })
  })

  it('rejects invalid amounts (scientific notation, negative, plus sign, empty, duplicate)', () => {
    for (const bad of ['1e5', '1E-2', '-0.5', '+1', '', '.5', '1.', '1,5']) {
      const res = parseSolanaPayUrl(`solana:${RECIPIENT}?amount=${encodeURIComponent(bad)}`)
      expect(res, `amount=${bad}`).toMatchObject({ code: 'INVALID_AMOUNT', ok: false, type: 'error' })
    }

    const dup = parseSolanaPayUrl(`solana:${RECIPIENT}?amount=1&amount=2`)
    expect(dup).toMatchObject({ code: 'INVALID_AMOUNT', ok: false, type: 'error' })
  })

  it('rejects invalid spl-token and invalid reference addresses', () => {
    const badMint = parseSolanaPayUrl(`solana:${RECIPIENT}?spl-token=badmint`)
    expect(badMint).toMatchObject({ code: 'INVALID_SPL_TOKEN', ok: false, type: 'error' })

    const badRef = parseSolanaPayUrl(`solana:${RECIPIENT}?reference=${REF_1}&reference=badref`)
    expect(badRef).toMatchObject({ code: 'INVALID_REFERENCE', ok: false, type: 'error' })
  })

  it('rejects malformed query syntax and invalid percent-encoding', () => {
    expect(parseSolanaPayUrl(`solana:${RECIPIENT}?amount=1&&memo=ok`)).toMatchObject({
      code: 'INVALID_QUERY',
      ok: false,
      type: 'error',
    })
    expect(parseSolanaPayUrl(`solana:${RECIPIENT}?label=%E0%A4%A`)).toMatchObject({
      code: 'INVALID_QUERY',
      ok: false,
      type: 'error',
    })
  })

  it('sanitizes control chars, newlines, and BiDi overrides from label and message and caps at 64 chars', () => {
    const spoofLabel = encodeURIComponent(
      '  \u202ECafe\u0000\r\nFake 0.01\u202A\u202B\u202C\u202D\u2066\u2067\u2068\u2069\x1B\x7F  ',
    )
    const longMsg = encodeURIComponent('☕'.repeat(80) + '\n\u202Ehidden')
    const res = parseSolanaPayUrl(`solana:${RECIPIENT}?amount=1.00&label=${spoofLabel}&message=${longMsg}`)

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.request.label).toBe('CafeFake 0.01')
    expect(Array.from(res.request.message ?? '')).toHaveLength(MAX_SOLANA_PAY_TEXT_LENGTH)
    expect(res.request.message).toBe('☕'.repeat(64))

    // Label containing only control/BiDi/whitespace chars is dropped so UI falls back to recipient address.
    const emptySpoof = encodeURIComponent('\u202E\r\n\t\x00   ')
    const resEmpty = parseSolanaPayUrl(`solana:${RECIPIENT}?label=${emptySpoof}&message=${emptySpoof}`)
    expect(resEmpty.ok).toBe(true)
    if (!resEmpty.ok) return
    expect(resEmpty.request.label).toBeUndefined()
    expect(resEmpty.request.message).toBeUndefined()

    // Normal international text and emoji stay intact.
    expect(sanitizeSolanaPayText('  Kadıköy Kahve ☕  ')).toBe('Kadıköy Kahve ☕')
  })
})

describe('buildSolanaPayUrl', () => {
  it('builds a spec-compliant URL with a fresh random reference by default and round-trips cleanly', () => {
    const built = buildSolanaPayUrl({
      amount: '0.10',
      label: 'Coffee Stand',
      memo: 'receipt-7',
      message: 'Espresso',
      recipient: RECIPIENT,
      splToken: USDC_MAINNET_MINT,
    })

    expect(built.references).toHaveLength(1)
    expect(isValidSolanaAddress(built.references[0])).toBe(true)
    expect(built.url).toContain(`solana:${RECIPIENT}?`)
    expect(built.url).toContain('amount=0.10')
    expect(built.url).toContain(`spl-token=${USDC_MAINNET_MINT}`)
    expect(built.url).toContain(`reference=${built.references[0]}`)
    expect(built.url).toContain('label=Coffee%20Stand')

    const parsed = parseSolanaPayUrl(built.url)
    expect(parsed).toEqual({
      ok: true,
      request: {
        amount: '0.10',
        label: 'Coffee Stand',
        memo: 'receipt-7',
        message: 'Espresso',
        recipient: RECIPIENT,
        references: built.references,
        splToken: USDC_MAINNET_MINT,
      },
      type: 'transfer',
    })
  })

  it('generates distinct references across calls', () => {
    const first = buildSolanaPayUrl({ amount: '1', recipient: RECIPIENT })
    const second = buildSolanaPayUrl({ amount: '1', recipient: RECIPIENT })
    expect(first.references[0]).not.toBe(second.references[0])
  })

  it('supports explicit multiple references or omitting references', () => {
    const multi = buildSolanaPayUrl({ recipient: RECIPIENT, references: [REF_1, REF_2] })
    expect(multi.references).toEqual([REF_1, REF_2])
    const parsed = parseSolanaPayUrl(multi.url)
    expect(parsed.ok && parsed.request.references).toEqual([REF_1, REF_2])

    const none = buildSolanaPayUrl({ includeFreshReference: false, recipient: RECIPIENT })
    expect(none.references).toEqual([])
    expect(none.url).toBe(`solana:${RECIPIENT}`)
  })

  it('throws SolanaPayBuildError on invalid inputs', () => {
    expect(() => buildSolanaPayUrl({ recipient: 'bad' })).toThrow(SolanaPayBuildError)
    expect(() => buildSolanaPayUrl({ amount: '1e3', recipient: RECIPIENT })).toThrow(SolanaPayBuildError)
    expect(() => buildSolanaPayUrl({ recipient: RECIPIENT, splToken: 'bad' })).toThrow(SolanaPayBuildError)
    expect(() => buildSolanaPayUrl({ recipient: RECIPIENT, references: ['bad'] })).toThrow(SolanaPayBuildError)
  })
})
