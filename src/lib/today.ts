import { todayISO, type LeaderEvent } from "@/lib/events"
import type { Person } from "@/lib/people"
import { daysSince, dueOf, isOpenStage, stageLabel, type AccountEntry } from "@/lib/pipeline"
import type { Lead } from "@/lib/scoring"
import { signalLabel, type Signal } from "@/lib/signals"

/**
 * Today: one ranked list of what to do now, pulled from Follow-ups, Signals, Leads and the
 * events calendar. Computed in the browser; nothing new is stored.
 */

export type TodayKind = "due" | "eventSoon" | "eventToday" | "followUpsToSend" | "signal" | "hotLead" | "quiet"

export const TODAY_KINDS: { value: TodayKind; label: string; many: string }[] = [
  { value: "due", label: "Follow-up due", many: "follow-ups due" },
  { value: "eventToday", label: "Event today", many: "events today" },
  { value: "eventSoon", label: "Event this week", many: "events this week" },
  { value: "followUpsToSend", label: "Send follow-ups", many: "events to follow up" },
  { value: "signal", label: "Signal", many: "signals" },
  { value: "hotLead", label: "Hot lead", many: "Hot leads" },
  { value: "quiet", label: "Gone quiet", many: "gone quiet" },
]

export interface TodayItem {
  key: string
  kind: TodayKind
  /** Higher first. */
  priority: number
  title: string
  detail: string
  owner: string
  person: Person | null
  /** An account's pipeline entry, or a company to add. */
  account: AccountEntry | null
  company: string
  event: LeaderEvent | null
  signal: Signal | null
}

/** Signals worth a look today: fresh, and nobody has picked the person or company up yet. */
export const SIGNAL_DAYS = 14
/** Open pipeline entries untouched this long, with nothing booked this week. */
export const QUIET_DAYS = 21
/** Days after an event to send follow-ups. */
export const FOLLOW_UP_DAYS = 7
const HOT_LEADS = 5
/** Signals shown here; the rest are on the Signals page. */
export const SIGNAL_LIMIT = 8

const day = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export function buildToday(opts: {
  people: Person[]
  events: LeaderEvent[]
  leads: Lead[]
  accounts: Map<string, AccountEntry>
  signals: Signal[]
  /** People already sent a follow-up, by event id (only events just past are asked). */
  followUpsSent: Map<string, Set<string>>
}): { items: TodayItem[]; moreSignals: number } {
  const { people, events, leads, accounts, signals, followUpsSent } = opts
  const today = todayISO()
  const out: TodayItem[] = []
  const base = { owner: "", person: null, account: null, company: "", event: null, signal: null }

  // 1. Follow-ups due today or overdue, oldest first.
  const open = [
    ...people
      .filter((p) => p.pipeline && !p.doNotContact && isOpenStage(p.pipeline.stage))
      .map((p) => ({ person: p, account: null, name: p.name, entry: p.pipeline! })),
    ...[...accounts.values()].filter((a) => isOpenStage(a.stage)).map((a) => ({ person: null, account: a, name: a.company, entry: a })),
  ]
  for (const o of open) {
    const due = dueOf(o.entry.followUp)
    const key = o.person ? `p:${o.person.id}` : `a:${o.account!.company}`
    if (due === "overdue" || due === "today") {
      const late = due === "overdue" ? daysBetween(o.entry.followUp!, today) : 0
      out.push({
        ...base,
        key: `due|${key}`,
        kind: "due",
        priority: 1000 + Math.min(late, 60),
        title: `Follow up with ${o.name}`,
        detail: `${stageLabel(o.entry.stage)} · ${late ? `${plural(late, "day")} overdue (was due ${day(o.entry.followUp!)})` : "due today"}`,
        owner: o.entry.owner,
        person: o.person,
        account: o.account,
        company: o.account?.company ?? "",
      })
    } else if (daysSince(o.entry.updatedAt) >= QUIET_DAYS && due !== "week") {
      out.push({
        ...base,
        key: `quiet|${key}`,
        kind: "quiet",
        priority: 100 + Math.min(daysSince(o.entry.updatedAt), 90),
        title: `${o.name} has gone quiet`,
        detail: `${stageLabel(o.entry.stage)} · no change for ${plural(daysSince(o.entry.updatedAt), "day")}${o.entry.followUp ? ` · next follow-up ${day(o.entry.followUp)}` : ""}`,
        owner: o.entry.owner,
        person: o.person,
        account: o.account,
        company: o.account?.company ?? "",
      })
    }
  }

  // 2. Events: today's (check-in), this week's (brief sales), just past (send follow-ups).
  const tier = new Map(leads.map((l) => [l.person.id, l.tier]))
  for (const e of events) {
    if (!e.date) continue
    const regs = people.filter((p) => p.registrations.some((r) => r.eventId === e.id))
    const hot = regs.filter((p) => tier.get(p.id) === "Hot").length
    const inDays = daysBetween(today, e.date)
    if (inDays === 0)
      out.push({
        ...base,
        key: `event|${e.id}`,
        kind: "eventToday",
        priority: 950,
        title: `${e.name} is today`,
        detail: `${plural(regs.length, "person", "people")} registered${hot ? `, ${hot} Hot` : ""}: check people in and see who to meet`,
        event: e,
      })
    else if (inDays > 0 && inDays <= 7)
      out.push({
        ...base,
        key: `event|${e.id}`,
        kind: "eventSoon",
        priority: 900 - inDays,
        title: `Brief sales for ${e.name}`,
        detail: `${inDays === 1 ? "Tomorrow" : `In ${inDays} days`} · ${plural(regs.length, "person", "people")} registered${hot ? `, ${hot} Hot` : ""}`,
        event: e,
      })
    else if (inDays < 0 && -inDays <= FOLLOW_UP_DAYS) {
      const sent = followUpsSent.get(e.id) ?? new Set()
      const withPlace = regs.filter((p) => !p.doNotContact && p.email && p.registrations.some((r) => r.eventId === e.id && r.status !== "waitlist"))
      const left = withPlace.filter((p) => !sent.has(p.id)).length
      if (left)
        out.push({
          ...base,
          key: `followups|${e.id}`,
          kind: "followUpsToSend",
          priority: 850 + inDays,
          title: `Send follow-ups for ${e.name}`,
          detail: `${day(e.date)} · ${plural(left, "person", "people")} with a place haven’t had one${sent.size ? ` (${sent.size} sent)` : ""}`,
          event: e,
        })
    }
  }

  // 3. Fresh signals nobody has picked up, the most useful few (signals come most useful first).
  let signalCount = 0
  let moreSignals = 0
  const cutoff = new Date(Date.now() - SIGNAL_DAYS * 86_400_000).toISOString()
  const SIGNAL_PRIORITY: Partial<Record<Signal["type"], number>> = { championMoved: 700, joinedHot: 690, heat: 680, newDecisionMaker: 660, promoted: 650, leftAccount: 640 }
  for (const s of signals) {
    const pr = SIGNAL_PRIORITY[s.type]
    if (!pr || (!s.event && s.date < cutoff)) continue
    const picked = s.person ? !!s.person.pipeline : !!accounts.get(s.company.toLowerCase())
    if (picked) continue
    if (++signalCount > SIGNAL_LIMIT) {
      moreSignals++
      continue
    }
    out.push({
      ...base,
      key: `signal|${s.type}|${s.person?.id ?? s.company}|${s.event?.id ?? ""}`,
      kind: "signal",
      priority: pr + Math.min(s.weight, 1000) / 100,
      title: `${signalLabel(s.type)}: ${s.person?.name ?? s.company}`,
      detail: s.text,
      person: s.person,
      company: s.company,
      event: s.event,
      signal: s,
    })
  }

  // 4. The best Hot leads not in the pipeline.
  for (const l of leads
    .filter((l) => l.tier === "Hot" && !l.person.pipeline && !l.person.doNotContact)
    .sort((a, b) => b.score - a.score)
    .slice(0, HOT_LEADS))
    out.push({
      ...base,
      key: `hot|${l.person.id}`,
      kind: "hotLead",
      priority: 500 + l.score / 10,
      title: `Pick up ${l.person.name}`,
      detail: `Hot lead, ${l.score} · ${[l.person.role, l.person.organisation].filter(Boolean).join(" at ")} · not in the pipeline`,
      person: l.person,
    })

  // One item per person or company: the most urgent wins.
  const seen = new Set<string>()
  const items = out
    .sort((a, b) => b.priority - a.priority)
    .filter((i) => {
      const who = i.person ? `p:${i.person.id}` : i.account ? `a:${i.account.company.toLowerCase()}` : i.key
      if (i.kind !== "eventSoon" && i.kind !== "eventToday" && i.kind !== "followUpsToSend") {
        if (seen.has(who)) return false
        seen.add(who)
      }
      return true
    })
  return { items, moreSignals }
}
