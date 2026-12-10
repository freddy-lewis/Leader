import { choice, TypeSafeClient } from "@typesafe-ai/sdk"

import { HttpError } from "./api.ts"
import { db } from "./db.ts"

/**
 * Sorts free-text job titles and organisation names into fixed groups with
 * Jev, TypeSafe's classification model.
 *
 * - Only the role or organisation string is sent: never names, emails or LinkedIn.
 * - Each distinct value (after normalising case, spacing and trailing
 *   punctuation) is classified once and cached in the `classifications` table.
 * - Manual overrides (source = 'manual') are never sent or replaced.
 */

export const MODEL = "jev-1.13.0" // pinned so results don't shift when Jev updates

/** Below this confidence a label is shown as "Unclear". */
export const MIN_CONFIDENCE = 0.6

const SENIORITY_LABELS = {
  Student: "A student, intern, trainee, fresher or recent graduate.",
  Engineer:
    "An individual contributor who is not senior: engineer, developer, SDE 1/2, analyst, data scientist, consultant, executive or associate.",
  "Senior/Lead engineer":
    "A senior, staff, principal or lead engineer, senior consultant, architect or tech lead who does not manage people.",
  Manager: "Manages people or a team: engineering manager (EM), senior manager, head of a team, director.",
  "Executive/Founder": "Founder, co-founder, CEO, CTO, CIO, VP, managing director or another company leader.",
  "Product/DevRel": "Product manager, product owner, developer advocate, developer relations or technical evangelist.",
  "Non-technical": "Sales, marketing, go-to-market, HR, recruiting, operations, finance, community or creative work.",
  Unclear: "Not enough information to place them: the title is vague or missing, or not a job title.",
}

/** Type of work, regardless of seniority: many spellings of a job title collapse into one role. */
const ROLE_GROUP_LABELS = {
  "Software engineering":
    "Software engineer or developer of any level: SDE, SWE, full stack, backend, frontend, mobile, product or application engineer, and their managers.",
  "Data engineering":
    "Data engineer, big data or ETL engineer, data platform engineer, analytics engineer, database developer, and their managers.",
  "AI/ML engineering": "AI engineer, ML engineer, MLOps, GenAI or LLM engineer, deep learning or computer vision engineer, and their managers.",
  "Data science & analytics": "Data scientist, data analyst, BI analyst, business or product analyst working with data, statistician.",
  "DevOps & infrastructure": "DevOps, SRE, cloud, platform, infrastructure, systems, network or security engineer, database administrator.",
  Architecture: "Solutions, data, cloud, software or enterprise architect.",
  "Product & design": "Product manager, product owner, program or project manager, UX or product designer.",
  "Developer relations": "Developer advocate, developer relations, technical evangelist, community manager for developers.",
  "Founder/Leadership": "Founder, co-founder, CEO, CTO, CIO, VP, director, head of or a general manager whose area isn't named.",
  Consulting: "Consultant or associate consultant whose technical area isn't named.",
  "Research & academia": "Researcher, research scientist, professor, lecturer, teacher or PhD scholar.",
  Student: "A student, intern, trainee, fresher or recent graduate.",
  "Business & other": "Sales, marketing, HR, recruiting, operations, finance, legal, support or other non-technical work.",
  Unclear: "Not enough information to place them: the title is vague (like 'Engineer' or 'Lead'), missing, or not a job title.",
}

export const KINDS = {
  role: {
    field: "role",
    question:
      "Which group best describes this job title's seniority and type of work? Titles may use Indian conventions: " +
      "'Executive' or 'Associate' is usually a junior role, 'Fresher' is a recent graduate.",
    labels: SENIORITY_LABELS,
  },
  person: {
    field: "",
    question:
      "Based on what this person wrote on event registration forms, which group best describes their seniority and type of work? " +
      "Use every field: the job title, how long they have worked in data, their organisation and their role area. " +
      "Titles may use Indian conventions: 'Executive' or 'Associate' is usually a junior role, 'Fresher' is a recent graduate. " +
      "An organisation of 'Student' or a college means a student. Many years in data with a plain 'Engineer' title suggests a senior engineer.",
    labels: SENIORITY_LABELS,
  },
  roleGroup: {
    field: "role",
    question:
      "What type of work does this job title describe? Ignore seniority: a senior, lead or junior title belongs with the same work. " +
      "Common abbreviations: SDE and SWE are software engineers, SRE is site reliability, DE is data engineer.",
    labels: ROLE_GROUP_LABELS,
  },
  org: {
    field: "organisation",
    question: "What kind of organisation is this?",
    labels: {
      "College/University": "A college, university, school or a person describing themselves as a student.",
      Startup: "A startup or small product company.",
      "Large company": "A large or well-known product company or enterprise.",
      "IT services": "An IT services, consulting or outsourcing company.",
      Unclear: "Can't tell from the name, or not an organisation.",
    },
  },
} as const

export type Kind = keyof typeof KINDS

export function parseKind(v: unknown): Kind {
  if (v === "role" || v === "org" || v === "person" || v === "roleGroup") return v
  throw new HttpError(400, "kind must be 'role', 'person', 'roleGroup' or 'org'.")
}

/** Same grouping the People filters use: case, spacing and trailing punctuation ignored. */
export const normalise = (v: string) =>
  v.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim()

export interface ProfileRow {
  role: string
  organisation: string
  experience: string
  role_area: string
}

/**
 * What Jev sees when classifying one person: only these answers, never their
 * name, email or LinkedIn. Null when there's nothing that speaks to seniority.
 */
export function personState(p: ProfileRow): { input: string; state: Record<string, string> } | null {
  const state: Record<string, string> = {}
  if (p.role) state.job_title = p.role
  if (p.experience) state.years_working_in_data = p.experience
  if (p.role_area) state.role_area = p.role_area
  if (!Object.keys(state).length) return null
  if (p.organisation) state.organisation = p.organisation
  // Cache key: the same answers (ignoring case and spacing) are classified once.
  const input = JSON.stringify(Object.fromEntries(Object.entries(state).sort().map(([k, v]) => [k, normalise(v)])))
  return { input, state }
}

let client: TypeSafeClient | null = null
export function getClient() {
  if (!process.env.TYPESAFE_API_KEY) {
    throw new HttpError(503, "Classification is off: set TYPESAFE_API_KEY in .env and restart.")
  }
  client ??= new TypeSafeClient({ defaultModel: MODEL })
  return client
}

/** Distinct normalised values of a kind across all people, with how many people have each. */
function distinctValues(kind: Kind) {
  if (kind === "person") {
    const counts = new Map<string, { input: string; example: string; state: Record<string, string>; people: number }>()
    for (const p of db.prepare("SELECT role, organisation, experience, role_area FROM people").all() as unknown as ProfileRow[]) {
      const ps = personState(p)
      if (!ps) continue
      const c = counts.get(ps.input) ?? { input: ps.input, example: Object.values(ps.state).join(" · "), state: ps.state, people: 0 }
      c.people++
      counts.set(ps.input, c)
    }
    return [...counts.values()]
  }
  const field = KINDS[kind].field
  const counts = new Map<string, { input: string; example: string; state: Record<string, string>; people: number }>()
  for (const { value } of db.prepare(`SELECT ${field} AS value FROM people WHERE ${field} != ''`).all() as { value: string }[]) {
    const input = normalise(value)
    if (!input) continue
    const c = counts.get(input) ?? {
      input,
      example: value.trim(),
      state: kind === "org" ? { organisation: value.trim() } : { job_title: value.trim() },
      people: 0,
    }
    c.people++
    counts.set(input, c)
  }
  if (kind === "role" || kind === "roleGroup") {
    // Current job titles from enrichment, for people their registration title doesn't place
    // (none given, or "Unclear"): Leader falls back on these. Only the title is sent.
    const placed = new Set(
      (db.prepare("SELECT input FROM classifications WHERE kind = ? AND label != 'Unclear' AND (source = 'manual' OR confidence >= ?)").all(kind, MIN_CONFIDENCE) as { input: string }[]).map((r) => r.input),
    )
    for (const { role, title } of enrichedTitles()) {
      if (role && placed.has(normalise(role))) continue
      const input = normalise(title)
      if (!input) continue
      const c = counts.get(input) ?? { input, example: title.trim(), state: { job_title: title.trim() }, people: 0 }
      c.people++
      counts.set(input, c)
    }
  }
  return [...counts.values()]
}

/** Each person's registration job title and their enriched current one, for people enrichment found with a title. */
function enrichedTitles() {
  return db
    .prepare(
      `SELECT p.id, p.role, e.title FROM people p JOIN enrichments e ON e.key = 'l:' || p.linkedin
         WHERE p.linkedin != '' AND e.state = 'found' AND e.title != ''
       UNION
       SELECT p.id, p.role, e.title FROM people p JOIN person_emails pe ON pe.person_id = p.id JOIN enrichments e ON e.key = 'e:' || pe.email
         WHERE e.state = 'found' AND e.title != ''`,
    )
    .all() as { id: string; role: string; title: string }[]
}

// ---------- Runs ----------

interface RunStatus {
  kind: Kind
  running: boolean
  total: number
  done: number
  failed: number
  lastError: string | null
  startedAt: string
  finishedAt: string | null
}

let run: RunStatus | null = null

export const runStatus = () => run

/**
 * Classify values that have no cached answer yet. With `sample`, classify only
 * that many, picked at random (a dry run to check quality first). Returns
 * immediately; progress is in runStatus().
 */
export function startRun(body: Record<string, unknown>) {
  const kind = parseKind(body.kind)
  const sample = body.sample === undefined || body.sample === null ? null : Number(body.sample)
  if (sample !== null && !(Number.isInteger(sample) && sample > 0)) throw new HttpError(400, "sample must be a whole number above 0.")
  if (run?.running) throw new HttpError(409, `A ${run.kind} run is already in progress.`)
  const api = getClient()
  // After changing a kind's groups, re-classify everything except manual labels.
  if (body.rerun === true) db.prepare("DELETE FROM classifications WHERE kind = ? AND source != 'manual'").run(kind)

  const cached = new Set(
    (db.prepare("SELECT input FROM classifications WHERE kind = ?").all(kind) as { input: string }[]).map((r) => r.input),
  )
  let pending = distinctValues(kind).filter((v) => !cached.has(v.input))
  if (sample !== null) pending = pending.sort(() => Math.random() - 0.5).slice(0, sample)

  run = { kind, running: true, total: pending.length, done: 0, failed: 0, lastError: null, startedAt: new Date().toISOString(), finishedAt: null }
  const status = run
  const { question, labels } = KINDS[kind]
  const save = db.prepare(
    `INSERT INTO classifications (kind, input, label, confidence, source, model, classified_at)
     VALUES (?, ?, ?, ?, 'jev', ?, ?)
     ON CONFLICT (kind, input) DO UPDATE SET label = excluded.label, confidence = excluded.confidence,
       model = excluded.model, classified_at = excluded.classified_at
     WHERE classifications.source != 'manual'`,
  )

  const classifyOne = async (v: { input: string; state: Record<string, string> }) => {
    try {
      const { answers, model } = await api.systemOne({
        // Only these answers leave this computer: never names, emails or LinkedIn.
        state: v.state,
        questions: { group: choice(question, labels) },
      })
      save.run(kind, v.input, answers.group.choice, answers.group.confidence, model, new Date().toISOString())
    } catch (err) {
      status.failed++
      status.lastError = err instanceof Error ? err.message : String(err)
    } finally {
      status.done++
    }
  }

  // A few requests at a time keeps well inside Jev's rate limit.
  void (async () => {
    const queue = [...pending]
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let v = queue.shift(); v; v = queue.shift()) await classifyOne(v)
      }),
    )
    status.running = false
    status.finishedAt = new Date().toISOString()
    console.log(`Classified ${status.done - status.failed} of ${status.total} ${kind} values (${status.failed} failed).`)
  })()

  return status
}

/**
 * After an import, classify any new values in the background, for each kind
 * that has been classified before (so nothing is sent until you've opted in).
 */
export function classifyNewValues() {
  if (!process.env.TYPESAFE_API_KEY) return
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => db.prepare("SELECT 1 FROM classifications WHERE kind = ? LIMIT 1").get(k))
  void (async () => {
    for (const kind of kinds) {
      try {
        if (run?.running) await new Promise<void>((resolve) => {
          const t = setInterval(() => !run?.running && (clearInterval(t), resolve()), 500)
        })
        const status = startRun({ kind })
        if (status.total) await new Promise<void>((resolve) => {
          const t = setInterval(() => !status.running && (clearInterval(t), resolve()), 500)
        })
      } catch (err) {
        console.error(`Couldn't classify new ${kind} values:`, err instanceof Error ? err.message : err)
      }
    }
  })()
}

// ---------- Read / override ----------

/** Every distinct value of a kind with its classification (if any) and people count. */
export function listClassifications(kind: Kind) {
  const rows = new Map(
    (db.prepare("SELECT input, label, confidence, source, model, classified_at FROM classifications WHERE kind = ?").all(kind) as {
      input: string
      label: string
      confidence: number | null
      source: string
      model: string
      classified_at: string
    }[]).map((r) => [r.input, r]),
  )
  return {
    kind,
    labels: Object.keys(KINDS[kind].labels),
    minConfidence: MIN_CONFIDENCE,
    enabled: !!process.env.TYPESAFE_API_KEY,
    values: distinctValues(kind)
      .map((v) => {
        const c = rows.get(v.input)
        return {
          input: v.input,
          example: v.example,
          people: v.people,
          label: c?.label ?? null,
          confidence: c?.confidence ?? null,
          source: c?.source ?? null,
          classifiedAt: c?.classified_at ?? null,
        }
      })
      .sort((a, b) => b.people - a.people || a.input.localeCompare(b.input)),
  }
}

/** Set a value's label by hand. A manual label is never replaced by a later run. */
export function overrideClassification(body: Record<string, unknown>) {
  const kind = parseKind(body.kind)
  const input = normalise(typeof body.input === "string" ? body.input : "")
  const label = typeof body.label === "string" ? body.label : ""
  if (!input) throw new HttpError(400, "input is required.")
  if (!(label in KINDS[kind].labels)) throw new HttpError(400, `label must be one of: ${Object.keys(KINDS[kind].labels).join(", ")}.`)
  db.prepare(
    `INSERT INTO classifications (kind, input, label, confidence, source, model, classified_at)
     VALUES (?, ?, ?, NULL, 'manual', '', ?)
     ON CONFLICT (kind, input) DO UPDATE SET label = excluded.label, confidence = NULL, source = 'manual',
       model = '', classified_at = excluded.classified_at`,
  ).run(kind, input, label, new Date().toISOString())
  return { kind, input, label, source: "manual" }
}
