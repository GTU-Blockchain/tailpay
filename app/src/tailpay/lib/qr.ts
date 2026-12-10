/**
 * ISO/IEC 18004 QR encoder: byte mode, versions 1–10, error correction level M.
 * Ported unchanged from the prototype so request codes stay scannable without a dependency.
 */

interface QrVersion {
  size: number
  ec: number
  g1c: number
  g1d: number
  g2c: number
  g2d: number
  align: number[]
}

const QR_VER: (QrVersion | null)[] = [
  null,
  { size: 21, ec: 10, g1c: 1, g1d: 16, g2c: 0, g2d: 0, align: [] },
  { size: 25, ec: 16, g1c: 1, g1d: 28, g2c: 0, g2d: 0, align: [6, 18] },
  { size: 29, ec: 26, g1c: 1, g1d: 44, g2c: 0, g2d: 0, align: [6, 22] },
  { size: 33, ec: 18, g1c: 2, g1d: 32, g2c: 0, g2d: 0, align: [6, 26] },
  { size: 37, ec: 24, g1c: 2, g1d: 43, g2c: 0, g2d: 0, align: [6, 30] },
  { size: 41, ec: 16, g1c: 4, g1d: 27, g2c: 0, g2d: 0, align: [6, 34] },
  { size: 45, ec: 18, g1c: 4, g1d: 31, g2c: 0, g2d: 0, align: [6, 22, 38] },
  { size: 49, ec: 22, g1c: 2, g1d: 38, g2c: 2, g2d: 39, align: [6, 24, 42] },
  { size: 53, ec: 22, g1c: 3, g1d: 36, g2c: 2, g2d: 37, align: [6, 26, 46] },
  { size: 57, ec: 26, g1c: 4, g1d: 43, g2c: 1, g2d: 44, align: [6, 28, 50] },
]

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
;(function initGF() {
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255]
})()

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsPoly(deg: number): number[] {
  let p = [1]
  for (let i = 0; i < deg; i++) {
    const next = new Array<number>(p.length + 1).fill(0)
    for (let j = 0; j < p.length; j++) {
      next[j] ^= p[j]
      next[j + 1] ^= gfMul(p[j], GF_EXP[i])
    }
    p = next
  }
  return p
}

function rsEncode(data: number[], ecLen: number): Uint8Array {
  const gen = rsPoly(ecLen)
  const rem = new Uint8Array(ecLen)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0]
    for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1]
    rem[ecLen - 1] = 0
    if (factor !== 0) {
      for (let k = 0; k < ecLen; k++) rem[k] ^= gfMul(gen[k + 1], factor)
    }
  }
  return rem
}

function utf8Bytes(text: string): number[] {
  const bytes: number[] = []
  for (let ci = 0; ci < text.length; ci++) {
    const code = text.charCodeAt(ci)
    if (code < 0x80) bytes.push(code)
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return bytes
}

export interface QrMatrix {
  size: number
  grid: Uint8Array[]
}

export function encodeQR(text: string): QrMatrix {
  const bytes = utf8Bytes(text)
  let ver = 1
  for (; ver <= 10; ver++) {
    const c0 = QR_VER[ver]!
    const cap = c0.g1c * c0.g1d + c0.g2c * c0.g2d
    const cb = ver <= 9 ? 8 : 16
    if (4 + cb + bytes.length * 8 <= cap * 8) break
  }
  if (ver > 10) throw new Error('QR payload too long')
  const cfg = QR_VER[ver]!
  const dataCap = cfg.g1c * cfg.g1d + cfg.g2c * cfg.g2d

  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
  }
  pushBits(4, 4)
  pushBits(bytes.length, ver <= 9 ? 8 : 16)
  for (const b of bytes) pushBits(b, 8)
  const remBits = dataCap * 8 - bits.length
  pushBits(0, Math.min(4, Math.max(0, remBits)))
  while (bits.length % 8 !== 0) bits.push(0)

  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]
    codewords.push(v)
  }
  let padIdx = 0
  while (codewords.length < dataCap) codewords.push(padIdx++ % 2 === 0 ? 0xec : 0x11)

  const dataBlocks: number[][] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0
  for (let b1 = 0; b1 < cfg.g1c; b1++) {
    const blk = codewords.slice(offset, offset + cfg.g1d)
    offset += cfg.g1d
    dataBlocks.push(blk)
    ecBlocks.push(rsEncode(blk, cfg.ec))
  }
  for (let b2 = 0; b2 < cfg.g2c; b2++) {
    const blk = codewords.slice(offset, offset + cfg.g2d)
    offset += cfg.g2d
    dataBlocks.push(blk)
    ecBlocks.push(rsEncode(blk, cfg.ec))
  }

  const finalBytes: number[] = []
  const maxD = Math.max(cfg.g1d, cfg.g2d)
  for (let ii = 0; ii < maxD; ii++) {
    for (const db of dataBlocks) if (ii < db.length) finalBytes.push(db[ii])
  }
  for (let ei = 0; ei < cfg.ec; ei++) {
    for (const eb of ecBlocks) finalBytes.push(eb[ei])
  }

  const N = cfg.size
  const mat: Int8Array[] = []
  const isFunc: Uint8Array[] = []
  for (let r = 0; r < N; r++) {
    mat.push(new Int8Array(N).fill(-1))
    isFunc.push(new Uint8Array(N))
  }

  const setMod = (r: number, c: number, dark: boolean | number, fn: boolean) => {
    if (r < 0 || r >= N || c < 0 || c >= N) return
    mat[r][c] = dark ? 1 : 0
    if (fn) isFunc[r][c] = 1
  }

  const placeFinder = (fr: number, fc: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = fr + dr
        const c = fc + dc
        if (r < 0 || r >= N || c < 0 || c >= N) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        setMod(r, c, inOuter && (onBorder || inInner), true)
      }
    }
  }
  placeFinder(0, 0)
  placeFinder(0, N - 7)
  placeFinder(N - 7, 0)

  for (const ar of cfg.align) {
    for (const ac of cfg.align) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === N - 7) || (ar === N - 7 && ac === 6)) continue
      for (let adr = -2; adr <= 2; adr++) {
        for (let adc = -2; adc <= 2; adc++) {
          const d = Math.max(Math.abs(adr), Math.abs(adc))
          setMod(ar + adr, ac + adc, d === 0 || d === 2, true)
        }
      }
    }
  }

  for (let ti = 8; ti < N - 8; ti++) {
    setMod(6, ti, ti % 2 === 0, true)
    setMod(ti, 6, ti % 2 === 0, true)
  }

  setMod(N - 8, 8, true, true)
  for (let fi = 0; fi <= 8; fi++) {
    if (fi !== 6) {
      isFunc[8][fi] = 1
      isFunc[fi][8] = 1
    }
    if (fi < 8) {
      isFunc[8][N - 1 - fi] = 1
      isFunc[N - 1 - fi][8] = 1
    }
  }

  if (ver >= 7) {
    let vBits = ver << 12
    let vrem = vBits
    for (let vi = 17; vi >= 12; vi--) {
      if ((vrem >> vi) & 1) vrem ^= 0x1f25 << (vi - 12)
    }
    vBits |= vrem
    for (let vj = 0; vj < 18; vj++) {
      const vbit = (vBits >> vj) & 1
      const va = Math.floor(vj / 3)
      const vb = N - 11 + (vj % 3)
      setMod(va, vb, vbit, true)
      setMod(vb, va, vbit, true)
    }
  }

  let bitIdx = 0
  const totalBits = finalBytes.length * 8
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    const upward = ((right < 6 ? right + 1 : right) - (N - 1)) % 4 === 0
    for (let step = 0; step < N; step++) {
      const rr = upward ? N - 1 - step : step
      for (let jj = 0; jj < 2; jj++) {
        const cc = right - jj
        if (isFunc[rr][cc]) continue
        let bit = 0
        if (bitIdx < totalBits) {
          bit = (finalBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1
          bitIdx++
        }
        mat[rr][cc] = bit
      }
    }
  }

  const maskFn = (m: number, r: number, c: number): boolean => {
    if (m === 0) return (r + c) % 2 === 0
    if (m === 1) return r % 2 === 0
    if (m === 2) return c % 3 === 0
    if (m === 3) return (r + c) % 3 === 0
    if (m === 4) return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    if (m === 5) return ((r * c) % 2) + ((r * c) % 3) === 0
    if (m === 6) return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  }

  const fmtCoords = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ]
  const applyFormat = (grid: Uint8Array[], m: number) => {
    const data5 = m // EC level M = 00
    let rem = data5 << 10
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10)
    }
    const fmt = ((data5 << 10) | rem) ^ 0x5412
    for (let k = 0; k < 15; k++) {
      const bit = (fmt >> (14 - k)) & 1
      grid[fmtCoords[k][0]][fmtCoords[k][1]] = bit
      if (k < 7) grid[N - 1 - k][8] = bit
      else grid[8][N - 15 + k] = bit
    }
  }

  const penalty = (g: Uint8Array[]): number => {
    let score = 0
    for (let r = 0; r < N; r++) {
      let run = 1
      for (let c = 1; c < N; c++) {
        if (g[r][c] === g[r][c - 1]) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
    for (let c = 0; c < N; c++) {
      let run = 1
      for (let r = 1; r < N; r++) {
        if (g[r][c] === g[r - 1][c]) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
    for (let r = 0; r < N - 1; r++) {
      for (let c = 0; c < N - 1; c++) {
        const s = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1]
        if (s === 0 || s === 4) score += 3
      }
    }
    let dark = 0
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) dark += g[r][c]
    score += Math.floor(Math.abs((dark * 100) / (N * N) - 50) / 5) * 10
    return score
  }

  let bestGrid: Uint8Array[] | null = null
  let bestScore = Infinity
  for (let m = 0; m < 8; m++) {
    const g: Uint8Array[] = []
    for (let r = 0; r < N; r++) {
      const copy = new Uint8Array(N)
      for (let c = 0; c < N; c++) {
        copy[c] = isFunc[r][c] ? mat[r][c] : mat[r][c] ^ (maskFn(m, r, c) ? 1 : 0)
      }
      g.push(copy)
    }
    applyFormat(g, m)
    const sc = penalty(g)
    if (sc < bestScore) {
      bestScore = sc
      bestGrid = g
    }
  }
  return { size: N, grid: bestGrid! }
}

const pathCache = new Map<string, { total: number; d: string }>()

/** SVG path data (1 unit per module) with a quiet zone of `quiet` modules. */
export function qrPath(text: string, quiet = 4): { total: number; d: string } {
  const key = quiet + '|' + text
  const hit = pathCache.get(key)
  if (hit) return hit
  const qr = encodeQR(text)
  const total = qr.size + quiet * 2
  let d = ''
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.grid[r][c]) d += 'M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z'
    }
  }
  const out = { total, d }
  pathCache.set(key, out)
  return out
}
