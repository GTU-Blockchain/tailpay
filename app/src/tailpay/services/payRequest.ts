import { resolveUsdcPaymentRequest } from '@/src/payment/confirmFlow'
import { parseSolanaPayUrl as parseTransferRequest } from '@/src/solanaPay/parser'
import { shortAddress } from '../lib/format'
import { parseSolanaPayUrl as parseDemoRequest, type PaymentRequest } from '../lib/solanaPay'
import { LIVE_WALLET } from './useLiveWallet'

export type PayLinkResult = { ok: true; request: PaymentRequest } | { ok: false; message: string }

/**
 * Reads a scanned or pasted Solana Pay link with the app's own parser and checks that it is
 * a USDC payment the app can make. Mock mode keeps tailpay's demo parser for its demo codes.
 */
export function parsePayLink(text: string, live: boolean = LIVE_WALLET): PayLinkResult {
  if (!live) {
    const demo = parseDemoRequest(text)
    return demo ? { ok: true, request: demo } : { ok: false, message: 'Not a Solana Pay code' }
  }

  const parsed = parseTransferRequest(text)
  if (!parsed.ok) {
    return {
      ok: false,
      message: parsed.type === 'unsupported' ? 'This Solana Pay link is not supported' : 'Not a Solana Pay code',
    }
  }

  try {
    const resolved = resolveUsdcPaymentRequest(parsed.request)
    return {
      ok: true,
      request: {
        recipient: resolved.recipient,
        recipientShort: shortAddress(resolved.recipient),
        amount: Number(resolved.amountUsdc),
        label: parsed.request.label?.trim() || shortAddress(resolved.recipient),
        splToken: parsed.request.splToken,
        transfer: parsed.request,
        isDefaultAmount: resolved.isDefaultAmount,
      },
    }
  } catch {
    return { ok: false, message: 'Only USDC payment codes are supported' }
  }
}
