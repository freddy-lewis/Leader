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

export type SignalType = "joinedHot" | "promoted" | "leftAccount" | "heat" | "newDecisionMaker" | "moved" | "newTitle"

export const SIGNAL_TYPES: { value: SignalType; label: string; hint: string }[] = [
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
): Signal[] {
  // People who asked not to be contacted don't appear in signals, or in a company's count.
  people = people.filter((p) => !p.doNotContact)
  const byId = new Map(people.map((p) => [p.id, p]))
  const hot = new Set([...hotAccounts].map(lower))
  const out: Signal[] = []

  // Job changes: one signal per change, the most useful reading of it.
  for (const c of changes) {
    const p = byId.get(c.personId)
    if (!p) continue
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
