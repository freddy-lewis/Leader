import { todayISO, type LeaderEvent } from "@/lib/events"
import { enriched, type Person } from "@/lib/people"
import { stageLabel, type HistoryItem } from "@/lib/pipeline"
import type { JobChange } from "@/lib/signals"

/**
 * A company's timeline: everything Leader knows about how you know it, newest first.
 * Built in the browser from people (registrations, check-ins, invite links, current jobs),
 * job changes noticed on repeat lookups, and pipeline history (the account's and its people's).
 */

export type TimelineKind = "event" | "upcoming" | "joined" | "left" | "pipeline"

export interface TimelineEntry {
  kind: TimelineKind
  /** ISO date or time, for ordering. */
  date: string
  /** Who it's about (an event lists everyone from the company there). */
  people: { person: Person; detail: string }[]
  title: string
  detail: string
  event: LeaderEvent | null
  /** The company's first event: where you first met them. */
  first: boolean
}

const lower = (s: string) => s.trim().toLowerCase()
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What one registration says about the person. */
function regDetail(p: Person, eventId: string) {
  const regs = p.registrations.filter((r) => r.eventId === eventId)
  const r = regs.find((x) => x.status === "checked in") ?? regs.find((x) => x.status !== "waitlist") ?? regs[0]
  if (!r) return ""
  return [
    r.status === "checked in" ? "checked in" : r.status === "waitlist" ? "waitlisted" : "",
    r.referredByName ? `invited by ${r.referredByName}` : "",
  ]
    .filter(Boolean)
    .join(", ")
}

/** Pipeline steps worth showing: stage changes, owners and notes (oldest first in, entries out). */
function pipelineSteps(history: HistoryItem[], who: string, person: Person | null): TimelineEntry[] {
  const out: TimelineEntry[] = []
  let prev: HistoryItem | null = null
  for (const h of [...history].sort((a, b) => a.at.localeCompare(b.at))) {
    const parts: string[] = []
    if (h.stage !== (prev?.stage ?? null)) parts.push(h.stage ? `${prev?.stage ? "Moved" : "Added"} to ${stageLabel(h.stage)}` : "Taken out of the pipeline")
    if (h.owner && h.owner !== prev?.owner) parts.push(`owner ${h.owner}`)
    if (h.value !== null && h.value !== prev?.value) parts.push(`value ${h.value.toLocaleString("en-GB")}`)
    prev = h
    if (!parts.length && !h.note) continue
    out.push({
      kind: "pipeline",
      date: h.at,
      people: person ? [{ person, detail: "" }] : [],
      title: `${who}: ${parts.join(", ") || "Note"}`,
      detail: h.note,
      event: null,
      first: false,
    })
  }
  return out
}

export function accountTimeline(opts: {
  company: string
  people: Person[]
  events: LeaderEvent[]
  changes: JobChange[]
  accountHistory: HistoryItem[]
  personHistory: Map<string, HistoryItem[]>
}): TimelineEntry[] {
  const { company, events, changes, accountHistory, personHistory } = opts
  const key = lower(company)
  const today = todayISO()
  const byId = new Map(opts.people.map((p) => [p.id, p]))

  // Who is or was here: works here now, or gave this company at their last registration, or a lookup saw them here.
  const changed = changes.filter((c) => lower(c.oldCompanyKey || c.oldCompany) === key || lower(c.newCompanyKey || c.newCompany) === key)
  const members = new Map<string, Person>()
  for (const p of opts.people) if (lower(p.company) === key || lower(p.registeredCompany) === key) members.set(p.id, p)
  for (const c of changed) {
    const p = byId.get(c.personId)
    if (p) members.set(p.id, p)
  }

  const out: TimelineEntry[] = []

  // Events: one entry per event, with everyone from the company who registered.
  const dated = events.filter((e) => e.date).sort((a, b) => a.date!.localeCompare(b.date!))
  let firstDone = false
  for (const e of dated) {
    const here = [...members.values()].filter((p) => p.registrations.some((r) => r.eventId === e.id))
    if (!here.length) continue
    const upcoming = e.date! >= today
    const list = here.map((person) => ({ person, detail: regDetail(person, e.id) }))
    const withPlace = list.filter((x) => x.detail !== "waitlisted").length
    const checkedIn = list.filter((x) => x.detail.startsWith("checked in")).length
    const first = !firstDone && !upcoming
    if (first) firstDone = true
    out.push({
      kind: upcoming ? "upcoming" : "event",
      date: e.date!,
      people: list,
      title: upcoming ? `${plural(here.length, "person", "people")} registered for ${e.name}` : `${e.name}: ${plural(here.length, "person", "people")}`,
      detail: upcoming
        ? ""
        : [withPlace < here.length ? `${withPlace} with a place` : "", checkedIn ? `${checkedIn} checked in` : ""].filter(Boolean).join(" · "),
      event: e,
      first,
    })
  }

  // Job moves. Repeat lookups are dated; otherwise compare the current job with the last registration.
  const moved = new Set<string>()
  for (const c of changed) {
    const p = byId.get(c.personId)
    if (!p || !c.newEmployer) continue
    const joined = lower(c.newCompanyKey || c.newCompany) === key
    moved.add(p.id)
    out.push({
      kind: joined ? "joined" : "left",
      date: c.detectedAt,
      people: [{ person: p, detail: "" }],
      title: joined ? `${p.name} joined${c.newTitle ? ` as ${c.newTitle}` : ""}` : `${p.name} left for ${c.newCompanyKey || c.newCompany}`,
      detail: joined ? `From ${[c.oldTitle, c.oldCompany].filter(Boolean).join(" at ")}` : [c.newTitle, c.newCompany].filter(Boolean).join(" at "),
      event: null,
      first: false,
    })
  }
  // Moves found by comparing the current job with the last registration aren't dated: one entry, at the latest lookup.
  const joined: { person: Person; detail: string }[] = []
  const left: { person: Person; detail: string }[] = []
  let lookedUp = ""
  for (const p of members.values()) {
    const now = enriched(p)
    if (moved.has(p.id) || !now || !p.registeredCompany || !p.company || lower(p.registeredCompany) === lower(p.company)) continue
    if (lower(p.company) === key) joined.push({ person: p, detail: `from ${p.registeredOrganisation}${now.title ? `, now ${now.title}` : ""}` })
    else left.push({ person: p, detail: `now ${[now.title, p.company].filter(Boolean).join(" at ")}` })
    if (now.enrichedAt > lookedUp) lookedUp = now.enrichedAt
  }
  if (joined.length || left.length)
    out.push({
      kind: joined.length >= left.length ? "joined" : "left",
      date: lookedUp,
      people: [...joined, ...left],
      title: [joined.length ? `${plural(joined.length, "person", "people")} joined` : "", left.length ? `${plural(left.length, "person", "people")} left` : ""]
        .filter(Boolean)
        .join(", "),
      detail: "Since they last registered, found on a lookup, so the moves may be older.",
      event: null,
      first: false,
    })

  // Pipeline: the account's own steps, then its people's.
  out.push(...pipelineSteps(accountHistory, company, null))
  for (const p of members.values()) out.push(...pipelineSteps(personHistory.get(p.id) ?? [], p.name, p))

  return out.sort((a, b) => b.date.localeCompare(a.date))
}
