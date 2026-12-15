import { HttpError } from "./api.ts"
import { db, tx } from "./db.ts"
import { identityKeys, listPeople, writeOverride } from "./people.ts"

/**
 * The sales pipeline, kept in Leader itself (no CRM): a stage, an owner and a
 * follow-up date per person and per account (company), with every change logged.
 */

export const STAGES = ["toContact", "contacted", "meeting", "opportunity", "won", "lost", "notNow"] as const
export type Stage = (typeof STAGES)[number]
const CLOSED: Stage[] = ["won", "lost", "notNow"]

/** Days until the next follow-up when a stage is set without a date. Closed stages have none. */
const FOLLOW_UP_DAYS: Record<Stage, number | null> = {
  toContact: 2,
  contacted: 7,
  meeting: 3,
  opportunity: 14,
  won: null,
  lost: null,
  notNow: null,
}

const MAX_OWNER = 60
const MAX_NOTE = 500
const DATE = /^\d{4}-\d{2}-\d{2}$/

export interface PipelineEntry {
  stage: Stage
  owner: string
  followUp: string | null
  updatedAt: string
}

export interface HistoryItem {
  stage: Stage | null
  owner: string
  followUp: string | null
  note: string
  at: string
}

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Work out the next entry from a request body and the current entry.
 * Body: { stage?: Stage | null, owner?: string, followUp?: "YYYY-MM-DD" | null, note?: string }.
 * stage null takes them out of the pipeline. A new stage with no followUp gets the default date.
 */
function next(current: PipelineEntry | null, body: Record<string, unknown>): { entry: PipelineEntry | null; note: string } {
  const { stage, owner, followUp, note } = body
  if (stage !== undefined && stage !== null && !(STAGES as readonly unknown[]).includes(stage))
    throw new HttpError(400, `stage must be null or one of: ${STAGES.join(", ")}`)
  if (owner !== undefined && typeof owner !== "string") throw new HttpError(400, "owner must be text.")
  if (followUp !== undefined && followUp !== null && !(typeof followUp === "string" && DATE.test(followUp)))
    throw new HttpError(400, "followUp must be a date (YYYY-MM-DD) or null.")
  if (note !== undefined && typeof note !== "string") throw new HttpError(400, "note must be text.")
  const n = typeof note === "string" ? note.trim().slice(0, MAX_NOTE) : ""

  if (stage === null) return { entry: null, note: n }
  const newStage = (stage as Stage | undefined) ?? current?.stage ?? "toContact"
  const stageChanged = newStage !== current?.stage
  const days = FOLLOW_UP_DAYS[newStage]
  const date =
    followUp !== undefined
      ? (followUp as string | null)
      : stageChanged
        ? days === null
          ? null
          : addDays(days)
        : (current?.followUp ?? null)
  return {
    entry: {
      stage: newStage,
      owner: typeof owner === "string" ? owner.trim().slice(0, MAX_OWNER) : (current?.owner ?? ""),
      followUp: CLOSED.includes(newStage) && followUp === undefined ? null : date,
      updatedAt: new Date().toISOString(),
    },
    note: n,
  }
}

const logChange = db.prepare("INSERT INTO pipeline_history (subject, stage, owner, follow_up, note, at) VALUES (?, ?, ?, ?, ?, ?)")
function log(subjects: string[], entry: PipelineEntry | null, note: string) {
  const at = entry?.updatedAt ?? new Date().toISOString()
  for (const s of subjects) logChange.run(s, entry?.stage ?? null, entry?.owner ?? "", entry?.followUp ?? null, note, at)
}

/** Stored entry under any of a person's keys (they're written under all of them). */
function personEntry(keys: string[]): PipelineEntry | null {
  for (const k of keys) {
    const row = db.prepare("SELECT value FROM person_overrides WHERE key = ? AND field = 'pipeline'").get(k) as { value: string } | undefined
    if (row) return JSON.parse(row.value) as PipelineEntry
  }
  return null
}

/** Set one person's stage / owner / follow-up. Returns the updated person. */
export function setPersonPipeline(id: string, body: Record<string, unknown>) {
  const keys = identityKeys(id)
  if (!keys) throw new HttpError(404, "Person not found.")
  if (!keys.length) throw new HttpError(400, "This person has no email or LinkedIn to keep their pipeline under.")
  const { entry, note } = next(personEntry(keys), body)
  tx(() => {
    writeOverride(keys, "pipeline", entry ? JSON.stringify(entry) : null)
    log(keys.slice(0, 1), entry, note)
  })
  return listPeople().find((p) => p.id === id) ?? null
}

/**
 * Add many people at once, e.g. every sales-ready lead: { ids, stage?, owner? }.
 * People already in the pipeline keep their stage unless one is given; owner is set when given.
 */
export function setPeoplePipeline(body: Record<string, unknown>) {
  const { ids } = body
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) throw new HttpError(400, "ids must be an array of person ids.")
  if (ids.length > 5000) throw new HttpError(400, "Too many people at once.")
  let changed = 0
  tx(() => {
    for (const id of ids as string[]) {
      const keys = identityKeys(id)
      if (!keys?.length) continue
      const current = personEntry(keys)
      const { entry, note } = next(current, current && body.stage === undefined ? { owner: body.owner } : body)
      if (current && entry && current.stage === entry.stage && current.owner === entry.owner) continue
      writeOverride(keys, "pipeline", entry ? JSON.stringify(entry) : null)
      log(keys.slice(0, 1), entry, note)
      changed++
    }
  })
  return { changed }
}

/** One person's pipeline history, newest first. */
export function personHistory(id: string): HistoryItem[] {
  const keys = identityKeys(id)
  if (!keys) throw new HttpError(404, "Person not found.")
  if (!keys.length) return []
  return (
    db
      .prepare(`SELECT stage, owner, follow_up, note, at FROM pipeline_history WHERE subject IN (${keys.map(() => "?").join(", ")}) ORDER BY at DESC, id DESC`)
      .all(...keys) as { stage: Stage | null; owner: string; follow_up: string | null; note: string; at: string }[]
  ).map((r) => ({ stage: r.stage, owner: r.owner, followUp: r.follow_up, note: r.note, at: r.at }))
}

// ---------- Accounts ----------

const accountKey = (company: string) => company.trim().toLowerCase()

/** Every account in the pipeline, with its history (newest first). */
export function listAccountPipeline() {
  const rows = db.prepare("SELECT key, company, stage, owner, follow_up, updated_at FROM account_pipeline").all() as {
    key: string
    company: string
    stage: Stage
    owner: string
    follow_up: string | null
    updated_at: string
  }[]
  const history = new Map<string, HistoryItem[]>()
  for (const h of db.prepare("SELECT subject, stage, owner, follow_up, note, at FROM pipeline_history WHERE subject LIKE 'a:%' ORDER BY at DESC, id DESC").all() as {
    subject: string
    stage: Stage | null
    owner: string
    follow_up: string | null
    note: string
    at: string
  }[]) {
    const k = h.subject.slice(2)
    history.set(k, [...(history.get(k) ?? []), { stage: h.stage, owner: h.owner, followUp: h.follow_up, note: h.note, at: h.at }])
  }
  return rows.map((r) => ({
    company: r.company,
    stage: r.stage,
    owner: r.owner,
    followUp: r.follow_up,
    updatedAt: r.updated_at,
    history: history.get(r.key) ?? [],
  }))
}

/** Set an account's stage / owner / follow-up: { company, stage?, owner?, followUp?, note? }. */
export function setAccountPipeline(body: Record<string, unknown>) {
  const { company } = body
  if (typeof company !== "string" || !company.trim()) throw new HttpError(400, "company is required.")
  const key = accountKey(company)
  const row = db.prepare("SELECT stage, owner, follow_up, updated_at FROM account_pipeline WHERE key = ?").get(key) as
    | { stage: Stage; owner: string; follow_up: string | null; updated_at: string }
    | undefined
  const current = row ? { stage: row.stage, owner: row.owner, followUp: row.follow_up, updatedAt: row.updated_at } : null
  const { entry, note } = next(current, body)
  tx(() => {
    if (entry)
      db.prepare(
        `INSERT INTO account_pipeline (key, company, stage, owner, follow_up, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET company = excluded.company, stage = excluded.stage, owner = excluded.owner,
           follow_up = excluded.follow_up, updated_at = excluded.updated_at`,
      ).run(key, company.trim(), entry.stage, entry.owner, entry.followUp, entry.updatedAt)
    else db.prepare("DELETE FROM account_pipeline WHERE key = ?").run(key)
    log([`a:${key}`], entry, note)
  })
  return listAccountPipeline().find((a) => accountKey(a.company) === key) ?? { company: company.trim(), stage: null, owner: "", followUp: null, updatedAt: null, history: [] }
}
