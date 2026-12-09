import {
  AllowedRpcMethod,
  CgFiatResponse,
  CgPoolsResponse,
  CgPricesResponse,
  HealthResponse,
  JsonRpcSuccessResponse,
  JupBuildQuery,
  JupBuildResponse,
  TokenPoolsData,
  TokenPriceData,
} from '@/src/api/contract'

export const MOCK_MINTS = {
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  POPCAT: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
  SKR: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  WSOL: 'So11111111111111111111111111111111111111112',
} as const

export const MOCK_HEALTH: HealthResponse = {
  services: {
    coingecko: true,
    jupiter: true,
    rpc: true,
  },
  status: 'ok',
  uptimeSeconds: 120,
}

const MOCK_PRICE_TABLE: Record<string, TokenPriceData> = {
  [MOCK_MINTS.WIF]: {
    h24PriceChangePercentage: '4.75',
    h24VolumeUsd: '15000000',
    priceUsd: '2.45',
    totalReserveInUsd: '8500000',
  },
  [MOCK_MINTS.BONK]: {
    h24PriceChangePercentage: '-1.80',
    h24VolumeUsd: '24000000',
    priceUsd: '0.000028',
    totalReserveInUsd: '12400000',
  },
  [MOCK_MINTS.POPCAT]: {
    h24PriceChangePercentage: '-8.40',
    h24VolumeUsd: '3200000',
    priceUsd: '0.72',
    totalReserveInUsd: '950000',
  },
  [MOCK_MINTS.USDC]: {
    h24PriceChangePercentage: '0.01',
    h24VolumeUsd: '800000000',
    priceUsd: '1.00',
    totalReserveInUsd: '450000000',
  },
  [MOCK_MINTS.WSOL]: {
    h24PriceChangePercentage: '2.10',
    h24VolumeUsd: '900000000',
    priceUsd: '185.00',
    totalReserveInUsd: '600000000',
  },
  [MOCK_MINTS.SKR]: {
    h24PriceChangePercentage: '1.25',
    h24VolumeUsd: '1200000',
    priceUsd: '0.42',
    totalReserveInUsd: '2100000',
  },
}

const MOCK_POOLS_TABLE: Record<string, TokenPoolsData> = {
  [MOCK_MINTS.WIF]: {
    address: MOCK_MINTS.WIF,
    coingeckoCoinId: 'dogwifcoin',
    decimals: 6,
    imageUrl: null,
    name: 'dogwifhat',
    priceUsd: '2.45',
    symbol: 'WIF',
    topPools: [
      {
        dex: 'raydium',
        name: 'WIF / SOL',
        poolAddress: 'EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cN2bC',
        poolCreatedAt: '2023-11-20T12:00:00Z',
        priceChangePercentage: {
          d7: null,
          h1: '1.1',
          h24: '4.75',
          h6: '-0.5',
          m15: '0.3',
          m30: '-0.2',
          m5: '0.1',
        },
        reserveInUsd: '4200000.5',
        volume24hUsd: '9100000.25',
      },
    ],
    totalReserveInUsd: '8500000',
    volume24hUsd: '15000000',
  },
  [MOCK_MINTS.BONK]: {
    address: MOCK_MINTS.BONK,
    coingeckoCoinId: 'bonk',
    decimals: 5,
    imageUrl: null,
    name: 'Bonk',
    priceUsd: '0.000028',
    symbol: 'BONK',
    topPools: [
      {
        dex: 'orca',
        name: 'BONK / SOL',
        poolAddress: '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9',
        poolCreatedAt: '2022-12-25T00:00:00Z',
        priceChangePercentage: {
          d7: null,
          h1: '-0.2',
          h24: '-1.80',
          h6: '-1.1',
          m15: '0.0',
          m30: '-0.1',
          m5: '0.0',
        },
        reserveInUsd: '6100000',
        volume24hUsd: '11500000',
      },
    ],
    totalReserveInUsd: '12400000',
    volume24hUsd: '24000000',
  },
  [MOCK_MINTS.POPCAT]: {
    address: MOCK_MINTS.POPCAT,
    coingeckoCoinId: 'popcat',
    decimals: 9,
    imageUrl: null,
    name: 'Popcat',
    priceUsd: '0.72',
    symbol: 'POPCAT',
    topPools: [
      {
        dex: 'raydium',
        name: 'POPCAT / SOL',
        poolAddress: 'FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo',
        poolCreatedAt: '2024-01-10T09:00:00Z',
        priceChangePercentage: {
          d7: null,
          h1: '-1.4',
          h24: '-8.40',
          h6: '-4.2',
          m15: '-0.5',
          m30: '-0.8',
          m5: '-0.2',
        },
        reserveInUsd: '480000',
        volume24hUsd: '1700000',
      },
    ],
    totalReserveInUsd: '950000',
    volume24hUsd: '3200000',
  },
}

export function getMockPrices(addresses: string[]): CgPricesResponse {
  const prices: Record<string, TokenPriceData> = {}
  for (const addr of addresses) {
    prices[addr] = MOCK_PRICE_TABLE[addr] ?? {
      h24PriceChangePercentage: '0.0',
      h24VolumeUsd: '12000',
      priceUsd: '0.05',
      totalReserveInUsd: '45000',
    }
  }
  return { cached: true, network: 'solana', prices }
}

export function getMockPools(addresses: string[]): CgPoolsResponse {
  const tokens: Record<string, TokenPoolsData> = {}
  for (const addr of addresses) {
    if (MOCK_POOLS_TABLE[addr]) {
      tokens[addr] = MOCK_POOLS_TABLE[addr]
    }
  }
  return { cached: true, network: 'solana', tokens }
}

export function getMockFiatRates(vs: string[]): CgFiatResponse {
  const allRates: Record<string, number> = {
    eur: 0.92,
    try: 35.5,
    usd: 1,
  }
  const rates: Record<string, number> = {}
  for (const code of vs) {
    const lower = code.toLowerCase()
    if (lower in allRates) {
      rates[lower] = allRates[lower]
    }
  }
  return {
    base: 'usd-coin',
    cached: true,
    lastUpdatedAt: 1733600000,
    rates,
  }
}

export function getMockJupBuild(query: JupBuildQuery): JupBuildResponse {
  const slippageBps = Number(query.slippageBps ?? '100') || 100
  const priceUsd = Number(MOCK_PRICE_TABLE[query.inputMint]?.priceUsd ?? '0.05')
  const decimals = MOCK_POOLS_TABLE[query.inputMint]?.decimals ?? 6
  const inputUnits = Number(query.amount)
  const computedOut =
    Number.isFinite(inputUnits) && inputUnits > 0
      ? Math.max(1, Math.floor((inputUnits / 10 ** decimals) * priceUsd * 1e6))
      : 102_000
  const computedThreshold = Math.max(1, Math.floor((computedOut * (10_000 - slippageBps)) / 10_000))
  const outAmount = String(computedOut)
  const otherAmountThreshold = String(computedThreshold)

  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: new Array<number>(32).fill(7),
      lastValidBlockHeight: 300_000_150,
    },
    cleanupInstruction: null,
    // Matches real Jupiter Swap V2 /build responses: only SetComputeUnitPrice is returned (4,472 microLamports).
    computeBudgetInstructions: [
      {
        accounts: [],
        data: 'A3gRAAAAAAAA',
        programId: 'ComputeBudget111111111111111111111111111111',
      },
    ],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold,
    otherInstructions: [],
    outAmount,
    outputMint: query.outputMint,
    priceImpactPct: '0.0012',
    routePlan: [
      {
        bps: 10000,
        percent: 100,
        swapInfo: {
          ammKey: 'EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cN2bC',
          inAmount: query.amount,
          inputMint: query.inputMint,
          label: 'Raydium',
          outAmount,
          outputMint: query.outputMint,
        },
      },
    ],
    setupInstructions: [],
    slippageBps,
    swapInstruction: {
      accounts: [{ isSigner: true, isWritable: true, pubkey: query.taker }],
      data: 'AAAA',
      programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
  }
}

export function getMockRpcResult(method: AllowedRpcMethod, id: string | number | null): JsonRpcSuccessResponse {
  switch (method) {
    case 'getBalance':
      return { id, jsonrpc: '2.0', result: { context: { slot: 300_000_000 }, value: 150_000_000 } }
    case 'getBlockHeight':
      return { id, jsonrpc: '2.0', result: 300_000_000 }
    case 'getLatestBlockhash':
      return {
        id,
        jsonrpc: '2.0',
        result: {
          context: { slot: 300_000_000 },
          value: {
            blockhash: '11111111111111111111111111111111',
            lastValidBlockHeight: 300_000_150,
          },
        },
      }
    case 'simulateTransaction':
      return {
        id,
        jsonrpc: '2.0',
        result: {
          context: { slot: 300_000_000 },
          value: {
            err: null,
            logs: ['Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 success'],
            unitsConsumed: 132_450,
          },
        },
      }
    case 'getSignaturesForAddress':
      return { id, jsonrpc: '2.0', result: [] }
    case 'getTokenAccountsByOwner':
      return { id, jsonrpc: '2.0', result: { context: { slot: 300_000_000 }, value: [] } }
    case 'getSignatureStatuses':
      return { id, jsonrpc: '2.0', result: { context: { slot: 300_000_000 }, value: [null] } }
    case 'getAccountInfo':
      return { id, jsonrpc: '2.0', result: { context: { slot: 300_000_000 }, value: null } }
    case 'getMultipleAccounts':
      return { id, jsonrpc: '2.0', result: { context: { slot: 300_000_000 }, value: [] } }
    case 'getTransaction':
      return { id, jsonrpc: '2.0', result: null }
    case 'sendTransaction':
      return {
        id,
        jsonrpc: '2.0',
        result: 'MockSignature1111111111111111111111111111111111111111111111111111111111111111',
      }
  }
}
