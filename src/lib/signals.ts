import { countedEvents, engagementOf, isChampion, type Engagement } from "@/lib/engagement"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { isOrganisation, type Person } from "@/lib/people"
import { isOpenStage, type AccountEntry } from "@/lib/pipeline"
import { DECISION_MAKERS } from "@/lib/scoring"

/**
 * Signals: moments worth acting on now, computed in the browser.
 * Job changes come from repeat lookups (dated when Leader noticed them); account
 * heat and new decision-makers come from registrations for upcoming events.
 */

export interface JobChange {
  personId: string
  oldTitle: string
  oldCompany: string
  newTitle: string
  newCompany: string
  oldCompanyKey: string
  newCompanyKey: string
  detectedAt: string
  seniorityBefore: string | null
  seniorityAfter: string | null
  newEmployer: boolean
  promoted: boolean
}

/** A move since registration: current employer (from a lookup) differs from their last registration. Dated by the lookup. */
export interface RegistrationMove extends JobChange {
  /** Date of the last event they gave the old employer at. */
  lastSeenAt: string | null
}

export type SignalType = "championMoved" | "joinedHot" | "promoted" | "leftAccount" | "heat" | "newDecisionMaker" | "moved" | "newTitle"

export const SIGNAL_TYPES: { value: SignalType; label: string; hint: string }[] = [
  {
    value: "championMoved",
    label: "Champion moved",
    hint: "One of your champions (brought people, or keeps coming) now works somewhere else: a friend inside a new company.",
  },
  { value: "joinedHot", label: "Joined a Hot account", hint: "A past attendee now works at one of your Hot accounts: a warm way in." },
  { value: "promoted", label: "Promoted", hint: "Moved up the seniority ladder: more say over what gets bought." },
  { value: "heat", label: "Account heating up", hint: "3 or more people from one company registered for an upcoming event." },
  { value: "newDecisionMaker", label: "New decision-maker", hint: "A Manager or Executive/Founder registered for an upcoming event, and it’s their first." },
  { value: "leftAccount", label: "Left an account in your pipeline", hint: "You lose a contact there, but gain one at their new company." },
  { value: "moved", label: "New employer", hint: "Moved to a different company." },
  { value: "newTitle", label: "New job title", hint: "Same company, different title." },
]
export const signalLabel = (t: SignalType) => SIGNAL_TYPES.find((s) => s.value === t)?.label ?? t

export interface Signal {
  type: SignalType
  /** ISO date or time: when Leader noticed the change, or the upcoming event's date. */
  date: string
  person: Person | null
  company: string
  /** Everyone involved (account heat lists several). */
  people: Person[]
  text: string
  event: LeaderEvent | null
  /** Orders signals of one type: higher first. */
  weight: number
}

const lower = (s: string) => s.trim().toLowerCase()

export function buildSignals(
  people: Person[],
  events: LeaderEvent[],
  changes: JobChange[],
  hotAccounts: Set<string>,
  accountPipeline: Map<string, AccountEntry>,
  registrationMoves: RegistrationMove[] = [],
): Signal[] {
  // People who asked not to be contacted don't appear in signals, or in a company's count.
  people = people.filter((p) => !p.doNotContact)
  const byId = new Map(people.map((p) => [p.id, p]))
  const hot = new Set([...hotAccounts].map(lower))
  const out: Signal[] = []
  const counted = countedEvents(events)
  const engagement = new Map<string, Engagement>()
  const champion = (p: Person) => {
    if (!engagement.has(p.id)) engagement.set(p.id, engagementOf(p, events, counted))
    return isChampion(engagement.get(p.id)!)
  }
  const championMoved = new Set<string>()

  /** A champion now at another company: why they matter, and what the move means for your accounts. */
  function championSignal(p: Person, c: JobChange) {
    const e = engagement.get(p.id)!
    const oldKey = lower(c.oldCompanyKey || c.oldCompany)
    const newKey = lower(c.newCompanyKey || c.newCompany)
    const events_ = (n: number) => `${n} event${n === 1 ? "" : "s"}`
    const why = [
      e.attended ? `Checked in at ${events_(e.attended)}` : e.hadPlace ? `Had a place at ${events_(e.hadPlace)}` : "",
      e.referrals.length ? `brought ${e.referrals.length} ${e.referrals.length === 1 ? "person" : "people"}` : "",
    ].filter(Boolean)
    const from = [c.oldTitle, c.oldCompany].filter(Boolean).join(" at ")
    const to = [c.newTitle, c.newCompany].filter(Boolean).join(" at ")
    const left = accountPipeline.get(oldKey)
    const notes = [
      hot.has(newKey) ? `${c.newCompanyKey || c.newCompany} is a Hot account` : "",
      accountPipeline.get(newKey) ? `${c.newCompanyKey || c.newCompany} is in your pipeline` : "",
      left && isOpenStage(left.stage) ? `you lose your contact at ${c.oldCompanyKey || c.oldCompany}, which is in your pipeline` : "",
      c.promoted ? `promoted (${c.seniorityBefore} → ${c.seniorityAfter})` : "",
    ].filter(Boolean)
    championMoved.add(p.id)
    out.push({
      type: "championMoved",
      date: c.detectedAt,
      person: p,
      company: c.newCompanyKey || c.newCompany,
      people: [p],
      text: `${why.length ? `${why.join(", ")}. ` : ""}Was ${from || "?"}, now ${to}.${notes.length ? ` ${notes.map((n) => n[0].toUpperCase() + n.slice(1)).join(". ")}.` : ""}`,
      event: null,
      weight: (hot.has(newKey) ? 1000 : 0) + (left && isOpenStage(left.stage) ? 500 : 0) + e.referrals.length * 10 + e.attended * 5 + e.hadPlace,
    })
  }

  // Job changes: one signal per change, the most useful reading of it.
  for (const c of changes) {
    const p = byId.get(c.personId)
    if (!p) continue
    if (c.newEmployer && champion(p)) {
      if (!championMoved.has(p.id)) championSignal(p, c)
      continue
    }
    const oldKey = lower(c.oldCompanyKey || c.oldCompany)
    const newKey = lower(c.newCompanyKey || c.newCompany)
    const leftOpenAccount = c.newEmployer && (() => {
      const a = accountPipeline.get(oldKey)
      return !!a && isOpenStage(a.stage)
    })()
    const type: SignalType =
      c.newEmployer && hot.has(newKey)
        ? "joinedHot"
        : c.promoted
          ? "promoted"
          : leftOpenAccount
            ? "leftAccount"
            : c.newEmployer
              ? "moved"
              : "newTitle"
    const from = [c.oldTitle, c.oldCompany].filter(Boolean).join(" at ")
    const to = [c.newTitle, c.newCompany].filter(Boolean).join(" at ")
    const extra = c.promoted && type !== "promoted" ? ` · promoted (${c.seniorityBefore} → ${c.seniorityAfter})` : type === "promoted" ? ` (${c.seniorityBefore} → ${c.seniorityAfter})` : ""
    out.push({ type, date: c.detectedAt, person: p, company: c.newCompanyKey || c.newCompany, people: [p], text: `${from} → ${to}${extra}`, event: null, weight: 0 })
  }

  // Champions who moved since they last registered (no repeat lookup needed): the newest lookup dates it.
  for (const m of registrationMoves) {
    const p = byId.get(m.personId)
    if (p && !championMoved.has(p.id) && champion(p)) championSignal(p, m)
  }

  // Upcoming events: account heat and first-time decision-makers.
  const today = todayISO()
  const pastIds = new Set(events.filter((e) => e.date && e.date < today).map((e) => e.id))
  for (const e of events.filter((x) => x.date && x.date >= today)) {
    const registered = people.filter((p) => p.registrations.some((r) => r.eventId === e.id))
    const byCompany = new Map<string, Person[]>()
    for (const p of registered) if (isOrganisation(p.company)) byCompany.set(p.company, [...(byCompany.get(p.company) ?? []), p])
    for (const [company, ps] of byCompany)
      if (ps.length >= 3)
        out.push({
          type: "heat",
          date: e.date!,
          person: null,
          company,
          people: ps,
          text: `${ps.length} people from ${company} registered for ${e.name}${hot.has(lower(company)) ? " (a Hot account)" : ""}`,
          event: e,
          weight: (hot.has(lower(company)) ? 1000 : 0) + ps.length,
        })
    for (const p of registered) {
      if (!p.seniority || !DECISION_MAKERS.has(p.seniority)) continue
      const cameBefore = p.registrations.some((r) => r.eventId && pastIds.has(r.eventId) && r.status !== "waitlist")
      if (cameBefore) continue
      out.push({
        type: "newDecisionMaker",
        date: e.date!,
        person: p,
        company: p.company,
        people: [p],
        text: `${[p.role, p.organisation].filter(Boolean).join(" at ")}: first time, registered for ${e.name}`,
        event: e,
        weight: p.seniority === "Executive/Founder" ? 1 : 0,
      })
    }
  }

  const order = SIGNAL_TYPES.map((s) => s.value)
  return out.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || b.weight - a.weight || b.date.localeCompare(a.date))
}
