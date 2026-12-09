import { todayISO, type LeaderEvent } from "@/lib/events"
import type { Person } from "@/lib/people"
import { SUGGESTED_TOPICS } from "@/lib/topics"

/**
 * What to run next: how well each topic you've run drew people, and which
 * tools your people say they use that no talk has covered. Computed in the
 * browser from people and events. Registrations include the waitlist: a
 * waitlisted person still wanted to come.
 */

/** How many neighbouring events (by date) an event is compared with. */
const NEARBY = 4
const MAX_TOOL_IDEAS = 3

const MONTH = 30.44 * 24 * 60 * 60 * 1000
export const monthsSince = (date: string) => Math.max(0, Math.floor((Date.parse(todayISO()) - Date.parse(date)) / MONTH))

/** "Apache Iceberg" also matches "Iceberg". */
const topicNames = (topic: string) => {
  const t = topic.toLowerCase()
  return t.startsWith("apache ") ? [t, t.slice(7)] : [t]
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const mentions = (text: string, names: string[]) => names.some((n) => new RegExp(`\\b${escape(n)}\\b`, "i").test(text))

export interface TopicDemand {
  topic: string
  /** Past dated events tagged with it, newest first. */
  events: LeaderEvent[]
  lastRun: string | null
  /** Average registrations at those events. */
  avgRegistered: number
  /** Average registrations against nearby events (the 4 closest in date): 1.2 = 20% more. Null if never run. */
  draw: number | null
  /** Average people per event for whom it was their first event with you. */
  avgFirstTime: number
  /** Different people who registered for any event on it. */
  reach: number
  /** Talks whose title mentions it. */
  talks: number
  /** The next upcoming event tagged with it. */
  next: LeaderEvent | null
}

export interface ToolDemand {
  tool: string
  /** People who said they use it. */
  people: number
  /** Share of the people who answered the question. */
  share: number
  /** Of them, registered for one of the last 3 past events. */
  recent: number
  /** Talks that mention it (title, or the speaker works there) or events tagged with it. */
  covered: { event: LeaderEvent; talk: string | null }[]
  lastCovered: string | null
}

export interface Idea {
  kind: "tool" | "topic"
  name: string
  reason: string
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0
}

export function buildDemand(people: Person[], events: LeaderEvent[]) {
  const today = todayISO()
  const past = events.filter((e) => e.date && e.date < today && e.registrantCount > 0).sort((a, b) => b.date!.localeCompare(a.date!))
  const upcoming = events.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))
  const typical = median(past.map((e) => e.registrantCount))
  // Events have grown a lot, so judge each against the events nearest to it in time, not against all of them.
  const nearby = new Map(
    past.map((e) => {
      const t = Date.parse(e.date!)
      const near = past.filter((o) => o.id !== e.id).sort((a, b) => Math.abs(Date.parse(a.date!) - t) - Math.abs(Date.parse(b.date!) - t)).slice(0, NEARBY)
      return [e.id, median(near.map((o) => o.registrantCount))]
    }),
  )
  const relative = (e: LeaderEvent) => e.registrantCount / (nearby.get(e.id) || typical || 1)
  const recentIds = new Set(past.slice(0, 3).map((e) => e.id))

  // Who registered for each event, and whose first dated event it was.
  const attendees = new Map<string, Set<string>>()
  const firstTime = new Map<string, number>()
  let answered = 0
  const tools = new Map<string, { name: string; people: number; recent: number }>()
  for (const p of people) {
    const dated = p.registrations.filter((r) => r.eventId && r.eventDate && r.eventDate < today)
    for (const r of dated) {
      if (!attendees.has(r.eventId!)) attendees.set(r.eventId!, new Set())
      attendees.get(r.eventId!)!.add(p.id)
    }
    const first = dated.reduce<(typeof dated)[number] | null>((a, r) => (!a || r.eventDate! < a.eventDate! ? r : a), null)
    if (first) firstTime.set(first.eventId!, (firstTime.get(first.eventId!) ?? 0) + 1)

    if (p.engines.length) answered++
    const isRecent = dated.some((r) => recentIds.has(r.eventId!))
    for (const e of p.engines) {
      const t = tools.get(e.toLowerCase()) ?? { name: e, people: 0, recent: 0 }
      t.people++
      if (isRecent) t.recent++
      tools.set(e.toLowerCase(), t)
    }
  }

  // Topics: every tag on a dated event, plus the suggestions.
  const names = new Map<string, string>()
  for (const t of [...events.filter((e) => e.date).flatMap((e) => e.topics), ...SUGGESTED_TOPICS]) {
    if (!names.has(t.toLowerCase())) names.set(t.toLowerCase(), t)
  }
  const topics: TopicDemand[] = [...names.values()].map((topic) => {
    const has = (e: LeaderEvent) => e.topics.some((t) => t.toLowerCase() === topic.toLowerCase())
    const ran = past.filter(has)
    const reach = new Set(ran.flatMap((e) => [...(attendees.get(e.id) ?? [])]))
    const n = ran.length
    return {
      topic,
      events: ran,
      lastRun: ran[0]?.date ?? null,
      avgRegistered: n ? ran.reduce((s, e) => s + e.registrantCount, 0) / n : 0,
      draw: n ? ran.reduce((s, e) => s + relative(e), 0) / n : null,
      avgFirstTime: n ? ran.reduce((s, e) => s + (firstTime.get(e.id) ?? 0), 0) / n : 0,
      reach: reach.size,
      talks: past.flatMap((e) => e.speakers).filter((s) => s.talk && mentions(s.talk, topicNames(topic))).length,
      next: upcoming.find(has) ?? null,
    }
  })

  const toolList: ToolDemand[] = [...tools.values()]
    .map((t) => {
      // "Presto / Trino" is covered by either name.
      const aliases = t.name.split("/").map((x) => x.trim().toLowerCase()).filter(Boolean)
      const covered = past.flatMap((e): ToolDemand["covered"] => {
        const talks = e.speakers.filter((s) => mentions(`${s.talk} ${s.organisation}`, aliases)).map((s) => ({ event: e, talk: s.talk || `Talk by ${s.organisation}` }))
        return talks.length ? talks : e.topics.some((x) => mentions(x, aliases)) ? [{ event: e, talk: null }] : []
      })
      return { tool: t.name, people: t.people, share: answered ? t.people / answered : 0, recent: t.recent, covered, lastCovered: covered[0]?.event.date ?? null }
    })
    .sort((a, b) => b.people - a.people)

  // Ideas: tools many people use that nothing has covered, then topics that drew well but haven't run for a while.
  const ideas: Idea[] = []
  for (const t of toolList) {
    if (t.covered.length || t.share < 0.1 || ideas.length >= MAX_TOOL_IDEAS) continue
    ideas.push({
      kind: "tool",
      name: t.tool,
      reason: `${t.people.toLocaleString()} people use it (${Math.round(t.share * 100)}% of those asked), ${t.recent.toLocaleString()} of them at your last 3 events. No talk has covered it.`,
    })
  }
  for (const t of [...topics].filter((t) => t.draw !== null && t.draw >= 1 && !t.next && monthsSince(t.lastRun!) >= 6).sort((a, b) => b.draw! - a.draw!)) {
    ideas.push({
      kind: "topic",
      name: t.topic,
      reason: `Its events drew ${drawLabel(t.draw!)} the events around them, and ${t.reach.toLocaleString()} people came to one. Last run ${monthsLabel(monthsSince(t.lastRun!))} ago.`,
    })
  }

  return { topics, tools: toolList, ideas: ideas.slice(0, 6), answered, typical, pastCount: past.length }
}

export const drawLabel = (draw: number) => {
  const pct = Math.round((draw - 1) * 100)
  return pct === 0 ? "about the same as" : pct > 0 ? `${pct}% more than` : `${-pct}% fewer than`
}

export const monthsLabel = (m: number) => (m < 1 ? "under a month" : m === 1 ? "1 month" : `${m} months`)
