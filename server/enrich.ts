import { randomUUID } from "node:crypto"

import { HttpError } from "./api.ts"
import { classifyNewValues } from "./classify.ts"
import { dedupeNewOrganisations } from "./organisations.ts"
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
 *   they never overwrite. DELETE /api/enrichment moves them all to the recycle bin.
 * - Runs go on in the background and are saved in `enrichment_runs`, so one cut
 *   off by a restart carries on when Leader starts again.
 */

const TREG_URL = (process.env.TREG_URL ?? "https://treg.to").replace(/\/+$/, "")
const TOOL = "treg.people.enrich"
/** The most one lookup may cost, in dollars: treg tries providers cheapest first and stops before this. */
const MAX_COST = process.env.TREG_MAX_COST ?? "0.05"
const CONCURRENCY = 4
const LOOKUP_TIMEOUT_MS = 90_000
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

function candidates(opts: { ids?: string[]; retry: boolean; refresh: boolean; skipBinned?: boolean }) {
  const people = db.prepare("SELECT id, linkedin FROM people ORDER BY name COLLATE NOCASE").all() as { id: string; linkedin: string }[]
  const emailsBy = new Map<string, string[]>()
  for (const e of db.prepare("SELECT email, person_id FROM person_emails ORDER BY rowid").all() as { email: string; person_id: string }[])
    emailsBy.set(e.person_id, [...(emailsBy.get(e.person_id) ?? []), e.email])
  // Asked not to be contacted: never looked up either.
  const doNotContact = new Set((db.prepare("SELECT key FROM person_overrides WHERE field = 'doNotContact'").all() as { key: string }[]).map((r) => r.key))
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
  // Results in the recycle bin: skipped by bulk runs so they aren't paid for twice (restore them instead).
  const binned = new Set(
    (db.prepare("SELECT DISTINCT key FROM removed_enrichment_rows WHERE state != 'error'").all() as { key: string }[]).map((r) => r.key),
  )
  const wanted = opts.ids ? new Set(opts.ids) : null

  const pending: Candidate[] = []
  let optedOut = 0
  let noIdentity = 0
  let inRecycleBin = 0
  for (const p of people) {
    if (wanted && !wanted.has(p.id)) continue
    const keys = [...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`), ...(p.linkedin ? [`l:${p.linkedin}`] : [])]
    if (keys.some((k) => doNotContact.has(k) || tagsByKey.get(k)?.some((t) => t.toLowerCase() === OPT_OUT_TAG))) {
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
    if ((!wanted || opts.skipBinned) && !states.length && keys.some((k) => binned.has(k))) {
      inRecycleBin++
      continue
    }
    pending.push(c)
  }
  return { pending, optedOut, noIdentity, inRecycleBin }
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
  /** When it carried on after Leader restarted, if it did. */
  resumedAt: string | null
}

/** The run going now (or the last one since Leader started), with its row in enrichment_runs. */
let run: (RunStatus & { id: number }) | null = null
let abortRun: AbortController | null = null

interface RunRow {
  id: number
  queue: string
  total: number
  done: number
  found: number
  missing: number
  failed: number
  spent_micro: number
  last_error: string | null
  stopped: string | null
  started_at: string
  finished_at: string | null
}
const fromRow = (r: RunRow): RunStatus & { id: number } => ({
  id: r.id,
  running: false,
  total: r.total,
  done: r.done,
  found: r.found,
  missing: r.missing,
  failed: r.failed,
  spentMicro: r.spent_micro,
  lastError: r.last_error,
  stopped: r.stopped,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  resumedAt: null,
})
/** The last run, from the database: so "Last run" still shows after a restart. */
function lastRun() {
  const r = db.prepare("SELECT * FROM enrichment_runs ORDER BY id DESC LIMIT 1").get() as RunRow | undefined
  return r ? fromRow(r) : null
}

export const enrichmentConfigured = () => !!process.env.TREG_TOKEN

/** Counts for the organiser: how many people are enriched, missing, waiting, skipped. */
export function enrichmentStatus() {
  const counts = Object.fromEntries(
    (db.prepare("SELECT state, COUNT(*) AS n FROM enrichments GROUP BY state").all() as { state: EnrichState; n: number }[]).map((r) => [r.state, r.n]),
  ) as Partial<Record<EnrichState, number>>
  const { pending, optedOut, noIdentity, inRecycleBin } = candidates({ retry: false, refresh: false })
  // Lookups in the recycle bin were paid for too: they count in what's been spent and in the averages.
  const lookups = "(SELECT key, state, cost_micro FROM enrichments UNION ALL SELECT key, state, cost_micro FROM removed_enrichment_rows)"
  const { spent } = db.prepare(`SELECT COALESCE(SUM(cost_micro), 0) AS spent FROM ${lookups}`).get() as { spent: number }
  // What a lookup has actually cost so far, LinkedIn and email apart: email lookups go through
  // pricier providers and miss more often, and misses before a hit are billed too.
  const avg = (prefix: string) =>
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(cost_micro), 0) AS cost, COALESCE(SUM(state = 'found'), 0) AS found FROM ${lookups} WHERE key LIKE ? AND state != 'error'`,
      )
      .get(`${prefix}%`) as { n: number; cost: number; found: number }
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
    inRecycleBin,
    spentMicro: spent,
    // Pending lookups by identifier, and the average cost of each kind so far (null until 5 have been looked up).
    pendingLinkedin,
    pendingEmail: pending.length - pendingLinkedin,
    avgCostMicroLinkedin: byLinkedin.n >= 5 ? byLinkedin.cost / byLinkedin.n : null,
    avgCostMicroEmail: byEmail.n >= 5 ? byEmail.cost / byEmail.n : null,
    // Share of lookups that found someone, by identifier (null until 5 have been looked up).
    foundRateLinkedin: byLinkedin.n >= 5 ? Number(byLinkedin.found) / byLinkedin.n : null,
    foundRateEmail: byEmail.n >= 5 ? Number(byEmail.found) / byEmail.n : null,
    maxCostPerPerson: Number(MAX_COST),
    run: run ?? lastRun(),
  }
}

/**
 * After a guest list is imported: who on it has never been looked up, split by how they'd be
 * looked up (LinkedIn or email), with the costs and hit rates so far, so the organiser can
 * choose whether to look them up. Spends nothing. People tagged no-enrich, with results in the
 * recycle bin, or with no email or LinkedIn are left out.
 */
export function lookupOffer(listId: string) {
  const list = db.prepare("SELECT file_name FROM guest_lists WHERE id = ?").get(listId) as { file_name: string } | undefined
  if (!list) throw new HttpError(404, "Guest list not found.")
  const ids = (db.prepare("SELECT DISTINCT person_id FROM registrations WHERE list_id = ?").all(listId) as { person_id: string }[]).map((r) => r.person_id)
  const { pending, optedOut, inRecycleBin } = candidates({ ids, retry: false, refresh: false, skipBinned: true })
  const s = enrichmentStatus()
  return {
    listId,
    fileName: list.file_name,
    people: ids.length,
    configured: s.configured,
    running: !!s.run?.running,
    linkedinIds: pending.filter((c) => c.key.startsWith("l:")).map((c) => c.personId),
    emailIds: pending.filter((c) => c.key.startsWith("e:")).map((c) => c.personId),
    optedOut,
    inRecycleBin,
    avgCostMicroLinkedin: s.avgCostMicroLinkedin,
    avgCostMicroEmail: s.avgCostMicroEmail,
    foundRateLinkedin: s.foundRateLinkedin,
    foundRateEmail: s.foundRateEmail,
  }
}

/** Keys of people found before whose last lookup is at least `days` old. */
function staleKeys(days: number) {
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString()
  return new Set(
    (db.prepare("SELECT key FROM enrichments WHERE state = 'found' AND COALESCE(checked_at, enriched_at) < ?").all(cutoff) as { key: string }[]).map((r) => r.key),
  )
}

/** How old a lookup can get before Leader offers to refresh it. */
export const REFRESH_AFTER_DAYS = 30

/**
 * Should Leader offer a refresh? People found before whose last lookup is 30+ days old,
 * by LinkedIn and by email, with costs so far. Spends nothing. The organiser can put
 * the offer off ("refreshSnooze" setting, { until }).
 */
export function refreshOffer() {
  const s = enrichmentStatus()
  const { pending } = candidates({ retry: true, refresh: true })
  const stale = staleKeys(REFRESH_AFTER_DAYS)
  const due = pending.filter((c) => stale.has(c.key))
  const oldest = db.prepare("SELECT MIN(COALESCE(checked_at, enriched_at)) AS at FROM enrichments WHERE state = 'found'").get() as { at: string | null }
  const snooze = db.prepare("SELECT value FROM settings WHERE key = 'refreshSnooze'").get() as { value: string } | undefined
  return {
    configured: s.configured,
    running: !!s.run?.running,
    afterDays: REFRESH_AFTER_DAYS,
    linkedin: due.filter((c) => c.key.startsWith("l:")).length,
    email: due.filter((c) => c.key.startsWith("e:")).length,
    oldestCheck: oldest.at,
    snoozedUntil: snooze ? ((JSON.parse(snooze.value) as { until?: string }).until ?? null) : null,
    avgCostMicroLinkedin: s.avgCostMicroLinkedin,
    avgCostMicroEmail: s.avgCostMicroEmail,
    changesFound: (db.prepare("SELECT COUNT(*) AS n FROM enrichment_changes").get() as { n: number }).n,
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
      // A request treg never answers would otherwise hold up the run for good.
      signal: AbortSignal.any([signal, AbortSignal.timeout(LOOKUP_TIMEOUT_MS)]),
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
 * - `staleDays` (with `refresh`): only people found before whose last lookup is at least this many days old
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
  const staleDays = body.staleDays === undefined ? null : Number(body.staleDays)
  if (staleDays !== null && !(Number.isInteger(staleDays) && staleDays > 0)) throw new HttpError(400, "staleDays must be a whole number above 0.")
  const stale = staleDays === null ? null : staleKeys(staleDays)
  const eligible = (body.only === "linkedin" ? all.filter((c) => c.key.startsWith("l:")) : all).filter((c) => !stale || stale.has(c.key))
  const pending = sample !== null ? [...eligible].sort(() => Math.random() - 0.5).slice(0, sample) : eligible

  const startedAt = new Date().toISOString()
  const { lastInsertRowid } = db
    .prepare("INSERT INTO enrichment_runs (queue, total, started_at) VALUES (?, ?, ?)")
    .run(JSON.stringify(pending), pending.length, startedAt)
  run = { ...fromRow({ id: Number(lastInsertRowid), queue: "", total: pending.length, done: 0, found: 0, missing: 0, failed: 0, spent_micro: 0, last_error: null, stopped: null, started_at: startedAt, finished_at: null }), running: true }
  execute(run, pending)
  return run
}

/** Look up a queue of people, 4 at a time, saving results and the run's progress as it goes. */
function execute(status: RunStatus & { id: number }, pending: Candidate[]) {
  const save = db.prepare(
    `INSERT INTO enrichments (key, state, title, company, seniority, location, linkedin, provider, cost_micro, error, enriched_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET state = excluded.state, title = excluded.title, company = excluded.company,
       seniority = excluded.seniority, location = excluded.location, linkedin = excluded.linkedin, provider = excluded.provider,
       cost_micro = enrichments.cost_micro + excluded.cost_micro, error = excluded.error, enriched_at = excluded.enriched_at,
       checked_at = excluded.checked_at`,
  )
  const previous = db.prepare("SELECT state, title, company FROM enrichments WHERE key = ?")
  // A refresh that finds nothing (or fails) keeps the last answer: it only adds the cost and the check time.
  const keepPrevious = db.prepare("UPDATE enrichments SET cost_micro = cost_micro + ?, checked_at = ? WHERE key = ?")
  const logChange = db.prepare(
    "INSERT INTO enrichment_changes (key, old_title, old_company, new_title, new_company, detected_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase()
  /** Save a lookup's result, noting a job change when someone found before now has a different title or employer. */
  function record(key: string, r: Awaited<ReturnType<typeof lookUp>>) {
    const now = new Date().toISOString()
    const before = previous.get(key) as { state: EnrichState; title: string; company: string } | undefined
    if (before?.state === "found" && r.state !== "found") {
      keepPrevious.run(r.costMicro, now, key)
      return
    }
    const f = r.fields
    if (before?.state === "found" && f && (!same(before.title, f.title) || !same(before.company, f.company)))
      logChange.run(key, before.title, before.company, f.title, f.company, now)
    save.run(key, r.state, f?.title ?? "", f?.company ?? "", f?.seniority ?? "", f?.location ?? "", f?.linkedin ?? "", r.provider, r.costMicro, r.error ?? "", now, now)
  }
  const progress = db.prepare(
    "UPDATE enrichment_runs SET done = ?, found = ?, missing = ?, failed = ?, spent_micro = ?, last_error = ?, stopped = ? WHERE id = ?",
  )
  const saveProgress = () =>
    progress.run(status.done, status.found, status.missing, status.failed, status.spentMicro, status.lastError, status.stopped, status.id)
  const abort = new AbortController()
  abortRun = abort

  void (async () => {
    const queue = [...pending]
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (let c = queue.shift(); c && !status.stopped; c = queue.shift()) {
          try {
            const r = await lookUp(c, abort.signal)
            record(c.key, r)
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
              status.lastError = err instanceof Error && err.name === "TimeoutError" ? "treg didn’t answer in time" : err instanceof Error ? err.message : String(err)
            }
          } finally {
            if (!status.stopped) status.done++
            saveProgress()
          }
        }
      }),
    )
    status.running = false
    status.finishedAt = new Date().toISOString()
    saveProgress()
    db.prepare("UPDATE enrichment_runs SET finished_at = ? WHERE id = ?").run(status.finishedAt, status.id)
    if (abortRun === abort) abortRun = null
    // New current job titles feed seniority and role grouping (for kinds already classified).
    if (status.found) {
      classifyNewValues()
      dedupeNewOrganisations() // new employers may be spellings of companies already known
    }
    console.log(
      `Enrichment: ${status.found} found, ${status.missing} not found, ${status.failed} failed of ${status.total}` +
        ` ($${(status.spentMicro / 1e6).toFixed(4)})${status.stopped ? `. Stopped: ${status.stopped}` : ""}.`,
    )
  })()
}

/** Stop the run going now. What's been found is kept; the next run carries on from there. */
export function stopEnrichment() {
  if (!run?.running) throw new HttpError(409, "No enrichment run is going.")
  run.stopped = "You stopped it. Start again to carry on."
  abortRun?.abort()
  return run
}

/**
 * Carry on with a run that Leader's restart cut off (called once at startup).
 * Lookups made since the run started are done; the rest of its queue is looked up.
 */
export function resumeEnrichment() {
  const row = db.prepare("SELECT * FROM enrichment_runs WHERE finished_at IS NULL ORDER BY id DESC LIMIT 1").get() as RunRow | undefined
  if (!row) return
  const finish = (stopped: string | null) =>
    db.prepare("UPDATE enrichment_runs SET finished_at = ?, stopped = COALESCE(?, stopped) WHERE id = ?").run(new Date().toISOString(), stopped, row.id)
  if (row.stopped || !enrichmentConfigured()) return void finish(row.stopped ? null : "Enrichment is off: TREG_TOKEN is missing from .env.")
  const doneKeys = new Set(
    (db.prepare("SELECT key FROM enrichments WHERE enriched_at >= ?").all(row.started_at) as { key: string }[]).map((r) => r.key),
  )
  const rest = (JSON.parse(row.queue) as Candidate[]).filter((c) => !doneKeys.has(c.key))
  if (!rest.length) return void finish(null)
  run = { ...fromRow(row), running: true, done: row.total - rest.length, resumedAt: new Date().toISOString() }
  console.log(`Enrichment: carrying on with the ${rest.length} lookups left from the run started ${row.started_at}.`)
  execute(run, rest)
}

const ROW_COLUMNS = "key, state, title, company, seniority, location, linkedin, provider, cost_micro, error, enriched_at"

/**
 * Move enriched data to the recycle bin: everyone's, or one person's. Nothing is
 * lost; restoreEnrichments() puts it back and purgeEnrichments() deletes it for good.
 */
export function deleteEnrichment(personId?: string) {
  if (run?.running) throw new HttpError(409, "Wait for the enrichment run to finish first.")
  let keys: string[] | null = null
  let label = "All enriched data"
  if (personId) {
    const person = db.prepare("SELECT name, linkedin FROM people WHERE id = ?").get(personId) as { name: string; linkedin: string } | undefined
    if (!person) throw new HttpError(404, "Person not found.")
    keys = [
      ...(db.prepare("SELECT email FROM person_emails WHERE person_id = ?").all(personId) as { email: string }[]).map((r) => `e:${r.email}`),
      ...(person.linkedin ? [`l:${person.linkedin}`] : []),
    ]
    label = person.name || "One person"
  }
  const removedId = randomUUID()
  let deleted = 0
  tx(() => {
    const where = keys ? `WHERE key IN (${keys.map(() => "?").join(",") || "NULL"})` : ""
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM enrichments ${where}`).get(...(keys ?? [])) as { n: number }).n
    if (!n) return
    db.prepare("INSERT INTO removed_enrichments (id, label, removed_at) VALUES (?, ?, ?)").run(removedId, label, new Date().toISOString())
    db.prepare(`INSERT INTO removed_enrichment_rows (removed_id, ${ROW_COLUMNS}) SELECT ?, ${ROW_COLUMNS} FROM enrichments ${where}`).run(removedId, ...(keys ?? []))
    deleted = Number(db.prepare(`DELETE FROM enrichments ${where}`).run(...(keys ?? [])).changes)
  })
  return { deleted, removedId: deleted ? removedId : null }
}

/** Enriched data in the recycle bin, most recently removed first. */
export function listRemovedEnrichments() {
  return (
    db
      .prepare(
        `SELECT b.id, b.label, b.removed_at AS removedAt, COUNT(r.key) AS lookups,
           COALESCE(SUM(r.state = 'found'), 0) AS found, COALESCE(SUM(r.cost_micro), 0) AS costMicro
         FROM removed_enrichments b LEFT JOIN removed_enrichment_rows r ON r.removed_id = b.id
         GROUP BY b.id ORDER BY b.removed_at DESC`,
      )
      .all() as { id: string; label: string; removedAt: string; lookups: number; found: number; costMicro: number }[]
  ).map((r) => ({ ...r, lookups: Number(r.lookups), found: Number(r.found), costMicro: Number(r.costMicro) }))
}

/** Put enriched data back from the recycle bin. Anyone looked up again since keeps the newer answer. */
export function restoreEnrichments(removedId: string) {
  if (run?.running) throw new HttpError(409, "Wait for the enrichment run to finish first.")
  if (!db.prepare("SELECT 1 FROM removed_enrichments WHERE id = ?").get(removedId)) return null
  let restored = 0
  let total = 0
  tx(() => {
    total = (db.prepare("SELECT COUNT(*) AS n FROM removed_enrichment_rows WHERE removed_id = ?").get(removedId) as { n: number }).n
    restored = Number(
      db
        .prepare(`INSERT INTO enrichments (${ROW_COLUMNS}) SELECT ${ROW_COLUMNS} FROM removed_enrichment_rows WHERE removed_id = ? ORDER BY enriched_at DESC ON CONFLICT (key) DO NOTHING`)
        .run(removedId).changes,
    )
    purge(removedId)
  })
  return { restored, kept: total - restored }
}

/** Delete enriched data in the recycle bin for good. */
export function purgeEnrichments(removedId: string) {
  const row = db.prepare("SELECT label FROM removed_enrichments WHERE id = ?").get(removedId) as { label: string } | undefined
  if (!row) return null
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM removed_enrichment_rows WHERE removed_id = ?").get(removedId) as { n: number }
  tx(() => purge(removedId))
  return { label: row.label, deleted: n }
}

function purge(removedId: string) {
  db.prepare("DELETE FROM removed_enrichment_rows WHERE removed_id = ?").run(removedId) // in case foreign keys are off
  db.prepare("DELETE FROM removed_enrichments WHERE id = ?").run(removedId)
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
