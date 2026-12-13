/**
 * Read-only validation script for live Jupiter Swap V2 `/jup/build` responses through the proxy.
 *
 * Fetches real quotes for BONK, JUP, WIF, and POPCAT across 0.10, 1, and 5 USDC at each
 * `maxAccounts` step (64 -> 40 -> 30 -> 20), runs the app's real instruction allowlist,
 * ALT-spoofing protection, transaction builder (`buildAtomicPayTx`, `buildSwapOnlyTx`,
 * `buildTransferOnlyTx`), and pre-sign verifiers (`verifyCompiledAtomicPayTx`,
 * `verifyCompiledSwapOnlyTx`, `verifyCompiledTransferOnlyTx`) against every live response.
 *
 * SAFETY:
 * - Strictly read-only: NEVER signs, simulates, or broadcasts any transaction.
 * - Never reads `.env` files or touches private keys.
 *
 * Run from `app/`:
 *   npx tsx scripts/validate-live-jup.ts
 */
import { address } from '@solana/kit'
import { createProxyClient, ProxyApiError, type ProxyClient } from '@/src/api/proxyClient'
import { buildAtomicPayTx, buildSwapOnlyTx, buildTransferOnlyTx, quoteForToken } from '@/src/payment/paymentFlow'
import {
  MAX_ACCOUNTS_LADDER,
  MAX_TX_SIZE_BYTES,
  type MaxAccountsStep,
  TransactionTooLargeError,
} from '@/src/payment/types'
import {
  verifyCompiledAtomicPayTx,
  verifyCompiledSwapOnlyTx,
  verifyCompiledTransferOnlyTx,
} from '@/src/payment/verifyTx'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const PROXY_URL = process.env.PROXY_URL?.trim() || 'https://tailpaysol.vercel.app'
const TAKER = '4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs'
const RECIPIENT = '9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi'
const REFERENCE = 'AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn'
const MIN_SPACING_MS = 1_250
const RATE_LIMIT_BACKOFF_MS = 5_000

const TOKENS = [
  { decimals: 5, mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK' },
  { decimals: 6, mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP' },
  { decimals: 6, mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF' },
  { decimals: 9, mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', symbol: 'POPCAT' },
] as const

const AMOUNTS = [
  { baseUnits: 100_000n, label: '0.10' },
  { baseUnits: 1_000_000n, label: '1' },
  { baseUnits: 5_000_000n, label: '5' },
] as const

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function createRateLimitedClient(inner: ProxyClient): ProxyClient {
  let lastCallAt = 0
  return {
    ...inner,
    async buildSwap(query) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const waitMs = Math.max(0, lastCallAt + MIN_SPACING_MS - Date.now())
        if (waitMs > 0) await sleep(waitMs)
        lastCallAt = Date.now()
        try {
          return await inner.buildSwap(query)
        } catch (error) {
          const isRateLimit =
            error instanceof ProxyApiError &&
            (error.status === 429 || error.code === 'RATE_LIMITED' || error.code === 'UPSTREAM_RATE_LIMITED')
          if (isRateLimit && attempt < 2) {
            await sleep(RATE_LIMIT_BACKOFF_MS)
            continue
          }
          throw error
        }
      }
      throw new Error('Rate-limit retries exhausted')
    },
  }
}

async function main(): Promise<void> {
  const client = createRateLimitedClient(createProxyClient({ baseUrl: PROXY_URL, useMocks: false }))
  const health = await client.getHealth()
  if (health.status !== 'ok') {
    throw new Error(`Proxy health failed: ${JSON.stringify(health)}`)
  }

  const pricesRes = await client.getPrices(TOKENS.map((t) => t.mint))
  let totalChecked = 0
  let atomicPassed = 0
  let atomicOversized = 0
  let swapOnlyPassed = 0
  let failures = 0
  const fitSummary: string[] = []

  console.log(`Live validation against ${PROXY_URL} (${new Date().toISOString()})`)
  console.log('Token | Amount | ma64 | ma40 | ma30 | ma20')
  console.log('------|--------|------|------|------|-----')

  for (const token of TOKENS) {
    const priceUsd = Number(pricesRes.prices[token.mint]?.priceUsd)
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
      throw new Error(`Missing live CoinGecko price for ${token.symbol}`)
    }

    for (const amount of AMOUNTS) {
      const cells: string[] = []
      let fittedAny = false
      const request = {
        amount: amount.label,
        recipient: RECIPIENT,
        references: [REFERENCE],
        splToken: USDC_MAINNET_MINT,
      }

      for (const maxAccounts of MAX_ACCOUNTS_LADDER as readonly MaxAccountsStep[]) {
        totalChecked++
        try {
          const quote = await quoteForToken({
            client,
            inputDecimals: token.decimals,
            inputMint: token.mint,
            inputPriceUsd: priceUsd,
            maxAccounts,
            outputMint: USDC_MAINNET_MINT,
            requiredOutputBaseUnits: amount.baseUnits,
            retryDelayMs: MIN_SPACING_MS,
            slippageBps: 100,
            taker: TAKER,
          })

          const swapTx = await buildSwapOnlyTx({
            payer: TAKER,
            quote,
            request,
            transferAmountBaseUnits: amount.baseUnits,
          })
          await verifyCompiledSwapOnlyTx(swapTx, { payer: address(TAKER) })
          swapOnlyPassed++

          const transferTx = await buildTransferOnlyTx({
            payer: TAKER,
            quote,
            request,
            transferAmountBaseUnits: amount.baseUnits,
          })
          await verifyCompiledTransferOnlyTx(transferTx, {
            outputMint: address(USDC_MAINNET_MINT),
            payer: address(TAKER),
            recipient: address(RECIPIENT),
            references: [address(REFERENCE)],
            transferAmountBaseUnits: amount.baseUnits,
          })

          try {
            const atomic = await buildAtomicPayTx({
              payer: TAKER,
              quote,
              request,
              transferAmountBaseUnits: amount.baseUnits,
            })
            await verifyCompiledAtomicPayTx(atomic, {
              outputMint: address(USDC_MAINNET_MINT),
              payer: address(TAKER),
              recipient: address(RECIPIENT),
              references: [address(REFERENCE)],
              transferAmountBaseUnits: amount.baseUnits,
            })
            atomicPassed++
            if (atomic.byteLength <= MAX_TX_SIZE_BYTES) {
              fittedAny = true
              cells.push(`${atomic.byteLength}B OK`)
            } else {
              atomicOversized++
              cells.push(`${atomic.byteLength}B >1232`)
            }
          } catch (error) {
            if (error instanceof TransactionTooLargeError) {
              atomicOversized++
              cells.push('oversized')
            } else {
              throw error
            }
          }
        } catch (error) {
          failures++
          const msg = error instanceof Error ? error.message : String(error)
          cells.push(`FAIL(${msg.slice(0, 32)})`)
          console.error(`  FAIL ${token.symbol} ${amount.label} USDC ma${maxAccounts}: ${msg}`)
        }
      }

      const row = `${token.symbol.padEnd(6)}| ${amount.label.padEnd(6)} | ${cells.join(' | ')}`
      console.log(row)
      if (!fittedAny) {
        fitSummary.push(`${token.symbol} ${amount.label} USDC did not fit <= ${MAX_TX_SIZE_BYTES}B`)
      }
    }
  }

  console.log('')
  console.log(
    `Summary: checked=${totalChecked}, swapOnlyPassed=${swapOnlyPassed}, atomicVerified=${atomicPassed}, oversized=${atomicOversized}, failures=${failures}`,
  )
  if (fitSummary.length > 0) {
    console.error('Unfitted pairs:', fitSummary.join('; '))
    process.exitCode = 1
  }
  if (failures > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})
