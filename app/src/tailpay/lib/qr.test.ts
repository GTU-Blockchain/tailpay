import createQr from 'qrcode-generator'
import { describe, expect, it } from 'vitest'
import { buildRequestUrl } from '../services/liveRequest'
import { qrPath } from './qr'

const ME = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

describe('qrPath', () => {
  it('draws a real request code, with reference, label and message', () => {
    const url = buildRequestUrl(ME, 4.88, '250.00 TRY').url
    expect(url.length).toBeGreaterThan(213) // over what the old fixed-size encoder could hold
    const { total, d } = qrPath(url)
    expect(total).toBeGreaterThan(57 + 8)
    expect(d.length).toBeGreaterThan(0)
  })

  it('matches the encoder module for module, with a quiet zone', () => {
    const text = 'solana:' + ME + '?amount=0.10'
    const qr = createQr(0, 'M')
    qr.addData(text)
    qr.make()
    const size = qr.getModuleCount()
    const { total, d } = qrPath(text, 4)
    expect(total).toBe(size + 8)
    let dark = 0
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (qr.isDark(r, c)) dark++
    expect(d.split('M').length - 1).toBe(dark)
    expect(d.startsWith('M4,4')).toBe(true) // the top-left finder starts at the quiet zone edge
  })
})
