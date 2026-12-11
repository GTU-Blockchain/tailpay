import type { CoinDef, CoinId } from '../data/coins'

/** Spendable coins Home shows before "Show N more". */
export const HOME_VISIBLE_COINS = 5

export interface HomeLedger {
  /** Spendable coins on screen, in order. */
  shown: CoinId[]
  /** How many spendable coins are folded away (0 when expanded or when there are few). */
  hiddenCount: number
  /** Locked coins (SOL, SKR): always shown, under the spendable ones. */
  locked: CoinId[]
}

/**
 * Splits Home's coin list so a wallet with many coins still fits: the first few spendable coins,
 * then a "Show N more" row, then the locked coins. Coins without a price go last, since they are
 * usually unsolicited airdrops. `keep` (the coin whose balance is animating after a payment)
 * is always shown.
 */
export function homeLedger(
  order: CoinId[],
  coins: Record<CoinId, CoinDef>,
  balances: Partial<Record<CoinId, number>>,
  expanded: boolean,
  keep?: CoinId | null,
): HomeLedger {
  const spendable = order.filter((id) => coins[id]?.spendable)
  const unpriced = (id: CoinId) => coins[id]?.priceUsd === null && (balances[id] ?? 0) > 0
  const ordered = [...spendable.filter((id) => !unpriced(id)), ...spendable.filter(unpriced)]
  const locked = order.filter((id) => coins[id] && !coins[id].spendable)

  if (expanded || ordered.length <= HOME_VISIBLE_COINS + 1) {
    // Folding away a single coin would only swap one row for another.
    return { shown: ordered, hiddenCount: 0, locked }
  }
  const shown = ordered.slice(0, HOME_VISIBLE_COINS)
  if (keep && ordered.includes(keep) && !shown.includes(keep)) shown.push(keep)
  return { shown, hiddenCount: ordered.length - shown.length, locked }
}
