import { countedEvents, engagementOf, isChampion } from "@/lib/engagement"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { isOrganisation, type Person } from "@/lib/people"

/**
 * Warm intros: who could introduce you to a person or a company, from what Leader already knows.
 * A link needs a real reason (an invite link either way, the same employer now or before, or a
 * teammate already in touch). Going to the same events only strengthens a link: a 200-person
 * meetup doesn't mean two people met.
 */

export interface Connector {
  person: Person
  score: number
  reasons: string[]
}

const lower = (s: string) => s.trim().toLowerCase()
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Past dated events someone had a place at (registered, not waitlisted). */
function placesAt(p: Person, past: Set<string>) {
  return new Set(p.registrations.filter((r) => r.eventId && past.has(r.eventId) && r.status !== "waitlist").map((r) => r.eventId!))
}

function context(people: Person[], events: LeaderEvent[]) {
  const today = todayISO()
  const past = new Set(events.filter((e) => e.date && e.date < today).map((e) => e.id))
  const counted = countedEvents(events)
  const byId = new Map(people.map((p) => [p.id, p]))
  const champion = new Map<string, boolean>()
  const isChamp = (p: Person) => {
    if (!champion.has(p.id)) champion.set(p.id, isChampion(engagementOf(p, events, counted)))
    return champion.get(p.id)!
  }
  return { past, byId, isChamp }
}

/** What makes someone a good person to ask, whoever the target: champion, regular, already in touch. */
function standing(c: Person, ctx: ReturnType<typeof context>) {
  const reasons: string[] = []
  let score = 0
  if (ctx.isChamp(c)) {
    score += 3
    reasons.push("a champion")
  }
  const places = placesAt(c, ctx.past).size
  if (places >= 2) {
    score += 1
    reasons.push(`had a place at ${plural(places, "event")}`)
  }
  if (c.pipeline?.owner) {
    score += 2
    reasons.push(`${c.pipeline.owner} is already in touch with them`)
  }
  return { score, reasons }
}

/** Up to `limit` people who could introduce you to `target`, best first. */
export function introsTo(target: Person, people: Person[], events: LeaderEvent[], limit = 3): Connector[] {
  const ctx = context(people, events)
  const links = new Map<string, { score: number; reasons: string[] }>()
  const add = (id: string | null, score: number, reason: string) => {
    if (!id || id === target.id) return
    const l = links.get(id) ?? { score: 0, reasons: [] }
    l.score += score
    if (!l.reasons.includes(reason)) l.reasons.push(reason)
    links.set(id, l)
  }

  for (const r of target.registrations) if (r.referredById) add(r.referredById, 6, `invited them${r.eventName ? ` to ${r.eventName}` : ""}`)
  for (const r of target.referrals) add(r.personId, 4, `registered through their invite link`)

  const company = isOrganisation(target.company) ? lower(target.company) : ""
  if (company)
    for (const p of people) {
      if (lower(p.company) === company) add(p.id, 3, `works at ${target.company} too`)
      else if (lower(p.registeredCompany) === company && p.company) add(p.id, 2, `used to work at ${target.company} (now at ${p.company})`)
    }

  const targetPlaces = placesAt(target, ctx.past)
  const out: Connector[] = []
  for (const [id, l] of links) {
    const c = ctx.byId.get(id)
    if (!c || c.doNotContact) continue
    const s = standing(c, ctx)
    const shared = [...placesAt(c, ctx.past)].filter((e) => targetPlaces.has(e)).length
    const reasons = [...l.reasons, ...s.reasons]
    if (shared) reasons.push(`both had a place at ${plural(shared, "event")}`)
    out.push({ person: c, score: l.score + s.score + Math.min(shared, 3), reasons })
  }
  return out.sort((a, b) => b.score - a.score || a.person.name.localeCompare(b.person.name)).slice(0, limit)
}

/** Up to `limit` ways into a company: people there who keep coming, people who left it, and who invited its people. */
export function introsToCompany(company: string, people: Person[], events: LeaderEvent[], limit = 5): Connector[] {
  const ctx = context(people, events)
  const key = lower(company)
  const here = people.filter((p) => lower(p.company) === key)
  const hereIds = new Set(here.map((p) => p.id))
  const links = new Map<string, { score: number; reasons: string[] }>()
  const add = (id: string | null, score: number, reason: string) => {
    if (!id) return
    const l = links.get(id) ?? { score: 0, reasons: [] }
    l.score += score
    if (!l.reasons.includes(reason)) l.reasons.push(reason)
    links.set(id, l)
  }
  for (const p of here) add(p.id, 2, `works there`)
  for (const p of people)
    if (!hereIds.has(p.id) && p.company && lower(p.registeredCompany) === key) add(p.id, 3, `used to work there (now at ${p.company})`)
  // Someone outside who brought people from there knows them.
  const brought = new Map<string, Set<string>>()
  for (const p of here)
    for (const r of p.registrations)
      if (r.referredById && !hereIds.has(r.referredById)) brought.set(r.referredById, (brought.get(r.referredById) ?? new Set()).add(p.id))
  for (const [id, ids] of brought) add(id, 3 + Math.min(ids.size - 1, 3), `invited ${plural(ids.size, "person", "people")} from there`)

  const out: Connector[] = []
  for (const [id, l] of links) {
    const c = ctx.byId.get(id)
    if (!c || c.doNotContact) continue
    const s = standing(c, ctx)
    // Someone who only works there and has nothing else going for them isn't an intro, just a contact.
    if (l.reasons.length === 1 && l.reasons[0] === "works there" && !s.score) continue
    out.push({ person: c, score: l.score + s.score, reasons: [...l.reasons, ...s.reasons] })
  }
  return out.sort((a, b) => b.score - a.score || a.person.name.localeCompare(b.person.name)).slice(0, limit)
}
