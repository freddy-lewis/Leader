import { HttpError } from "./api.ts"
import { db, tx } from "./db.ts"

/**
 * Person enrichment with treg (treg.to), which routes each lookup to one of
 * several people-data providers and returns the person's current job title,
 * employer, seniority and location.
 *
 * - Only one identifier per person leaves this computer: their LinkedIn
 *   profile URL if they have one, otherwise one email. Never their name, the
 *   guest list or anything they typed at registration.
 * - Runs only when the organiser starts one. Anyone tagged "no-enrich" is skipped.
 * - Results are kept in `enrichments`, apart from registration answers, which
 *   they never overwrite. Delete them all with DELETE /api/enrichment.
 */

const TREG_URL = (process.env.TREG_URL ?? "https://treg.to").replace(/\/+$/, "")
const TOOL = "treg.people.enrich"
/** The most one lookup may cost, in dollars: treg tries providers cheapest first and stops before this. */
const MAX_COST = process.env.TREG_MAX_COST ?? "0.05"
const CONCURRENCY = 4
/** People with this tag (any case) are never looked up. */
export const OPT_OUT_TAG = "no-enrich"

export type EnrichState = "found" | "missing" | "error"

export interface Enrichment {
  state: EnrichState
  title: string
  company: string
  seniority: string
  location: string
  linkedin: string
  provider: string
  enrichedAt: string
}

interface Candidate {
  personId: string
  /** The identity key the lookup is made and stored with: l:<slug> or e:<email>. */
  key: string
  body: { linkedin_url: string } | { email: string }
}

// ---------- Reading treg's answer ----------

const text = (v: unknown): string => {
  if (typeof v === "string") return v.trim()
  if (typeof v === "number") return String(v)
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>
    // { name: "Acme" } or { city, region, country }
    if (typeof o.name === "string") return o.name.trim()
    return [o.city, o.region ?? o.state, o.country].filter((x) => typeof x === "string" && x.trim()).join(", ")
  }
  return ""
}
const first = (o: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) {
    const v = text(o[n])
    if (v) return v
  }
  return ""
}

/** Pull the fields Leader shows out of treg's normalised output. Providers name things differently. */
export function parseOutput(output: unknown) {
  if (!output || typeof output !== "object") return null
  const o = output as Record<string, unknown>
  if (o.full_name === null || o.full_name === undefined || o.full_name === "") return null // treg's documented miss
  const job = (o.job && typeof o.job === "object" ? o.job : o.current_position ?? o.experience) as Record<string, unknown> | undefined
  const fromJob = (...n: string[]) => (job && typeof job === "object" && !Array.isArray(job) ? first(job, ...n) : "")
  const city = [text(o.city), text(o.region ?? o.state), text(o.country)].filter(Boolean).join(", ")
  const fields = {
    title: first(o, "job_title", "title", "current_title", "position", "role") || fromJob("title", "job_title"),
    company: first(o, "company", "company_name", "employer", "organization", "organisation", "current_company") || fromJob("company", "company_name"),
    seniority: first(o, "seniority", "seniority_level", "job_seniority", "level"),
    location: first(o, "location", "location_name") || city,
    linkedin: first(o, "linkedin_url", "linkedin"),
  }
  // A profile with no job and no employer (just "India", say) tells the organiser nothing: count it as not found.
  return fields.title || fields.company ? fields : null
}

// ---------- Who to look up ----------

function candidates(opts: { ids?: string[]; retry: boolean; refresh: boolean }) {
  const people = db.prepare("SELECT id, linkedin FROM people ORDER BY name COLLATE NOCASE").all() as { id: string; linkedin: string }[]
  const emailsBy = new Map<string, string[]>()
  for (const e of db.prepare("SELECT email, person_id FROM person_emails ORDER BY rowid").all() as { email: string; person_id: string }[])
    emailsBy.set(e.person_id, [...(emailsBy.get(e.person_id) ?? []), e.email])
  const tagsByKey = new Map<string, string[]>()
  for (const r of db.prepare("SELECT key, value FROM person_overrides WHERE field = 'tags'").all() as { key: string; value: string }[]) {
    try {
      tagsByKey.set(r.key, JSON.parse(r.value) as string[])
    } catch {
      // ignore a damaged value
    }
  }
  const stateByKey = new Map(
    (db.prepare("SELECT key, state FROM enrichments").all() as { key: string; state: EnrichState }[]).map((r) => [r.key, r.state]),
  )
  const wanted = opts.ids ? new Set(opts.ids) : null

  const pending: Candidate[] = []
  let optedOut = 0
  let noIdentity = 0
  for (const p of people) {
    if (wanted && !wanted.has(p.id)) continue
    const keys = [...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`), ...(p.linkedin ? [`l:${p.linkedin}`] : [])]
    if (keys.some((k) => tagsByKey.get(k)?.some((t) => t.toLowerCase() === OPT_OUT_TAG))) {
      optedOut++
      continue
    }
    // One identifier only: LinkedIn is the most reliable match, an email the fallback.
    const email = emailsBy.get(p.id)?.[0]
    const c: Candidate | null = p.linkedin
      ? { personId: p.id, key: `l:${p.linkedin}`, body: { linkedin_url: `https://www.linkedin.com/in/${p.linkedin}` } }
      : email
        ? { personId: p.id, key: `e:${email}`, body: { email } }
        : null
    if (!c) {
      noIdentity++
      continue
    }
    const states = keys.map((k) => stateByKey.get(k)).filter(Boolean)
    const done = states.includes("found") || (states.includes("missing") && !opts.retry)
    if (done && !opts.refresh) continue
    pending.push(c)
  }
  return { pending, optedOut, noIdentity }
}

// ---------- Runs ----------

interface RunStatus {
  running: boolean
  total: number
  done: number
  found: number
  missing: number
  failed: number
  /** What treg charged for this run, in millionths of a dollar. */
  spentMicro: number
  lastError: string | null
  /** Why the run stopped early (no balance, bad token), if it did. */
  stopped: string | null
  startedAt: string
  finishedAt: string | null
}

let run: RunStatus | null = null

export const enrichmentConfigured = () => !!process.env.TREG_TOKEN

/** Counts for the organiser: how many people are enriched, missing, waiting, skipped. */
export function enrichmentStatus() {
  const counts = Object.fromEntries(
    (db.prepare("SELECT state, COUNT(*) AS n FROM enrichments GROUP BY state").all() as { state: EnrichState; n: number }[]).map((r) => [r.state, r.n]),
  ) as Partial<Record<EnrichState, number>>
  const { pending, optedOut, noIdentity } = candidates({ retry: false, refresh: false })
  const { spent } = db.prepare("SELECT COALESCE(SUM(cost_micro), 0) AS spent FROM enrichments").get() as { spent: number }
  // What a lookup has actually cost so far, LinkedIn and email apart: email lookups go through
  // pricier providers and miss more often, and misses before a hit are billed too.
  const avg = (prefix: string) =>
    db
      .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(cost_micro), 0) AS cost FROM enrichments WHERE key LIKE ? AND state != 'error'")
      .get(`${prefix}%`) as { n: number; cost: number }
  const byLinkedin = avg("l:")
  const byEmail = avg("e:")
  const pendingLinkedin = pending.filter((c) => c.key.startsWith("l:")).length
  return {
    configured: enrichmentConfigured(),
    found: counts.found ?? 0,
    missing: counts.missing ?? 0,
    errors: counts.error ?? 0,
    pending: pending.length,
    optedOut,
    noIdentity,
    spentMicro: spent,
    // Pending lookups by identifier, and the average cost of each kind so far (null until 5 have been looked up).
    pendingLinkedin,
    pendingEmail: pending.length - pendingLinkedin,
    avgCostMicroLinkedin: byLinkedin.n >= 5 ? byLinkedin.cost / byLinkedin.n : null,
    avgCostMicroEmail: byEmail.n >= 5 ? byEmail.cost / byEmail.n : null,
    maxCostPerPerson: Number(MAX_COST),
    run,
  }
}

/** Errors that mean "stop the whole run", not "skip this person". */
class StopRun extends Error {}

async function lookUp(c: Candidate, signal: AbortSignal): Promise<{ state: EnrichState; fields?: ReturnType<typeof parseOutput>; provider: string; costMicro: number; error?: string }> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${TREG_URL}/call/${TOOL}`, {
      method: "POST",
      // The identifier goes in the body, never the URL, so it stays out of request paths and logs.
      headers: {
        "content-type": "application/json",
        "X-Treg-Token": process.env.TREG_TOKEN ?? "",
        "X-Treg-Route-Max-Cost": MAX_COST,
        ...(process.env.TREG_ORG ? { "X-Treg-Org": process.env.TREG_ORG } : {}),
      },
      body: JSON.stringify(c.body),
      signal,
    })
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    const meta = (json?._treg ?? {}) as Record<string, unknown>
    const provider = res.headers.get("x-treg-served-by") ?? (typeof meta.served_by === "string" ? meta.served_by : "")
    const costMicro = Number(res.headers.get("x-treg-cost-micro") ?? meta.charged_micro ?? 0) || 0
    const message = typeof json?.error === "string" ? json.error : typeof json?.detail === "string" ? json.detail : `HTTP ${res.status}`

    if (res.status === 401 || res.status === 403) throw new StopRun("treg didn’t accept the token. Check TREG_TOKEN in .env (and TREG_ORG for a personal token).")
    if (res.status === 402) throw new StopRun("The treg balance ran out. Top it up on treg.to, then carry on.")
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      const wait = Math.min(30, Number(res.headers.get("retry-after")) || 5)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    // Opted out at treg, or an identifier a provider refused: nothing to find, not an error.
    if (res.status === 451 || res.status === 422 || res.status === 404) return { state: "missing", provider, costMicro }
    if (!res.ok) return { state: "error", provider, costMicro, error: message }
    const fields = parseOutput(json?.output)
    return fields ? { state: "found", fields, provider, costMicro } : { state: "missing", provider, costMicro }
  }
}

/**
 * Look people up with treg in the background. Body:
 * - `sample`: only this many, picked at random (a trial run to judge quality and cost)
 * - `ids`: only these people (the person sheet's "Enrich" button)
 * - `retry`: look up people treg found nothing for last time again
 * - `refresh`: look up people already enriched again
 * - `only: "linkedin"`: only people with a LinkedIn profile (about a tenth of the cost of email lookups)
 * Returns at once; progress is in enrichmentStatus().run.
 */
export function startEnrichment(body: Record<string, unknown>) {
  if (!enrichmentConfigured()) throw new HttpError(503, "Enrichment is off: add TREG_TOKEN to .env and restart Leader.")
  if (run?.running) throw new HttpError(409, "An enrichment run is already in progress.")
  const sample = body.sample === undefined || body.sample === null ? null : Number(body.sample)
  if (sample !== null && !(Number.isInteger(sample) && sample > 0)) throw new HttpError(400, "sample must be a whole number above 0.")
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : undefined
  const { pending: all } = candidates({ ids, retry: body.retry === true || !!ids, refresh: body.refresh === true || !!ids })
  if (body.only !== undefined && body.only !== "linkedin") throw new HttpError(400, 'only must be "linkedin".')
  const eligible = body.only === "linkedin" ? all.filter((c) => c.key.startsWith("l:")) : all
  const pending = sample !== null ? [...eligible].sort(() => Math.random() - 0.5).slice(0, sample) : eligible

  run = {
    running: true,
    total: pending.length,
    done: 0,
    found: 0,
    missing: 0,
    failed: 0,
    spentMicro: 0,
    lastError: null,
    stopped: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  }
  const status = run
  const save = db.prepare(
    `INSERT INTO enrichments (key, state, title, company, seniority, location, linkedin, provider, cost_micro, error, enriched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET state = excluded.state, title = excluded.title, company = excluded.company,
       seniority = excluded.seniority, location = excluded.location, linkedin = excluded.linkedin, provider = excluded.provider,
       cost_micro = enrichments.cost_micro + excluded.cost_micro, error = excluded.error, enriched_at = excluded.enriched_at`,
  )
  const abort = new AbortController()

  void (async () => {
    const queue = [...pending]
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (let c = queue.shift(); c && !status.stopped; c = queue.shift()) {
          try {
            const r = await lookUp(c, abort.signal)
            const f = r.fields
            save.run(c.key, r.state, f?.title ?? "", f?.company ?? "", f?.seniority ?? "", f?.location ?? "", f?.linkedin ?? "", r.provider, r.costMicro, r.error ?? "", new Date().toISOString())
            status.spentMicro += r.costMicro
            if (r.state === "found") status.found++
            else if (r.state === "missing") status.missing++
            else {
              status.failed++
              status.lastError = r.error ?? null
            }
          } catch (err) {
            if (err instanceof StopRun) {
              status.stopped = err.message
              abort.abort()
            } else if (!status.stopped) {
              status.failed++
              status.lastError = err instanceof Error ? err.message : String(err)
            }
          } finally {
            if (!status.stopped) status.done++
          }
        }
      }),
    )
    status.running = false
    status.finishedAt = new Date().toISOString()
    console.log(
      `Enrichment: ${status.found} found, ${status.missing} not found, ${status.failed} failed of ${status.total}` +
        ` ($${(status.spentMicro / 1e6).toFixed(4)})${status.stopped ? `. Stopped: ${status.stopped}` : ""}.`,
    )
  })()

  return status
}

/** Delete enriched data: everyone's, or one person's (body.personId). */
export function deleteEnrichment(personId?: string) {
  if (run?.running) throw new HttpError(409, "Wait for the enrichment run to finish first.")
  if (!personId) {
    const { changes } = db.prepare("DELETE FROM enrichments").run()
    return { deleted: Number(changes) }
  }
  const person = db.prepare("SELECT linkedin FROM people WHERE id = ?").get(personId) as { linkedin: string } | undefined
  if (!person) throw new HttpError(404, "Person not found.")
  const keys = [
    ...(db.prepare("SELECT email FROM person_emails WHERE person_id = ?").all(personId) as { email: string }[]).map((r) => `e:${r.email}`),
    ...(person.linkedin ? [`l:${person.linkedin}`] : []),
  ]
  const del = db.prepare("DELETE FROM enrichments WHERE key = ?")
  let deleted = 0
  tx(() => {
    for (const k of keys) deleted += Number(del.run(k).changes)
  })
  return { deleted }
}

/** Enrichment by identity key, for listPeople. A found answer under any key wins. */
export function enrichmentsByKey() {
  const rows = db.prepare("SELECT * FROM enrichments").all() as {
    key: string
    state: EnrichState
    title: string
    company: string
    seniority: string
    location: string
    linkedin: string
    provider: string
    enriched_at: string
  }[]
  return new Map<string, Enrichment>(
    rows.map((r) => [
      r.key,
      {
        state: r.state,
        title: r.title,
        company: r.company,
        seniority: r.seniority,
        location: r.location,
        linkedin: r.linkedin,
        provider: r.provider,
        enrichedAt: r.enriched_at,
      },
    ]),
  )
}
