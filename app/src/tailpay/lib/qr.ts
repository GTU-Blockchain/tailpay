/**
 * QR codes for tailpay, drawn as one SVG path. Encoded with `qrcode-generator` (the library the
 * rest of the app uses), error correction level M, size picked to fit the text: a Solana Pay
 * request with a `reference`, label and message is too long for small fixed versions.
 */
import createQr from 'qrcode-generator'

const pathCache = new Map<string, { total: number; d: string }>()

/** SVG path data (1 unit per module) with a quiet zone of `quiet` modules. */
export function qrPath(text: string, quiet = 4): { total: number; d: string } {
  const key = quiet + '|' + text
  const hit = pathCache.get(key)
  if (hit) return hit
  const qr = createQr(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  const total = size + quiet * 2
  let d = ''
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (qr.isDark(r, c)) d += 'M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z'
    }
  }
  const out = { total, d }
  pathCache.set(key, out)
  return out
}
