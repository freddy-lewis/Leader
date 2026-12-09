import { todayISO, type LeaderEvent } from "@/lib/events"

/**
 * Turnout: how many actually came. The organiser's headcount wins (it can
 * include walk-ins and people nobody checked in); without one, the people
 * checked in at the door (in Leader or Luma) count.
 */

/** How many came and how we know, or null if neither was recorded. */
export function came(e: LeaderEvent): { n: number; from: "headcount" | "check-ins" } | null {
  if (e.headcount !== null) return { n: e.headcount, from: "headcount" }
  if (e.checkedInCount > 0) return { n: e.checkedInCount, from: "check-ins" }
  return null
}

/** Share of the people with a place (registered, not waitlisted) who turned up. Null if not counted. */
export function showUpRate(e: LeaderEvent) {
  const c = came(e)
  return c && e.placeCount > 0 ? c.n / e.placeCount : null
}

/** Past dated events with a headcount or check-ins, oldest first. */
export function countedEvents(events: LeaderEvent[]) {
  const today = todayISO()
  return events
    .filter((e) => e.date && e.date < today && showUpRate(e) !== null)
    .sort((a, b) => a.date!.localeCompare(b.date!))
}

function quantile(sorted: number[], q: number) {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo)
}

/** The middle show-up rate across counted past events, or null if none are counted. */
export function typicalRate(events: LeaderEvent[]) {
  const rates = countedEvents(events).map((e) => showUpRate(e)!).sort((a, b) => a - b)
  return rates.length ? quantile(rates, 0.5) : null
}

export interface Forecast {
  /** Most likely turnout: places × the median show-up rate. */
  expected: number
  low: number
  high: number
  /** Show-up rates the forecast is based on. */
  median: number
  lowRate: number
  highRate: number
  basedOn: number
}

/**
 * Expected turnout for an event from the show-up rates of past events with a
 * headcount. With 4 or more, the range is the middle half of those rates;
 * with fewer, it runs from the lowest to the highest.
 */
export function forecastTurnout(event: LeaderEvent, events: LeaderEvent[]): Forecast | null {
  const rates = countedEvents(events)
    .filter((e) => e.id !== event.id)
    .map((e) => showUpRate(e)!)
    .sort((a, b) => a - b)
  if (!rates.length || !event.placeCount) return null
  const median = quantile(rates, 0.5)
  const lowRate = rates.length >= 4 ? quantile(rates, 0.25) : rates[0]
  const highRate = rates.length >= 4 ? quantile(rates, 0.75) : rates[rates.length - 1]
  const places = event.placeCount
  return {
    expected: Math.round(places * median),
    low: Math.round(places * lowRate),
    high: Math.round(places * highRate),
    median,
    lowRate,
    highRate,
    basedOn: rates.length,
  }
}

export const percent = (rate: number) => `${Math.round(rate * 100)}%`
