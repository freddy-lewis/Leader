import { MIN_CONFIDENCE, normalise } from "./classify.ts"
import { db } from "./db.ts"
import { companyNames, groupKey } from "./organisations.ts"
import { listPeople } from "./people.ts"

/**
 * Career moves: the older data. What each person typed at every event they
 * registered for (organisation and job title), next to where they work now
 * (enrichment), so the organiser can follow career moves over time.
 * Built from stored registrations; nothing leaves this computer.
 */

/** Seniority levels that form a ladder, lowest first. Product/DevRel and Non-technical are off the ladder. */
const LADDER = ["Student", "Engineer", "Senior/Lead engineer", "Manager", "Executive/Founder"]

/** Job titles (normalised) → seniority, from title-only answers; low-confidence answers are "Unclear". */
export function titleSeniority() {
  return new Map(
    (
      db.prepare("SELECT input, label, confidence, source FROM classifications WHERE kind = 'role'").all() as {
        input: string
        label: string
        confidence: number | null
        source: string
      }[]
    ).map((c) => [c.input, c.source === "manual" || (c.confidence ?? 0) >= MIN_CONFIDENCE ? c.label : "Unclear"]),
  )
}

/** Seniority ladder position (-1 when off the ladder or unknown). */
export const ladderRank = (s: string | null | undefined) => (s ? LADDER.indexOf(s) : -1)

/**
 * Loose company comparison: merged names, then the way merging groups names (case, punctuation,
 * legal suffixes ignored), then one name the start of the other or the same distinctive first
 * word. Leans towards "same" so a change of employer means a real move.
 */
export function companyMatcher() {
  const companies = companyNames()
  const companyOf = (o: string) => (o ? (companies.get(normalise(o)) ?? o.trim()) : "")
  const sameCompany = (a: string, b: string) => {
    const ca = companyOf(a)
    const cb = companyOf(b)
    if (ca === cb || groupKey(ca) === groupKey(cb) || groupKey(a) === groupKey(b)) return true
    const [ka, kb] = [groupKey(ca), groupKey(cb)].sort((x, y) => x.length - y.length)
    if (ka.length >= 3 && kb.startsWith(ka)) return true
    // One name the end of the other: "Chase" and "JPMorganChase".
    if (ka.length >= 5 && kb.endsWith(ka)) return true
    const firstWord = (x: string) => normalise(x).replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0] ?? ""
    const fa = firstWord(ca)
    if (fa.length >= 4 && fa === firstWord(cb)) return true
    // An acronym of the other name's first words: "SG" and "Societe Generale Global Solution Centre".
    const acronym = (short: string, long: string) => {
      const letters = short.replace(/[^A-Za-z]/g, "")
      if (letters.length < 2 || letters.length > 5 || letters !== letters.toUpperCase() || /\s/.test(short.trim())) return false
      const words = normalise(long).replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)
      return words.length >= letters.length && words.slice(0, letters.length).map((w) => w[0]).join("") === letters.toLowerCase()
    }
    return [a, ca].some((x) => [b, cb].some((y) => acronym(x, y) || acronym(y, x)))
  }
  return { companyOf, sameCompany }
}

export interface CareerStep {
  organisation: string
  role: string
  /** First and last event (dates) they gave this answer at; null for undated lists. */
  from: string | null
  to: string | null
  events: number
  /** Name of the first event (or guest list file) with this answer. */
  firstEvent: string
}

export function listCareerMoves() {
  const seniorityOf = titleSeniority()
  const { sameCompany } = companyMatcher()

  const regs = db
    .prepare(
      `SELECT r.person_id, r.organisation, r.role, g.file_name, e.name AS event_name, e.date AS event_date
       FROM registrations r
       JOIN guest_lists g ON g.id = r.list_id
       LEFT JOIN events e ON e.id = g.event_id
       ORDER BY COALESCE(e.date, '0000-00-00'), g.created_at`,
    )
    .all() as { person_id: string; organisation: string; role: string; file_name: string; event_name: string | null; event_date: string | null }[]

  // Each person's answers over time, with repeats of the same answer folded into one step.
  const history = new Map<string, CareerStep[]>()
  for (const r of regs) {
    const organisation = r.organisation.trim()
    const role = r.role.trim()
    if (!organisation && !role) continue
    const steps = history.get(r.person_id) ?? []
    const last = steps.at(-1)
    // A blank answer isn't a change: "Microsoft" then "Senior Engineer at Microsoft" is one step.
    const sameOrg = !organisation || !last?.organisation || sameCompany(last.organisation, organisation)
    const sameRole = !role || !last?.role || normalise(last.role) === normalise(role)
    if (last && sameOrg && sameRole) {
      last.organisation ||= organisation
      last.role ||= role
      last.to = r.event_date ?? last.to
      last.events++
    } else {
      steps.push({ organisation, role, from: r.event_date, to: r.event_date, events: 1, firstEvent: r.event_name ?? r.file_name })
    }
    history.set(r.person_id, steps)
  }

  const rank = (s: string | null) => (s ? LADDER.indexOf(s) : -1)
  const people = listPeople().flatMap((p) => {
    const steps = history.get(p.id) ?? []
    const e = p.enrichment?.state === "found" ? p.enrichment : null
    if (!steps.length && !e) return []
    const last = steps.at(-1)
    const seniorityThen = last?.role ? (seniorityOf.get(normalise(last.role)) ?? null) : null
    // Both sides from the job title alone, so they compare like for like.
    const seniorityNow = e?.title ? (seniorityOf.get(normalise(e.title)) ?? null) : null
    const changedEmployer = !!e?.company && !!last?.organisation && !sameCompany(e.company, last.organisation)
    const changedTitle = !!e?.title && !!last?.role && normalise(e.title) !== normalise(last.role)
    const up = rank(seniorityThen) >= 0 && rank(seniorityNow) > rank(seniorityThen)
    return [
      {
        id: p.id,
        name: p.name,
        linkedin: p.linkedin,
        history: steps,
        now: e ? { title: e.title, company: e.company, location: e.location, lookedUpAt: e.enrichedAt } : null,
        seniorityThen,
        seniorityNow,
        /** Answers that changed between their own registrations. */
        changedBetweenEvents: steps.length > 1,
        changedEmployer,
        changedTitle,
        movedUp: up,
      },
    ]
  })

  return {
    people,
    counts: {
      people: people.length,
      withCurrentJob: people.filter((p) => p.now).length,
      changedEmployer: people.filter((p) => p.changedEmployer).length,
      changedTitle: people.filter((p) => p.changedTitle).length,
      movedUp: people.filter((p) => p.movedUp).length,
      changedBetweenEvents: people.filter((p) => p.changedBetweenEvents).length,
    },
  }
}
