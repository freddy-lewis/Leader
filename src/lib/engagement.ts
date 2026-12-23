import { todayISO, type LeaderEvent } from "@/lib/events"
import type { Person, Referral } from "@/lib/people"

/**
 * Engagement beyond "registered", computed in the browser.
 *
 * Attendance is only known where people were checked in (Luma's export or Leader's
 * Check-in page). Few were, so not being checked in proves nothing on its own:
 * a no-show is only counted at events where check-in covered most of the room.
 */

/** Share of the people with a place who must be checked in before missing check-in counts as a no-show. */
export const CHECKIN_COVERAGE = 0.6

export interface Engagement {
  /** Past dated events they had a place at (registered, not waitlisted). */
  hadPlace: number
  /** Past events they were checked in at: confirmed attendance. */
  attended: number
  /** Had a place at an event where check-in covered the room, and weren't checked in. */
  noShows: number
  /** Past events they were only waitlisted for. */
  waitlisted: number
  /** People who registered through their invite link. */
  referrals: Referral[]
  /** Of those, how many had a place. */
  referralsWithPlace: number
  /** Who referred them, first time it happened. */
  referredById: string | null
  /** How they found your events, earliest first, each once. */
  sources: string[]
  /** Luma feedback ratings they gave. */
  ratings: number[]
  /** Answered "yes" to "Have you attended before?" at some point. */
  saidAttendedBefore: boolean
}

/** Events where check-in covered enough of the room for a missing check-in to mean a no-show. */
export function countedEvents(events: LeaderEvent[]) {
  const today = todayISO()
  return new Set(
    events.filter((e) => e.date && e.date < today && e.placeCount > 0 && e.checkedInCount / e.placeCount >= CHECKIN_COVERAGE).map((e) => e.id),
  )
}

export function engagementOf(p: Person, events: LeaderEvent[], counted = countedEvents(events)): Engagement {
  const today = todayISO()
  const dated = new Map(events.filter((e) => e.date).map((e) => [e.id, e.date!]))
  const place = new Set<string>()
  const attended = new Set<string>()
  const waitlisted = new Set<string>()
  const sources: string[] = []
  const ratings: number[] = []
  let referredById: string | null = null
  let saidAttendedBefore = false
  for (const r of p.registrations) {
    if (r.source && !sources.includes(r.source)) sources.push(r.source)
    if (r.rating) ratings.push(r.rating)
    if (r.attendedBefore === "yes") saidAttendedBefore = true
    referredById ??= r.referredById
    const date = r.eventId ? dated.get(r.eventId) : undefined
    if (!date || date >= today) continue
    if (r.status === "checked in") attended.add(r.eventId!)
    if (r.status === "waitlist") waitlisted.add(r.eventId!)
    else place.add(r.eventId!)
  }
  for (const id of place) waitlisted.delete(id)
  const noShows = [...place].filter((id) => counted.has(id) && !attended.has(id)).length
  // One person can register through someone's link at several events; count people, not registrations.
  const seen = new Map<string, Referral>()
  for (const r of p.referrals) {
    const prev = seen.get(r.personId)
    if (!prev || (prev.status === "waitlist" && r.status !== "waitlist")) seen.set(r.personId, r)
  }
  const referrals = [...seen.values()]
  return {
    hadPlace: place.size,
    attended: attended.size,
    noShows,
    waitlisted: waitlisted.size,
    referrals,
    referralsWithPlace: referrals.filter((r) => r.status !== "waitlist").length,
    referredById,
    sources,
    ratings,
    saidAttendedBefore,
  }
}

/**
 * A champion: brought someone through their invite link, was checked in at 2+ events, or had
 * a place at 4+ events with no no-shows (about the top 3% of regulars, while attendance is unknown).
 */
export const isChampion = (e: Engagement) => e.referrals.length >= 1 || e.attended >= 2 || (e.hadPlace >= 4 && e.noShows === 0)

/** What makes someone a champion, in plain words (tooltips and info boxes). */
export const CHAMPION_RULE =
  "A champion brought someone through their invite link, was checked in at 2 or more events, or had a place at 4 or more past events and never missed one where check-ins were reliable."

/** Which of the champion rules this person meets, e.g. "Brought 2 people". */
export function championReasons(e: Engagement): string[] {
  const out: string[] = []
  if (e.referrals.length) out.push(`Brought ${e.referrals.length} ${e.referrals.length === 1 ? "person" : "people"}`)
  if (e.attended >= 2) out.push(`Checked in at ${e.attended} events`)
  if (e.hadPlace >= 4 && e.noShows === 0) out.push(`Had a place at ${e.hadPlace} past events, no no-shows`)
  return out
}
