/**
 * Request money with real data: the CoinGecko fiat rate through the proxy, a Solana Pay QR
 * with a fresh `reference` from the app's builder, and a watch for the payment with
 * `findReference` (docs/TECHNICAL.md "Ekranlar" → Para iste).
 */
import { useEffect, useState } from 'react'
import { proxyClient, type ProxyClient } from '@/src/api/proxyClient'
import { buildSolanaPayUrl } from '@/src/solanaPay/builder'
import { findReference, type ReferenceCheck } from '@/src/solanaPay/findReference'
import { USDC_MAINNET_MINT, type BuiltSolanaPayUrl } from '@/src/solanaPay/types'
import type { FiatCode } from '../data/mock'

export interface Rate {
  /** Units of the currency per 1 USDC. */
  perUsdc: number
  rateText: string
}

/** The live CoinGecko rate. No fallback: a wrong rate would ask the payer for the wrong amount. */
export async function fetchLiveRate(client: ProxyClient, code: FiatCode): Promise<Rate> {
  const res = await client.getFiatRates(['usd', 'eur', 'try'])
  const perUsdc = res?.rates?.[code.toLowerCase()]
  if (typeof perUsdc !== 'number' || !Number.isFinite(perUsdc) || perUsdc <= 0) {
    throw new Error('No ' + code + ' rate')
  }
  return { perUsdc, rateText: '1 USDC = ' + perUsdc.toFixed(2) + ' ' + code }
}

/** The QR for a request into `recipient`, with a fresh reference to find the payment by. */
export function buildRequestUrl(recipient: string, usdc: number, fiatText: string): BuiltSolanaPayUrl {
  return buildSolanaPayUrl({
    amount: usdc.toFixed(2),
    label: 'tailpay',
    message: fiatText + ' request',
    recipient,
    splToken: USDC_MAINNET_MINT,
  })
}

export const WATCH_INTERVAL_MS = 3_000

/** Initial mount behavior for RequestAmount: fresh requests start at 0; RateUnavailable retries keep the amount. */
export function requestAmountMountState(keepAmount?: boolean): { resetInput: boolean; pristine: boolean } {
  const keep = keepAmount === true
  return { resetInput: !keep, pristine: !keep }
}

export interface RequestWatch {
  /** A payment with the reference arrived but for less than the request. */
  short: Extract<ReferenceCheck, { status: 'mismatch' }> | null
  /** The last check failed (network); it keeps trying. */
  offline: boolean
}

/**
 * Checks the reference every few seconds while the code is on screen and calls `onPaid` once
 * a transaction pays the request in full. Stops when `built` is null or the screen goes away.
 */
export function useRequestWatch(
  built: BuiltSolanaPayUrl | null,
  onPaid: (paid: Extract<ReferenceCheck, { status: 'paid' }>) => void,
  client: ProxyClient = proxyClient,
): RequestWatch {
  const [watch, setWatch] = useState<RequestWatch>({ short: null, offline: false })
  const reference = built?.references[0]

  useEffect(() => {
    if (!built || !reference || !built.amount) return
    const expected = { amount: built.amount, recipient: built.recipient, reference, splToken: built.splToken }
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const check = async () => {
      try {
        const res = await findReference(client, expected)
        if (!alive) return
        if (res.status === 'paid') {
          onPaid(res)
          return
        }
        setWatch({ short: res.status === 'mismatch' ? res : null, offline: false })
      } catch {
        if (!alive) return
        setWatch((w) => ({ ...w, offline: true }))
      }
      timer = setTimeout(check, WATCH_INTERVAL_MS)
    }
    timer = setTimeout(check, WATCH_INTERVAL_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // One watch per code; `onPaid` is read when the payment arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, reference, client])

  return watch
}
