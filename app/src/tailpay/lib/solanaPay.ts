import { sanitizeSolanaPayText } from '@/src/solanaPay/parser'
import type { SolanaPayTransferRequest } from '@/src/solanaPay/types'
import { USDC_MINT } from '../data/mock'
import { shortAddress } from './format'

export interface PaymentRequest {
  recipient: string
  recipientShort: string
  amount: number
  label: string
  splToken?: string
  /** The request exactly as parsed from the QR or link; the live payment is built from this. */
  transfer?: SolanaPayTransferRequest
  /** The link had no amount, so the default amount is used. */
  isDefaultAmount?: boolean
}

/**
 * Parses a Solana Pay transfer request:
 *   solana:<recipient>?amount=<n>&spl-token=<mint>&label=<text>
 * Returns null for anything that isn't a usable request.
 */
export function parseSolanaPayUrl(raw: string): PaymentRequest | null {
  const text = raw.trim()
  if (!text.toLowerCase().startsWith('solana:')) return null
  const body = text.slice('solana:'.length)
  const [recipient, query = ''] = body.split('?')
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(recipient)) return null

  const params: Record<string, string> = {}
  for (const pair of query.split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const k = eq === -1 ? pair : pair.slice(0, eq)
    const v = eq === -1 ? '' : pair.slice(eq + 1)
    try {
      params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '))
    } catch {
      params[k] = v
    }
  }

  const amount = Number(params.amount)
  if (!isFinite(amount) || amount <= 0) return null

  return {
    recipient,
    recipientShort: shortAddress(recipient),
    amount,
    label: (params.label ? sanitizeSolanaPayText(params.label) : '') || shortAddress(recipient),
    splToken: params['spl-token'],
  }
}

export function buildSolanaPayUrl(recipient: string, usdc: number): string {
  return 'solana:' + recipient + '?amount=' + usdc.toFixed(2) + '&spl-token=' + USDC_MINT
}
