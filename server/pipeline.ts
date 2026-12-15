import { HttpError } from "./api.ts"
import { db, tx } from "./db.ts"
import { identityKeys, listPeople, writeOverride } from "./people.ts"
import { doNotContactIds } from "./privacy.ts"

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
const MAX_VALUE = 1e13
const DATE = /^\d{4}-\d{2}-\d{2}$/

export interface PipelineEntry {
  stage: Stage
  owner: string
  followUp: string | null
  /** What the deal is worth (organiser's currency), or null. */
  value: number | null
  updatedAt: string
}

export interface HistoryItem {
  stage: Stage | null
  owner: string
  followUp: string | null
  value: number | null
  note: string
  at: string
}

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Work out the next entry from a request body and the current entry.
 * Body: { stage?: Stage | null, owner?: string, followUp?: "YYYY-MM-DD" | null, value?: number | null, note?: string }.
 * stage null takes them out of the pipeline. A new stage with no followUp gets the default date.
 */
function next(current: PipelineEntry | null, body: Record<string, unknown>): { entry: PipelineEntry | null; note: string } {
  const { stage, owner, followUp, value, note } = body
  if (stage !== undefined && stage !== null && !(STAGES as readonly unknown[]).includes(stage))
    throw new HttpError(400, `stage must be null or one of: ${STAGES.join(", ")}`)
  if (owner !== undefined && typeof owner !== "string") throw new HttpError(400, "owner must be text.")
  if (followUp !== undefined && followUp !== null && !(typeof followUp === "string" && DATE.test(followUp)))
    throw new HttpError(400, "followUp must be a date (YYYY-MM-DD) or null.")
  if (note !== undefined && typeof note !== "string") throw new HttpError(400, "note must be text.")
  if (value !== undefined && value !== null && !(typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_VALUE))
    throw new HttpError(400, "value must be a number from 0 up, or null.")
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
      value: value !== undefined ? (value as number | null) : (current?.value ?? null),
      updatedAt: new Date().toISOString(),
    },
    note: n,
  }
}

const logChange = db.prepare("INSERT INTO pipeline_history (subject, stage, owner, follow_up, value, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
function log(subjects: string[], entry: PipelineEntry | null, note: string) {
  const at = entry?.updatedAt ?? new Date().toISOString()
  for (const s of subjects) logChange.run(s, entry?.stage ?? null, entry?.owner ?? "", entry?.followUp ?? null, entry?.value ?? null, note, at)
}

/** Stored entry under any of a person's keys (they're written under all of them). */
function personEntry(keys: string[]): PipelineEntry | null {
  for (const k of keys) {
    const row = db.prepare("SELECT value FROM person_overrides WHERE key = ? AND field = 'pipeline'").get(k) as { value: string } | undefined
    if (row) return { value: null, ...(JSON.parse(row.value) as Omit<PipelineEntry, "value">) } as PipelineEntry
  }
  return null
}

/** Set one person's stage / owner / follow-up. Returns the updated person. */
export function setPersonPipeline(id: string, body: Record<string, unknown>) {
  const keys = identityKeys(id)
  if (!keys) throw new HttpError(404, "Person not found.")
  if (!keys.length) throw new HttpError(400, "This person has no email or LinkedIn to keep their pipeline under.")
  if (body.stage !== null && doNotContactIds().has(id) && !personEntry(keys))
    throw new HttpError(400, "They asked not to be contacted, so they can’t be added to the pipeline.")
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
  const doNotContact = doNotContactIds()
  tx(() => {
    for (const id of ids as string[]) {
      if (doNotContact.has(id)) continue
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

type HistoryRow = { subject: string; stage: Stage | null; owner: string; follow_up: string | null; value: number | null; note: string; at: string }
const item = (r: HistoryRow): HistoryItem => ({ stage: r.stage, owner: r.owner, followUp: r.follow_up, value: r.value, note: r.note, at: r.at })
const HISTORY_COLUMNS = "subject, stage, owner, follow_up, value, note, at"

/** One person's pipeline history, newest first. */
export function personHistory(id: string): HistoryItem[] {
  const keys = identityKeys(id)
  if (!keys) throw new HttpError(404, "Person not found.")
  if (!keys.length) return []
  return (
    db
      .prepare(`SELECT ${HISTORY_COLUMNS} FROM pipeline_history WHERE subject IN (${keys.map(() => "?").join(", ")}) ORDER BY at DESC, id DESC`)
      .all(...keys) as HistoryRow[]
  ).map(item)
}

/**
 * Every pipeline change, oldest first, by person id and by account, for crediting events with
 * meetings and deals. A person's changes are found under any of their identity keys.
 */
export function allHistory() {
  const byKey = new Map<string, string>()
  for (const r of db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[]) byKey.set(`e:${r.email}`, r.person_id)
  for (const r of db.prepare("SELECT id, linkedin FROM people WHERE linkedin != ''").all() as { id: string; linkedin: string }[]) byKey.set(`l:${r.linkedin}`, r.id)
  const companies = new Map(
    (db.prepare("SELECT key, company FROM account_pipeline").all() as { key: string; company: string }[]).map((r) => [r.key, r.company]),
  )
  const people = new Map<string, HistoryItem[]>()
  const accounts = new Map<string, HistoryItem[]>()
  for (const r of db.prepare(`SELECT ${HISTORY_COLUMNS} FROM pipeline_history ORDER BY at, id`).all() as HistoryRow[]) {
    if (r.subject.startsWith("a:")) {
      const k = r.subject.slice(2)
      const company = companies.get(k) ?? k
      accounts.set(company, [...(accounts.get(company) ?? []), item(r)])
    } else {
      const id = byKey.get(r.subject)
      if (id) people.set(id, [...(people.get(id) ?? []), item(r)])
    }
  }
  return {
    people: [...people.entries()].map(([personId, history]) => ({ personId, history })),
    accounts: [...accounts.entries()].map(([company, history]) => ({ company, history })),
  }
}

// ---------- Accounts ----------

const accountKey = (company: string) => company.trim().toLowerCase()

/** Every account in the pipeline, with its history (newest first). */
export function listAccountPipeline() {
  const rows = db.prepare("SELECT key, company, stage, owner, follow_up, value, updated_at FROM account_pipeline").all() as {
    key: string
    company: string
    stage: Stage
    owner: string
    follow_up: string | null
    value: number | null
    updated_at: string
  }[]
  const history = new Map<string, HistoryItem[]>()
  for (const h of db.prepare(`SELECT ${HISTORY_COLUMNS} FROM pipeline_history WHERE subject LIKE 'a:%' ORDER BY at DESC, id DESC`).all() as HistoryRow[]) {
    const k = h.subject.slice(2)
    history.set(k, [...(history.get(k) ?? []), item(h)])
  }
  return rows.map((r) => ({
    company: r.company,
    stage: r.stage,
    owner: r.owner,
    followUp: r.follow_up,
    value: r.value,
    updatedAt: r.updated_at,
    history: history.get(r.key) ?? [],
  }))
}

/** Set an account's stage / owner / follow-up / value: { company, stage?, owner?, followUp?, value?, note? }. */
export function setAccountPipeline(body: Record<string, unknown>) {
  const { company } = body
  if (typeof company !== "string" || !company.trim()) throw new HttpError(400, "company is required.")
  const key = accountKey(company)
  const row = db.prepare("SELECT stage, owner, follow_up, value, updated_at FROM account_pipeline WHERE key = ?").get(key) as
    | { stage: Stage; owner: string; follow_up: string | null; value: number | null; updated_at: string }
    | undefined
  const current = row ? { stage: row.stage, owner: row.owner, followUp: row.follow_up, value: row.value, updatedAt: row.updated_at } : null
  const { entry, note } = next(current, body)
  tx(() => {
    if (entry)
      db.prepare(
        `INSERT INTO account_pipeline (key, company, stage, owner, follow_up, value, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET company = excluded.company, stage = excluded.stage, owner = excluded.owner,
           follow_up = excluded.follow_up, value = excluded.value, updated_at = excluded.updated_at`,
      ).run(key, company.trim(), entry.stage, entry.owner, entry.followUp, entry.value, entry.updatedAt)
    else db.prepare("DELETE FROM account_pipeline WHERE key = ?").run(key)
    log([`a:${key}`], entry, note)
  })
  return (
    listAccountPipeline().find((a) => accountKey(a.company) === key) ?? {
      company: company.trim(),
      stage: null,
      owner: "",
      followUp: null,
      value: null,
      updatedAt: null,
      history: [],
    }
  )
}
