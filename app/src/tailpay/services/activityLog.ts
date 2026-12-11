/**
 * Live activity is kept on the phone, per wallet address (docs/TECHNICAL.md "Ekranlar").
 * Pure helpers: storage keys, (de)serialising and the day/time labels shown in the list.
 */
import type { ActivityItem } from '../data/mock'

export const ACTIVITY_LIMIT = 50

export function activityKey(address: string): string {
  return 'tailpay.activity.' + address
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Day heading and times for an item made at `at`, relative to `now` (local time). */
export function activityLabels(at: number, now: number): Pick<ActivityItem, 'day' | 'timeShort' | 'timeFull'> {
  const when = new Date(at)
  const today = new Date(now)
  const days = Math.round((startOfDay(today) - startOfDay(when)) / 86_400_000)
  const time = pad(when.getHours()) + ':' + pad(when.getMinutes())
  let day: string
  if (days === 0) day = 'Today'
  else if (days === 1) day = 'Yesterday'
  else {
    day = when.getDate() + ' ' + MONTHS[when.getMonth()]
    if (when.getFullYear() !== today.getFullYear()) day += ' ' + when.getFullYear()
  }
  const justNow = now - at >= 0 && now - at < 60_000
  return { day, timeShort: justNow ? 'Just now' : time, timeFull: day + ', ' + (justNow ? 'just now' : time) }
}

/** Items to store: real ones (with a time), newest first, capped. */
export function serializeActivity(items: ActivityItem[]): string {
  const kept = items.filter((i) => typeof i.at === 'number').slice(0, ACTIVITY_LIMIT)
  return JSON.stringify(kept)
}

function isItem(v: unknown): v is ActivityItem {
  if (!v || typeof v !== 'object') return false
  const i = v as Record<string, unknown>
  return (
    typeof i.id === 'string' &&
    typeof i.at === 'number' &&
    (i.type === 'paid' || i.type === 'received' || i.type === 'failed') &&
    typeof i.title === 'string' &&
    typeof i.amountUsdc === 'number' &&
    typeof i.amountDisplay === 'string'
  )
}

/** Stored items with fresh labels; anything unreadable is dropped. */
export function parseActivity(raw: string | null, now: number): ActivityItem[] {
  if (!raw) return []
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(data)) return []
  return data
    .filter(isItem)
    .map((i) => ({ ...i, ...activityLabels(i.at as number, now) }))
    .sort((a, b) => (b.at as number) - (a.at as number))
    .slice(0, ACTIVITY_LIMIT)
}

/** Stored items joined with any made before they finished loading, newest first. */
export function mergeActivity(current: ActivityItem[], stored: ActivityItem[]): ActivityItem[] {
  const ids = new Set(current.map((i) => i.id))
  return [...current, ...stored.filter((i) => !ids.has(i.id))]
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, ACTIVITY_LIMIT)
}
