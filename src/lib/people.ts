import { useEffect, useState } from "react"

import { api } from "@/lib/api"
import type { Stage } from "@/lib/pipeline"

/** The People master list, loaded once per page. */
export function usePeople() {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    api<Person[]>("GET", "/people")
      .then((p) => !cancelled && setPeople(p))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])
  return { people, error }
}

export interface Registration {
  listId: string
  fileName: string
  eventId: string | null
  eventName: string | null
  eventDate: string | null
  status: string // "registered", "approved", "waitlist", "checked in", …
  passes: number
  checkedInAt: string | null // when they were checked in on Leader's Check-in page; null otherwise (Luma check-ins have status "checked in")
  source: string // how they found the event ("Luma", "LinkedIn", "Email", …); "" when the list doesn't say
  referredById: string | null // the guest whose invite link they used (Luma's referred_by), when known
  referredByName: string
  attendedBefore: "yes" | "no" | "" // their answer to "Have you attended before?"
  rating: number | null // Luma feedback rating, 1–5
}

/** Someone who registered through this person's invite link. */
export interface Referral {
  personId: string
  name: string
  eventId: string | null
  eventName: string | null
  status: string
}

export interface Person {
  id: string
  name: string
  email: string // most recently used
  emails: string[] // every email they've registered with
  linkedin: string // profile URL, or ""
  organisation: string // where they work now (enriched employer once looked up), else as they typed it at registration
  company: string // organisation merged with its other spellings ("IBM India Pvt Ltd" → "IBM"); "" when none given
  role: string // job title: their current one (enriched) once looked up, else as typed at registration
  registeredOrganisation: string // what they typed at registration (most recent)
  registeredCompany: string // that organisation merged with its other spellings; "" when none given
  registeredRole: string // likewise, the job title
  engines: string[] // engines / warehouses they said they use on registration forms
  seniority: string | null // job title grouped by Jev (or by hand); null when no title or not classified yet
  seniorityManual: boolean // true when seniority was set by hand for this person
  seniorityFromEnrichment: boolean // true when seniority came from their enriched current job title (the registration didn't place them)
  roleGroup: string | null // job title deduplicated into a type of work by Jev (or by hand); null when no title or not classified yet
  roleGroupManual: boolean // true when the role was set by hand for this person
  roleGroupFromEnrichment: boolean // true when the role came from their enriched current job title
  orgType: string | null // organisation grouped the same way
  orgTypeManual: boolean // true when the organisation's type was set by hand
  speakerStatus: SpeakerStatus | null // speaker scouting: where asking them to speak stands; null if not asked
  speakerNote: string
  tags: string[] // the organiser's own labels
  note: string // the organiser's own note
  enrichment: Enrichment | null // current job from a people-data lookup; null if never looked up
  pipeline: PipelineEntry | null // sales pipeline: stage, owner, next follow-up; null when not in it
  firstSeenAt: string
  registrations: Registration[] // oldest event first
  referrals: Referral[] // people who registered through their invite link, oldest event first
  doNotContact: boolean // asked not to be contacted: kept out of emails, leads, the pipeline and lookups
}

export interface PipelineEntry {
  stage: Stage
  owner: string
  followUp: string | null // YYYY-MM-DD
  value: number | null // what the deal is worth, in the currency setting
  updatedAt: string
}

export type SpeakerStatus = "asked" | "yes" | "no" | "notFit"

/** A person looked up with treg: their current job, kept apart from what they typed at registration. */
export interface Enrichment {
  state: "found" | "missing" | "error"
  title: string
  company: string
  seniority: string
  location: string
  linkedin: string
  provider: string // the people-data provider that answered
  enrichedAt: string
}

/** Found and has something to show. */
export const enriched = (p: Person) => (p.enrichment?.state === "found" ? p.enrichment : null)

/** Answers to "organisation" that aren't one: shown apart on the Organisations page. */
const NOT_ORGANISATIONS = new Set(
  ["student", "students", "freelance", "freelancer", "self", "self employed", "self-employed", "independent", "independent consultant",
    "unemployed", "na", "n/a", "none", "nil", "no", "-", "not applicable", "not employed", "looking for job", "job seeker", "fresher", "stealth", "stealth startup"],
)
export const isOrganisation = (company: string) => !!company && !NOT_ORGANISATIONS.has(facetKey(company))

/** Distinct events a person registered for (a list without an event counts on its own). */
export const eventCount = (p: Person) => new Set(p.registrations.map((r) => r.eventId ?? `list:${r.listId}`)).size

export const NOT_SPECIFIED = "__none"

/** Group free-text answers that differ only by case, spacing or trailing punctuation. */
export function facetKey(value: string) {
  const k = value.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim()
  return k || NOT_SPECIFIED
}

export interface FacetOption {
  key: string
  label: string
  count: number
}

/**
 * Distinct values of a field with counts. Labels use the most common spelling
 * of each group; "Not specified" is listed last.
 */
export function buildFacet(people: Person[], field: "company" | "organisation" | "role"): FacetOption[] {
  const groups = new Map<string, { count: number; spellings: Map<string, number> }>()
  for (const p of people) {
    const key = facetKey(p[field])
    const g = groups.get(key) ?? { count: 0, spellings: new Map() }
    g.count++
    g.spellings.set(p[field].trim(), (g.spellings.get(p[field].trim()) ?? 0) + 1)
    groups.set(key, g)
  }
  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      count: g.count,
      label:
        key === NOT_SPECIFIED
          ? "Not specified"
          : [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
    }))
    .sort((a, b) =>
      a.key === NOT_SPECIFIED ? 1 : b.key === NOT_SPECIFIED ? -1 : b.count - a.count || a.label.localeCompare(b.label),
    )
}

/** Count how many people have each value (a person counts once per value), most common first. */
export function countValues(people: Person[], values: (p: Person) => string[]): FacetOption[] {
  const counts = new Map<string, number>()
  for (const p of people) for (const v of new Set(values(p))) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: key, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

/** Every tag in use, A–Z, with its most common spelling. */
export function allTags(people: Person[]) {
  const counts = new Map<string, Map<string, number>>()
  for (const p of people)
    for (const t of p.tags) {
      const forms = counts.get(t.toLowerCase()) ?? new Map<string, number>()
      forms.set(t, (forms.get(t) ?? 0) + 1)
      counts.set(t.toLowerCase(), forms)
    }
  return [...counts.values()]
    .map((forms) => [...forms.entries()].sort((a, b) => b[1] - a[1])[0][0])
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
}

/** Display order for classified groups (least to most senior, then other kinds of work). */
export const SENIORITY_ORDER = [
  "Student",
  "Engineer",
  "Senior/Lead engineer",
  "Manager",
  "Executive/Founder",
  "Product/DevRel",
  "Non-technical",
  "Unclear",
]
/** Display order for role groups (engineering first, then other work, "Unclear" last). */
export const ROLE_GROUP_ORDER = [
  "Software engineering",
  "Data engineering",
  "AI/ML engineering",
  "Data science & analytics",
  "DevOps & infrastructure",
  "Architecture",
  "Product & design",
  "Developer relations",
  "Founder/Leadership",
  "Consulting",
  "Research & academia",
  "Student",
  "Business & other",
  "Unclear",
]
export const ORG_TYPE_ORDER = ["College/University", "Startup", "Large company", "IT services", "Unclear"]

/** Counts for a classified field, in its fixed order; people without a value are "Not specified". */
export function groupFacet(people: Person[], field: "seniority" | "roleGroup" | "orgType"): FacetOption[] {
  const order = { seniority: SENIORITY_ORDER, roleGroup: ROLE_GROUP_ORDER, orgType: ORG_TYPE_ORDER }[field]
  const counts = new Map<string, number>()
  for (const p of people) {
    const k = p[field] ?? NOT_SPECIFIED
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const rank = (k: string) => (k === NOT_SPECIFIED ? 999 : order.includes(k) ? order.indexOf(k) : 500)
  return [...counts.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ key, count, label: key === NOT_SPECIFIED ? "Not specified" : key }))
}
