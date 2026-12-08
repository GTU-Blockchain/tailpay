/**
 * Locked-token constants for the evaluation engine.
 * Product rule (CLAUDE.md & docs/TECHNICAL.md): Locked tokens (SOL, SKR, etc.) are never recommended.
 */

/** Sentinel mint identifier used for native SOL balances in wallet holdings. */
export const NATIVE_SOL_MINT = 'SOL'

/** Wrapped SOL (wSOL) SPL token mint on Solana. */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'

/**
 * Solana Mobile Seeker (SKR) utility/governance token mint (published on solanamobile.com).
 * Verified: priced on CoinGecko onchain (network `solana`).
 * Seeker Genesis Token is an NFT, not a payment token, so it is not listed here.
 */
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'

/** Mainnet USDC SPL token mint. */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** Set of mint identifiers that must never be recommended for spending. */
export const LOCKED_TOKEN_MINTS: ReadonlySet<string> = new Set([NATIVE_SOL_MINT, WSOL_MINT, SKR_MINT])

export function isLockedToken(mint: string): boolean {
  return LOCKED_TOKEN_MINTS.has(mint)
}
