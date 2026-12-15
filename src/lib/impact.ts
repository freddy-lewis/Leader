import { todayISO, type LeaderEvent } from "@/lib/events"
import { isOrganisation, type Person } from "@/lib/people"
import type { HistoryItem, Stage } from "@/lib/pipeline"
import { DECISION_MAKERS, type Lead } from "@/lib/scoring"

/**
 * Event impact: what each past event did for go-to-market, computed in the browser.
 *
 * Reach: who came (a place, not waitlisted), how many were new, Hot leads,
 * decision-makers, companies and companies seen for the first time.
 *
 * Pipeline credit: when a person or account first reaches Meeting, Opportunity or Won
 * (from the pipeline history), that step is credited to
 * - the event that **sourced** it: the first event the person (or anyone from the
 *   account) came to, if it was before the step, and
 * - every event that **influenced** it: events they came to in the window before it.
 * A person's step is folded into their company's when the company's account reached the
 * same step, so one deal isn't counted twice.
 */

export const MILESTONES = ["meeting", "opportunity", "won"] as const
export type Milestone = (typeof MILESTONES)[number]
const REACHES: Record<Milestone, Stage[]> = {
  meeting: ["meeting", "opportunity", "won"],
  opportunity: ["opportunity", "won"],
  won: ["won"],
}

export interface Step {
  kind: "person" | "account"
  /** Person id, or company name. */
  key: string
  name: string
  company: string
  milestone: Milestone
  at: string // ISO
  value: number | null // for opportunity / won
}

export interface Credit extends Step {
  sourced: boolean
}

export interface Tally {
  meeting: number
  opportunity: number
  won: number
  opportunityValue: number
  wonValue: number
}
const emptyTally = (): Tally => ({ meeting: 0, opportunity: 0, won: 0, opportunityValue: 0, wonValue: 0 })

export interface EventImpact {
  event: LeaderEvent
  came: number
  newPeople: number
  hotLeads: number
  decisionMakers: number
  companies: number
  newCompanies: number
  hotCompanies: string[]
  /** How the people who came found the event, biggest first (only lists that say). */
  channels: { source: string; people: number }[]
  /** Came through another guest's invite link. */
  viaInvite: number
  sourced: Tally
  influenced: Tally
  credits: Credit[]
}

export interface PipelineHistory {
  people: { personId: string; history: HistoryItem[] }[]
  accounts: { company: string; history: HistoryItem[] }[]
}

/** When each milestone was first reached, and the deal's latest value. History is oldest first. */
function milestones(history: HistoryItem[]) {
  const latestValue = [...history].reverse().find((h) => h.value !== null && h.value !== undefined)?.value ?? null
  const out: { milestone: Milestone; at: string; value: number | null }[] = []
  for (const m of MILESTONES) {
    const first = history.find((h) => h.stage && REACHES[m].includes(h.stage))
    if (first) out.push({ milestone: m, at: first.at, value: m === "meeting" ? null : latestValue })
  }
  return out
}

const company = (p: Person) => (isOrganisation(p.company) ? p.company : "")

export function eventImpact(
  people: Person[],
  events: LeaderEvent[],
  leads: Lead[],
  history: PipelineHistory,
  /** Hot accounts, by company name. */
  hotAccounts: Set<string>,
  windowDays: number,
): EventImpact[] {
  const today = todayISO()
  const past = events.filter((e) => e.date && e.date < today).sort((a, b) => a.date!.localeCompare(b.date!))
  const dateOf = new Map(past.map((e) => [e.id, e.date!]))
  const tier = new Map(leads.map((l) => [l.person.id, l.tier]))
  const byId = new Map(people.map((p) => [p.id, p]))

  // Past events each person came to (a place, not waitlisted), oldest first.
  const attended = new Map<string, string[]>()
  for (const p of people) {
    const ids = [...new Set(p.registrations.filter((r) => r.eventId && dateOf.has(r.eventId) && r.status !== "waitlist").map((r) => r.eventId!))]
    ids.sort((a, b) => dateOf.get(a)!.localeCompare(dateOf.get(b)!))
    if (ids.length) attended.set(p.id, ids)
  }
  // People per company (lower case), for account credit and first-seen.
  const atCompany = new Map<string, string[]>()
  for (const p of people) {
    const c = company(p).toLowerCase()
    if (c) atCompany.set(c, [...(atCompany.get(c) ?? []), p.id])
  }
  const companyEvents = (c: string) =>
    [...new Set((atCompany.get(c.toLowerCase()) ?? []).flatMap((id) => attended.get(id) ?? []))].sort((a, b) => dateOf.get(a)!.localeCompare(dateOf.get(b)!))

  // Steps reached, accounts first so people's matching steps fold into them.
  const steps: Step[] = []
  const accountSteps = new Set<string>()
  for (const a of history.accounts)
    for (const m of milestones(a.history)) {
      steps.push({ kind: "account", key: a.company, name: a.company, company: a.company, ...m })
      accountSteps.add(`${a.company.toLowerCase()}|${m.milestone}`)
    }
  for (const h of history.people) {
    const p = byId.get(h.personId)
    if (!p) continue
    for (const m of milestones(h.history)) {
      if (company(p) && accountSteps.has(`${company(p).toLowerCase()}|${m.milestone}`)) continue
      steps.push({ kind: "person", key: p.id, name: p.name, company: company(p), ...m })
    }
  }

  // Credit each step to the events that sourced and influenced it.
  const credits = new Map<string, Credit[]>()
  for (const s of steps) {
    const day = s.at.slice(0, 10)
    const from = new Date(Date.parse(day) - windowDays * 86_400_000).toISOString().slice(0, 10)
    const evs = s.kind === "person" ? (attended.get(s.key) ?? []) : companyEvents(s.company)
    const before = evs.filter((id) => dateOf.get(id)! <= day)
    const sourcedBy = before[0]
    for (const id of new Set([...before.filter((id) => dateOf.get(id)! >= from), ...(sourcedBy ? [sourcedBy] : [])]))
      credits.set(id, [...(credits.get(id) ?? []), { ...s, sourced: id === sourcedBy }])
  }

  // First event each person and company came to.
  const firstEventOf = new Map<string, string>()
  for (const [id, evs] of attended) firstEventOf.set(id, evs[0])
  const firstCompanyEvent = new Map<string, string>()
  for (const c of atCompany.keys()) {
    const first = companyEvents(c)[0]
    if (first) firstCompanyEvent.set(c, first)
  }

  return past
    .map((event) => {
      const here = people.filter((p) => attended.get(p.id)?.includes(event.id))
      const companies = new Set(here.map(company).filter(Boolean))
      const list = credits.get(event.id) ?? []
      const tally = (only: boolean) => {
        const t = emptyTally()
        for (const c of list) {
          if (only && !c.sourced) continue
          t[c.milestone]++
          if (c.milestone === "opportunity") t.opportunityValue += c.value ?? 0
          if (c.milestone === "won") t.wonValue += c.value ?? 0
        }
        return t
      }
      return {
        event,
        came: here.length,
        newPeople: here.filter((p) => firstEventOf.get(p.id) === event.id).length,
        hotLeads: here.filter((p) => tier.get(p.id) === "Hot").length,
        decisionMakers: here.filter((p) => p.seniority && DECISION_MAKERS.has(p.seniority)).length,
        companies: companies.size,
        newCompanies: [...companies].filter((c) => firstCompanyEvent.get(c.toLowerCase()) === event.id).length,
        hotCompanies: [...companies].filter((c) => hotAccounts.has(c)).sort(),
        ...(() => {
          const regs = here.map((p) => p.registrations.find((r) => r.eventId === event.id)).filter((r) => !!r)
          const bySource = new Map<string, number>()
          for (const r of regs) if (r.source) bySource.set(r.source, (bySource.get(r.source) ?? 0) + 1)
          return {
            channels: [...bySource].map(([source, people]) => ({ source, people })).sort((a, b) => b.people - a.people || a.source.localeCompare(b.source)),
            viaInvite: regs.filter((r) => r.referredById).length,
          }
        })(),
        sourced: tally(true),
        influenced: tally(false),
        credits: list.sort((a, b) => MILESTONES.indexOf(b.milestone) - MILESTONES.indexOf(a.milestone) || a.name.localeCompare(b.name)),
      }
    })
    .reverse()
}

/** Distinct steps across all events (each counted once, however many events it's credited to). */
export function totals(impacts: EventImpact[], sourcedOnly: boolean) {
  const seen = new Set<string>()
  const t = emptyTally()
  for (const i of impacts)
    for (const c of i.credits) {
      if (sourcedOnly && !c.sourced) continue
      const k = `${c.kind}|${c.key}|${c.milestone}`
      if (seen.has(k)) continue
      seen.add(k)
      t[c.milestone]++
      if (c.milestone === "opportunity") t.opportunityValue += c.value ?? 0
      if (c.milestone === "won") t.wonValue += c.value ?? 0
    }
  return t
}
