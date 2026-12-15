import { useEffect, useState } from "react"

import { api } from "@/lib/api"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { countedEvents, engagementOf, isChampion, type Engagement } from "@/lib/engagement"
import { isOrganisation, type Person } from "@/lib/people"

/**
 * Lead and account scoring for go-to-market, computed in the browser from the
 * People master list and events. A person's score (0–100) is fit with the
 * organiser's ideal customer profile (up to 50) plus engagement with their
 * events (up to 50). Accounts add up the people at each company.
 */

/** The organiser's ideal customer: who a good lead is. Saved as the "icp" setting. */
export interface Icp {
  seniorities: string[]
  roles: string[]
  orgTypes: string[]
  /** Engines / warehouses named on registration forms. */
  engines: string[]
}

export const DEFAULT_ICP: Icp = {
  seniorities: ["Senior/Lead engineer", "Manager", "Executive/Founder"],
  roles: ["Data engineering", "Architecture", "DevOps & infrastructure", "AI/ML engineering", "Founder/Leadership"],
  orgTypes: ["Large company", "Startup"],
  engines: ["Databricks", "Snowflake", "BigQuery", "Redshift", "Athena", "Presto / Trino"],
}

/** Points for each part of the score. Fit and engagement are each worth up to 50. */
export const POINTS = {
  seniority: 15,
  role: 15,
  orgType: 10,
  stack: 10,
  perEvent: 6,
  maxEvents: 18,
  checkedIn: 6,
  recent90: 12,
  recent180: 6,
  upcoming: 8,
  speaker: 6,
  perReferral: 6,
  maxReferrals: 12,
  perNoShow: -4,
  maxNoShows: -8,
}

export type Tier = "Hot" | "Warm" | "Nurture"
export const TIERS: Tier[] = ["Hot", "Warm", "Nurture"]
export const tierOf = (score: number): Tier => (score >= 65 ? "Hot" : score >= 40 ? "Warm" : "Nurture")

export interface Lead {
  person: Person
  fit: number
  engagement: number
  score: number
  tier: Tier
  /** Why: what earned the points, in plain words. */
  reasons: string[]
  /** Past events they had a place at (waitlisted doesn't count). */
  came: number
  lastSeen: string | null
  upcoming: boolean
  /** Attendance, referrals, sources and feedback. */
  record: Engagement
  champion: boolean
}

const daysSince = (date: string, today: string) => (Date.parse(today) - Date.parse(date)) / 86_400_000

export function scoreLeads(people: Person[], events: LeaderEvent[], icp: Icp): Lead[] {
  const today = todayISO()
  const dated = new Map(events.filter((e) => e.date).map((e) => [e.id, e.date!]))
  const sen = new Set(icp.seniorities)
  const roles = new Set(icp.roles)
  const orgTypes = new Set(icp.orgTypes)
  const engines = new Set(icp.engines)
  const counted = countedEvents(events)

  // People who asked not to be contacted aren't leads.
  return people.filter((p) => !p.doNotContact).map((p) => {
    const record = engagementOf(p, events, counted)
    const reasons: string[] = []
    let fit = 0
    if (p.seniority && sen.has(p.seniority)) {
      fit += POINTS.seniority
      reasons.push(p.seniority)
    }
    if (p.roleGroup && roles.has(p.roleGroup)) {
      fit += POINTS.role
      reasons.push(p.roleGroup)
    }
    if (p.orgType && orgTypes.has(p.orgType)) {
      fit += POINTS.orgType
      reasons.push(p.orgType)
    }
    const stack = p.engines.filter((e) => engines.has(e))
    if (stack.length) {
      fit += POINTS.stack
      reasons.push(`Uses ${stack.join(", ")}`)
    }

    let engagement = 0
    const past = new Set<string>()
    let upcoming = false
    let lastSeen: string | null = null
    for (const r of p.registrations) {
      const date = r.eventId ? dated.get(r.eventId) : undefined
      if (!date) continue
      if (date < today) {
        if (r.status !== "waitlist") past.add(r.eventId!)
      } else upcoming = true
      if (!lastSeen || date > lastSeen) lastSeen = date
    }
    if (past.size) {
      engagement += Math.min(past.size * POINTS.perEvent, POINTS.maxEvents)
      reasons.push(`Came to ${past.size} ${past.size === 1 ? "event" : "events"}`)
    }
    if (p.registrations.some((r) => r.status === "checked in")) {
      engagement += POINTS.checkedIn
      reasons.push("Checked in at the door")
    }
    if (record.referrals.length) {
      engagement += Math.min(record.referrals.length * POINTS.perReferral, POINTS.maxReferrals)
      reasons.push(`Brought ${record.referrals.length} ${record.referrals.length === 1 ? "person" : "people"}`)
    }
    if (lastSeen && lastSeen < today) {
      const ago = daysSince(lastSeen, today)
      if (ago <= 90) {
        engagement += POINTS.recent90
        reasons.push("Registered in the last 3 months")
      } else if (ago <= 180) {
        engagement += POINTS.recent180
        reasons.push("Registered in the last 6 months")
      }
    }
    if (upcoming) {
      engagement += POINTS.upcoming
      reasons.push("Registered for an upcoming event")
    }
    if (p.speakerStatus === "yes") {
      engagement += POINTS.speaker
      reasons.push("Speaking")
    }
    if (record.noShows) {
      engagement += Math.max(record.noShows * POINTS.perNoShow, POINTS.maxNoShows)
      reasons.push(`No-show at ${record.noShows} ${record.noShows === 1 ? "event" : "events"}`)
    }
    engagement = Math.max(0, Math.min(engagement, 50))
    const score = fit + engagement
    return { person: p, fit, engagement, score, tier: tierOf(score), reasons, came: past.size, lastSeen, upcoming, record, champion: isChampion(record) }
  })
}

/** Worth handing to sales now: Hot, or Warm with a strong fit (40+ of 50). */
export const salesReady = (l: Lead) => l.tier === "Hot" || (l.tier === "Warm" && l.fit >= 40)

// ---------- Accounts ----------

/** Seniorities that usually have a say in buying. */
export const DECISION_MAKERS = new Set(["Manager", "Executive/Founder"])
/** A person "fits" when they meet at least two parts of the profile (30+ fit points). */
export const FIT_MIN = 30

export interface Account {
  company: string
  orgType: string | null
  people: Lead[]
  fitPeople: number
  decisionMakers: number
  hot: number
  /** Distinct past events anyone from the company had a place at. */
  events: number
  lastSeen: string | null
  upcoming: boolean
  stack: string[]
  /** People who bring colleagues along, or keep coming and show up. */
  champions: Lead[]
  best: Lead
  score: number
  tier: Tier
  reasons: string[]
}

export const ACCOUNT_POINTS = { perFit: 10, maxFit: 30, perDecisionMaker: 10, maxDecisionMakers: 20, perEvent: 4, maxEvents: 20, best: 0.2, recent: 10, perChampion: 5, maxChampions: 10 }

export function scoreAccounts(leads: Lead[]): Account[] {
  const today = todayISO()
  const byCompany = new Map<string, Lead[]>()
  for (const l of leads) {
    const c = l.person.company
    if (!isOrganisation(c)) continue
    byCompany.set(c, [...(byCompany.get(c) ?? []), l])
  }
  const accounts: Account[] = []
  for (const [company, people] of byCompany) {
    people.sort((a, b) => b.score - a.score)
    const fitPeople = people.filter((l) => l.fit >= FIT_MIN).length
    const decisionMakers = people.filter((l) => l.person.seniority && DECISION_MAKERS.has(l.person.seniority)).length
    const events = new Set(
      people.flatMap((l) => l.person.registrations.filter((r) => r.eventId && r.eventDate && r.eventDate < today && r.status !== "waitlist").map((r) => r.eventId!)),
    ).size
    const lastSeen = people.reduce<string | null>((d, l) => (l.lastSeen && (!d || l.lastSeen > d) ? l.lastSeen : d), null)
    const upcoming = people.some((l) => l.upcoming)
    const recent = upcoming || (!!lastSeen && daysSince(lastSeen, today) <= 90)
    const types = new Map<string, number>()
    for (const l of people) if (l.person.orgType && l.person.orgType !== "Unclear") types.set(l.person.orgType, (types.get(l.person.orgType) ?? 0) + 1)
    const stack = [...new Set(people.flatMap((l) => l.person.engines))].sort()
    const best = people[0]

    const P = ACCOUNT_POINTS
    const reasons: string[] = []
    let score = 0
    if (fitPeople) {
      score += Math.min(fitPeople * P.perFit, P.maxFit)
      reasons.push(`${fitPeople} ${fitPeople === 1 ? "person fits" : "people fit"}`)
    }
    if (decisionMakers) {
      score += Math.min(decisionMakers * P.perDecisionMaker, P.maxDecisionMakers)
      reasons.push(`${decisionMakers} ${decisionMakers === 1 ? "decision-maker" : "decision-makers"}`)
    }
    if (events) {
      score += Math.min(events * P.perEvent, P.maxEvents)
      reasons.push(`At ${events} ${events === 1 ? "event" : "events"}`)
    }
    const champions = people.filter((l) => l.champion)
    if (champions.length) {
      score += Math.min(champions.length * P.perChampion, P.maxChampions)
      reasons.push(`${champions.length} ${champions.length === 1 ? "champion" : "champions"}`)
    }
    score += Math.round(best.score * P.best)
    if (recent) {
      score += P.recent
      reasons.push(upcoming ? "Coming to an upcoming event" : "Seen in the last 3 months")
    }
    accounts.push({
      company,
      orgType: [...types.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      people,
      fitPeople,
      decisionMakers,
      hot: people.filter((l) => l.tier === "Hot").length,
      events,
      lastSeen,
      upcoming,
      stack,
      champions,
      best,
      score: Math.min(score, 100),
      tier: tierOf(Math.min(score, 100)),
      reasons,
    })
  }
  return accounts.sort((a, b) => b.score - a.score || b.people.length - a.people.length || a.company.localeCompare(b.company))
}

// ---------- Saved profile ----------

/** The saved ideal customer profile (defaults until the organiser saves one), and a way to save it. */
export function useIcp() {
  const [icp, setIcp] = useState<Icp | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let cancelled = false
    api<{ value: Icp | null }>("GET", "/settings/icp")
      .then((r) => {
        if (cancelled) return
        setIcp(r.value ? { ...DEFAULT_ICP, ...r.value } : DEFAULT_ICP)
        setSaved(!!r.value)
      })
      .catch(() => !cancelled && setIcp(DEFAULT_ICP))
    return () => {
      cancelled = true
    }
  }, [])
  async function save(next: Icp | null) {
    await api("PUT", "/settings/icp", { value: next })
    setIcp(next ?? DEFAULT_ICP)
    setSaved(!!next)
  }
  return { icp, saved, save }
}
