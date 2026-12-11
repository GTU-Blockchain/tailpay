import type { CoinDef } from '../data/coins'

function groupInt(n: number): string {
  const s = Math.trunc(Math.abs(n)).toString()
  const out = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (n < 0 ? '-' : '') + out
}

/** Fixed decimals with en-US grouping; avoids relying on Intl support in Hermes. */
export function formatFixed(n: number, decimals: number): string {
  const fixed = Math.abs(n).toFixed(decimals)
  const [intPart, frac] = fixed.split('.')
  const sign = n < 0 && Number(fixed) !== 0 ? '-' : ''
  return sign + groupInt(Number(intPart)) + (frac ? '.' + frac : '')
}

export type BalanceFormat = Pick<CoinDef, 'decimals' | 'trimInt' | 'trimTrailing'>

export function formatBalance(def: BalanceFormat, amount: number): string {
  if (def.decimals === 0) return groupInt(Math.round(amount))
  if (def.trimInt && Math.abs(amount - Math.round(amount)) < 0.001) {
    return groupInt(Math.round(amount))
  }
  if (def.trimTrailing) {
    let s = formatFixed(amount, def.decimals)
    // Trim trailing zeros but keep at least one decimal.
    while (s.endsWith('0') && s.split('.')[1].length > 1) s = s.slice(0, -1)
    return s
  }
  return formatFixed(amount, def.decimals)
}

export function formatUsd(val: number): string {
  return '$' + formatFixed(val, 2)
}

/** USDC has 6 decimals: show at least 2 and up to 6, so 0.004 stays 0.004 and is never rounded to 0.00. */
function usdcParts(val: number): { whole: string; cents: string } {
  const [w, c] = Math.max(0, Number(val) || 0)
    .toFixed(6)
    .split('.')
  const trimmed = c.replace(/0+$/, '')
  return { whole: groupInt(Number(w)), cents: trimmed.length < 2 ? trimmed.padEnd(2, '0') : trimmed }
}

export function formatUsdc(val: number): string {
  const p = usdcParts(Math.abs(val))
  const sign = val < 0 && p.whole + p.cents !== '000' ? '-' : ''
  return sign + p.whole + '.' + p.cents + ' USDC'
}

export function splitDecimalParts(val: number): { whole: string; cents: string } {
  return usdcParts(val)
}

export type LengthClass = '' | 'long' | 'xlong'

export function heroLengthClass(wholeStr: string, hasUnit: boolean): LengthClass {
  const wLen = wholeStr.length
  if (wLen >= 8 || (wLen >= 7 && hasUnit)) return 'xlong'
  if (wLen >= 5 || (wLen >= 4 && hasUnit)) return 'long'
  return ''
}

export function figureLengthClass(textLen: number): LengthClass {
  if (textLen >= 12) return 'xlong'
  if (textLen >= 9) return 'long'
  return ''
}

/** "7xKp9mR4…pN3vX1" → "7xKp9m…3vX1" */
export function shortAddress(addr: string): string {
  if (addr.length <= 12) return addr
  return addr.slice(0, 6) + '…' + addr.slice(-4)
}
