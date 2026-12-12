import { describe, expect, it } from 'vitest'
import { ProxyApiError } from '@/src/api/proxyClient'
import { NETWORK_ERROR_TEXT, userFacingError } from './errors'

describe('userFacingError', () => {
  it('replaces a raw network failure with a plain sentence', () => {
    const raw = new ProxyApiError(
      0,
      'NETWORK_ERROR',
      'fetch failed: java.net.UnknownHostException: Unable to resolve host "proxy-murex-pi.vercel.app"',
    )
    expect(userFacingError(raw, 'Payment failed')).toBe(NETWORK_ERROR_TEXT)
  })

  it('keeps messages that already explain themselves, and falls back for anything else', () => {
    expect(userFacingError(new ProxyApiError(429, 'RATE_LIMITED', 'Too many requests'), 'x')).toBe('Too many requests')
    expect(userFacingError(new Error('Payment request is over the live cap'), 'x')).toBe(
      'Payment request is over the live cap',
    )
    expect(userFacingError('nope', 'Payment failed')).toBe('Payment failed')
  })
})
