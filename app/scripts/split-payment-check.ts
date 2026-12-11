/**
 * Read-only mainnet check of the split payment (docs/TECHNICAL.md "Bölünmüş ödeme").
 *
 * For pairs of real coins: gets live Jupiter quotes and reports the size of both transactions
 * (Tx 1: first swap, Tx 2: second swap + exact USDC payment).
 *
 * SAFETY: never signs, simulates or sends a transaction, and reads no keys.
 *
 * Run from `app/`: ../proxy/node_modules/.bin/tsx scripts/split-payment-check.ts
 */
import { createProxyClient } from '@/src/api/proxyClient'
import { quoteForToken, shrinkIfTooLarge, shrinkSwapOnlyIfTooLarge } from '@/src/payment/paymentFlow'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const PAYER = '4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs'
const RECIPIENT = '9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi'
const REFERENCE = 'AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn'
const TOTAL = 1_000_000n
const FIRST_SHARE = 350_000n

const COINS = {
  BONK: { decimals: 5, mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  JUP: { decimals: 6, mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  POPCAT: { decimals: 9, mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr' },
  WEN: { decimals: 5, mint: 'WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk' },
  WIF: { decimals: 6, mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
} as const
type CoinName = keyof typeof COINS

const PAIRS: [CoinName, CoinName][] = [
  ['POPCAT', 'BONK'],
  ['WEN', 'BONK'],
  ['WIF', 'JUP'],
  ['BONK', 'POPCAT'],
]

const client = createProxyClient({
  baseUrl: process.env.PROXY_URL?.trim() || 'https://proxy-murex-pi.vercel.app',
  useMocks: false,
})

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
const request = (amount?: string) => ({
  amount,
  recipient: RECIPIENT,
  references: [REFERENCE],
  splToken: USDC_MAINNET_MINT,
})

async function measurePairs(): Promise<void> {
  const { prices } = await client.getPrices(Object.values(COINS).map((c) => c.mint))
  const quoteParams = (name: CoinName, requiredOutputBaseUnits: bigint) => ({
    client,
    inputDecimals: COINS[name].decimals,
    inputMint: COINS[name].mint,
    inputPriceUsd: Number(prices[COINS[name].mint]?.priceUsd),
    outputMint: USDC_MAINNET_MINT,
    requiredOutputBaseUnits,
    taker: PAYER,
  })

  for (const [first, second] of PAIRS) {
    try {
      const swapParams = quoteParams(first, FIRST_SHARE)
      const payParams = quoteParams(second, TOTAL - FIRST_SHARE)
      await wait(1_200)
      const swap = await shrinkSwapOnlyIfTooLarge({
        initialQuote: await quoteForToken(swapParams),
        payer: PAYER,
        quoteParams: swapParams,
        request: request(),
        transferAmountBaseUnits: FIRST_SHARE,
      })
      await wait(1_200)
      const pay = await shrinkIfTooLarge({
        initialQuote: await quoteForToken(payParams),
        payer: PAYER,
        quoteParams: payParams,
        request: request('1'),
        transferAmountBaseUnits: TOTAL,
        usdcFromEarlierSwapBaseUnits: FIRST_SHARE,
      })
      console.log(
        `35% ${first} + 65% ${second}: Tx 1 ${swap.byteLength} B (maxAccounts ${swap.maxAccounts}), ` +
          `Tx 2 ${pay.byteLength} B (maxAccounts ${pay.maxAccounts})`,
      )
    } catch (error) {
      console.log(`${first} + ${second}: ${errorText(error)}`)
    }
  }
}

async function main(): Promise<void> {
  console.log('Transaction sizes (limit 1232 B):')
  await measurePairs()
}

main().catch((error) => {
  console.error(errorText(error))
  process.exitCode = 1
})
