import { todayISO, type LeaderEvent } from "@/lib/events"
import { ORG_TYPE_ORDER, ROLE_GROUP_ORDER, SENIORITY_ORDER, facetKey, isOrganisation, type Person } from "@/lib/people"

/**
 * Audience mix: who registered for one event, against who usually comes.
 * "Usually" pools everyone registered for the last few past events before it.
 * Shares count only people with a known value (no job title or "Unclear" is left out).
 */

/** How many past events "usually" covers. */
export const BASELINE = 6
/** Smallest group on either side for a difference to be called out. */
const MIN_BASE = 30
/** Difference in percentage points worth calling out. */
const NOTABLE = 5

export type Who = "all" | "place" | "waitlist"

const isWaitlist = (status: string) => status.startsWith("waitlist")

export interface MixRow {
  label: string
  here: number
  usual: number
  /** Shares in whole-number percent. */
  herePct: number
  usualPct: number
  /** herePct − usualPct, in points. */
  diff: number
}

export interface MixDimension {
  key: "returning" | "seniority" | "role" | "orgType" | "tools"
  title: string
  rows: MixRow[]
  /** People with a known value, here and in the baseline (person-event pairs). */
  hereKnown: number
  usualKnown: number
}

export interface OrgRow {
  company: string
  here: number
  herePct: number
  usualPct: number
}

export interface Highlight {
  dimension: string
  label: string
  herePct: number
  usualPct: number
  diff: number
}

/** One person's registration for an event, for counting. */
interface Entry {
  person: Person
  firstTime: boolean
}

function entriesFor(people: Person[], event: LeaderEvent, who: Who): Entry[] {
  const out: Entry[] = []
  for (const p of people) {
    const here = p.registrations.filter((r) => r.eventId === event.id)
    if (!here.length) continue
    const waitlisted = here.every((r) => isWaitlist(r.status))
    if (who === "place" && waitlisted) continue
    if (who === "waitlist" && !waitlisted) continue
    const firstTime = !p.registrations.some((r) => r.eventDate && r.eventDate < event.date!)
    out.push({ person: p, firstTime })
  }
  return out
}

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0)

/** Count a categorical value on both sides and turn the counts into rows, in the given order. */
function compare(
  title: string,
  key: MixDimension["key"],
  here: Entry[],
  usual: Entry[],
  valueOf: (e: Entry) => string | string[] | null,
  order?: string[],
): MixDimension {
  const count = (list: Entry[]) => {
    const counts = new Map<string, number>()
    let known = 0
    for (const e of list) {
      const v = valueOf(e)
      const values = (Array.isArray(v) ? v : v ? [v] : []).filter((x) => x && x !== "Unclear")
      if (!values.length) continue
      known++
      for (const x of values) counts.set(x, (counts.get(x) ?? 0) + 1)
    }
    return { counts, known }
  }
  const h = count(here)
  const u = count(usual)
  const labels = [...new Set([...h.counts.keys(), ...u.counts.keys()])]
  const rank = (l: string) => (order?.includes(l) ? order.indexOf(l) : Infinity)
  labels.sort((a, b) => rank(a) - rank(b) || (u.counts.get(b) ?? 0) + (h.counts.get(b) ?? 0) - (u.counts.get(a) ?? 0) - (h.counts.get(a) ?? 0))
  const rows = labels.map((label) => {
    const hereN = h.counts.get(label) ?? 0
    const usualN = u.counts.get(label) ?? 0
    const herePct = pct(hereN, h.known)
    const usualPct = pct(usualN, u.known)
    return { label, here: hereN, usual: usualN, herePct, usualPct, diff: herePct - usualPct }
  })
  return { key, title, rows, hereKnown: h.known, usualKnown: u.known }
}

export function buildMix(people: Person[], events: LeaderEvent[], event: LeaderEvent, who: Who) {
  const today = todayISO()
  const before = event.date! < today ? event.date! : today
  const baselineEvents = events
    .filter((e) => e.id !== event.id && e.date && e.date < before && e.registrantCount > 0)
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, BASELINE)

  const here = entriesFor(people, event, who)
  const usual = baselineEvents.flatMap((e) => entriesFor(people, e, "all"))

  const dims: MixDimension[] = [
    compare("New or returning", "returning", here, usual, (e) => (e.firstTime ? "First event with you" : "Returning"), ["First event with you", "Returning"]),
    compare("Seniority", "seniority", here, usual, (e) => e.person.seniority, SENIORITY_ORDER),
    compare("Role", "role", here, usual, (e) => e.person.roleGroup, ROLE_GROUP_ORDER),
    compare("Organisation type", "orgType", here, usual, (e) => e.person.orgType, ORG_TYPE_ORDER),
    compare("Tools they use", "tools", here, usual, (e) => e.person.engines),
  ].filter((d) => d.hereKnown > 0 && d.usualKnown > 0)

  // Organisations: the biggest here, and how much of the room the top 5 take.
  const orgCounts = (list: Entry[]) => {
    const counts = new Map<string, { name: string; n: number }>()
    let known = 0
    for (const e of list) {
      const c = e.person.company
      if (!c || !isOrganisation(c)) continue
      known++
      const k = facetKey(c)
      const o = counts.get(k) ?? { name: c, n: 0 }
      o.n++
      counts.set(k, o)
    }
    return { counts, known }
  }
  const ho = orgCounts(here)
  const uo = orgCounts(usual)
  const orgs: OrgRow[] = [...ho.counts.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 8)
    .map(([k, o]) => ({ company: o.name, here: o.n, herePct: pct(o.n, ho.known), usualPct: pct(uo.counts.get(k)?.n ?? 0, uo.known) }))
  const top5 = (c: Map<string, { n: number }>, known: number) =>
    pct([...c.values()].map((o) => o.n).sort((a, b) => b - a).slice(0, 5).reduce((s, n) => s + n, 0), known)
  // Per-event average for the baseline, so pooling several events doesn't dilute it.
  const usualTop5 = baselineEvents.length
    ? Math.round(baselineEvents.reduce((s, e) => { const o = orgCounts(entriesFor(people, e, "all")); return s + top5(o.counts, o.known) }, 0) / baselineEvents.length)
    : 0

  const highlights: Highlight[] = dims
    .filter((d) => d.key !== "tools" && d.hereKnown >= MIN_BASE && d.usualKnown >= MIN_BASE)
    .flatMap((d) => d.rows.filter((r) => Math.abs(r.diff) >= NOTABLE && (d.key !== "returning" || r.label === "First event with you")).map((r) => ({ dimension: d.title, label: r.label, herePct: r.herePct, usualPct: r.usualPct, diff: r.diff })))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    // "Student" is both a seniority and a role: say it once.
    .filter((h, i, all) => all.findIndex((o) => o.label === h.label) === i)
    .slice(0, 5)

  return {
    count: here.length,
    baselineEvents,
    usualCount: usual.length,
    dims,
    orgs,
    orgsKnown: ho.known,
    top5: top5(ho.counts, ho.known),
    usualTop5,
    highlights,
  }
}
