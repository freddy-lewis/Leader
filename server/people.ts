import { randomUUID } from "node:crypto"

import { db, tx } from "./db.ts"
import { KINDS, MIN_CONFIDENCE, normalise, personState } from "./classify.ts"

/**
 * The master list of people, rebuilt from every imported guest list.
 *
 * - The same person is recognised across lists by their LinkedIn profile or by
 *   any email they've used, so work and personal emails end up on one record.
 * - Repeated rows for one person in one list (several passes) become one
 *   registration with a pass count.
 * - Rows whose status says they didn't register (invited, declined, …) are skipped.
 * - Name, organisation and role come from the most recent event they registered for.
 *
 * People are derived data: rebuildPeople() recomputes everything, keeping each
 * person's id stable when their emails / LinkedIn match an existing record.
 */

// Answers that mean "not given" rather than a real value.
const PLACEHOLDERS = new Set(["na", "n/a", "n.a", "n.a.", "none", "nil", "null", "-", "--", ".", "not applicable"])

// Statuses that don't count as a registration (e.g. people invited from earlier lists).
const EXCLUDED_STATUSES = new Set(["invited", "declined", "rejected", "cancelled", "canceled", "not going"])

// Preferred status when one person has several rows in a list.
const STATUS_RANK = ["checked in", "approved", "confirmed", "accepted", "going", "registered", "waitlist", "waitlisted"]

const clean = (v: string | undefined) => {
  const s = (v ?? "").replace(/\s+/g, " ").trim()
  return PLACEHOLDERS.has(s.toLowerCase()) ? "" : s
}

// Placeholder handles people type instead of a real profile; they must never merge people.
const JUNK_SLUGS = new Set(["linkedin", "na", "no", "none", "nil", "null", "profile", "me", "in", "test", "xyz", "abc", "nothing", "notavailable"])

/** "https://in.linkedin.com/in/Jane-Doe-12/?trk=x" → "jane-doe-12" ("" for placeholders) */
export function linkedinSlug(value: string): string {
  const m = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(value)
  if (!m) return ""
  let slug: string
  try {
    slug = decodeURIComponent(m[1]).toLowerCase()
  } catch {
    slug = m[1].toLowerCase()
  }
  const letters = slug.replace(/[^a-z0-9]/g, "")
  return letters.length < 3 || JUNK_SLUGS.has(letters) ? "" : slug
}

interface ColumnMap {
  name: number
  firstName: number
  lastName: number
  email: number
  organisation: number
  role: number
  linkedin: number
  status: number
  engines: number
  experience: number
  roleArea: number
}

/** Work out which columns hold which fields from the header names. */
export function detectColumns(header: string[]): ColumnMap {
  const find = (...patterns: RegExp[]) => {
    for (const p of patterns) {
      const i = header.findIndex((h) => p.test(h.trim()))
      if (i !== -1) return i
    }
    return -1
  }
  return {
    name: find(/^(full[ _-]?)?name$/i, /^(guest|attendee|contact)[ _-]?name$/i),
    firstName: find(/^first[ _-]?name$/i, /^given[ _-]?name$/i),
    lastName: find(/^last[ _-]?name$/i, /^surname$/i, /^family[ _-]?name$/i),
    email: find(/^e-?mail( address| id)?$/i, /e-?mail/i),
    organisation: find(/compan(y|ies)(?!.*(website|linkedin|description))/i, /organi[sz]ation/i, /employer/i, /^org$/i, /institution|college|university/i),
    // "Which best describes your role?" is a role area (e.g. "Data Engineering"), not a job title.
    role: find(/job[ _-]?title/i, /designation/i, /^(?!.*best describes).*\brole\b/i, /position/i, /occupation/i, /^title$/i),
    linkedin: find(/^(what is your )?linked\s*in( profile| url)?\??$/i, /linked\s*in(?!.*compan)/i),
    status: find(/approval[ _-]?status/i, /^status$/i, /registration[ _-]?status/i),
    engines: find(/engines?\b/i, /warehouses?\b/i),
    experience: find(/how long.*(working|data)/i, /\byoe\b/i, /years? of experience/i, /\bexperience\b/i),
    roleArea: find(/best describes your role/i, /role (area|category|type)/i),
  }
}

// ---------- Union-find over identity keys (email / LinkedIn / name) ----------

class UnionFind {
  parent = new Map<string, string>()
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x)
    let root = x
    while (this.parent.get(root) !== root) root = this.parent.get(root)!
    while (this.parent.get(x) !== root) {
      const next = this.parent.get(x)!
      this.parent.set(x, root)
      x = next
    }
    return root
  }
  union(a: string, b: string) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(rb, ra)
  }
}

interface Entry {
  listId: string
  keys: string[]
  name: string
  email: string
  linkedin: string
  organisation: string
  role: string
  status: string
  engines: string[]
  experience: string
  roleArea: string
}

// Engine answers that say nothing about a specific engine.
const NON_ENGINES = new Set(["others", "other", "none", "no", "not applicable"])
const ENGINE_SPELLING: Record<string, string> = { bigquery: "BigQuery", "presto/trino": "Presto / Trino" }

/** "Databricks, Presto / Trino, Others" → ["Databricks", "Presto / Trino"] */
function parseEngines(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((v) => clean(v))
    .filter((v) => v && !NON_ENGINES.has(v.toLowerCase()))
    .map((v) => ENGINE_SPELLING[v.toLowerCase().replace(/\s+/g, "")] ?? v)
}

export function rebuildPeople() {
  // Oldest first, so later events overwrite name / organisation / role.
  // Undated events (e.g. "Miscellaneous") count as oldest; lists not linked to an
  // event count as of the day they were imported.
  const lists = db
    .prepare(
      `SELECT g.id, g.columns FROM guest_lists g LEFT JOIN events e ON e.id = g.event_id
       ORDER BY CASE WHEN g.event_id IS NULL THEN substr(g.created_at, 1, 10)
                     ELSE COALESCE(e.date, '0000-00-00') END, g.created_at`,
    )
    .all() as { id: string; columns: string }[]
  const guestRows = db.prepare(`SELECT "values" FROM guests WHERE list_id = ? ORDER BY position`)

  const entries: Entry[] = []
  const uf = new UnionFind()
  const excluded = new Set((db.prepare("SELECT key FROM excluded_people").all() as { key: string }[]).map((r) => r.key))

  for (const list of lists) {
    const c = detectColumns(JSON.parse(list.columns) as string[])
    for (const g of guestRows.all(list.id) as { values: string }[]) {
      const r = JSON.parse(g.values) as string[]
      const at = (i: number) => (i >= 0 ? clean(r[i]) : "")

      const status = at(c.status).toLowerCase() || "registered"
      if (EXCLUDED_STATUSES.has(status)) continue

      const name = at(c.name) || [at(c.firstName), at(c.lastName)].filter(Boolean).join(" ")
      const rawEmail = at(c.email)
      const email = rawEmail.includes("@") ? rawEmail.toLowerCase() : ""
      const linkedin = c.linkedin >= 0 ? linkedinSlug(r[c.linkedin] ?? "") : ""

      const keys = [email && `e:${email}`, linkedin && `l:${linkedin}`].filter(Boolean)
      if (keys.some((k) => excluded.has(k))) continue // removed from the master list
      if (!keys.length) {
        if (!name) continue
        keys.push(`n:${name.toLowerCase()}`) // last resort: match on name alone
      }
      keys.forEach((k) => uf.union(keys[0], k))
      entries.push({
        listId: list.id,
        keys,
        name,
        email: rawEmail.includes("@") ? rawEmail : "",
        linkedin,
        organisation: at(c.organisation),
        role: at(c.role),
        status,
        engines: parseEngines(c.engines >= 0 ? (r[c.engines] ?? "") : ""),
        experience: at(c.experience),
        roleArea: at(c.roleArea),
      })
    }
  }

  // Group entries into people.
  const groups = new Map<string, Entry[]>()
  for (const e of entries) {
    const root = uf.find(e.keys[0])
    const group = groups.get(root) ?? []
    group.push(e)
    groups.set(root, group)
  }

  // Reuse existing ids where possible so links to a person survive a rebuild.
  const oldByEmail = new Map(
    (db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[]).map((r) => [r.email, r.person_id]),
  )
  const oldPeople = db.prepare("SELECT id, linkedin, first_seen_at FROM people").all() as { id: string; linkedin: string; first_seen_at: string }[]
  const oldByLinkedin = new Map(oldPeople.filter((p) => p.linkedin).map((p) => [p.linkedin, p.id]))
  const oldFirstSeen = new Map(oldPeople.map((p) => [p.id, p.first_seen_at]))
  const usedIds = new Set<string>()
  const now = new Date().toISOString()

  const lastNonEmpty = (group: Entry[], field: "name" | "email" | "linkedin" | "organisation" | "role" | "experience" | "roleArea") => {
    for (let i = group.length - 1; i >= 0; i--) if (group[i][field]) return group[i][field]
    return ""
  }
  // Every engine they've mentioned across lists, keeping the first spelling seen.
  const engines = (group: Entry[]) => {
    const seen = new Map<string, string>()
    for (const e of group) for (const x of e.engines) if (!seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x)
    return [...seen.values()].sort((a, b) => a.localeCompare(b))
  }
  const rank = (s: string) => {
    const i = STATUS_RANK.indexOf(s)
    return i === -1 ? STATUS_RANK.length : i
  }

  tx(() => {
    db.exec("DELETE FROM registrations; DELETE FROM person_emails; DELETE FROM people;")
    const insertPerson = db.prepare(
      "INSERT INTO people (id, name, email, linkedin, organisation, role, engines, experience, role_area, first_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    const insertEmail = db.prepare("INSERT OR IGNORE INTO person_emails (email, person_id) VALUES (?, ?)")
    const insertRegistration = db.prepare(
      "INSERT INTO registrations (person_id, list_id, status, passes) VALUES (?, ?, ?, ?)",
    )

    for (const group of groups.values()) {
      const emails = [...new Set(group.map((e) => e.email.toLowerCase()).filter(Boolean))]
      const linkedin = lastNonEmpty(group, "linkedin")

      let id = [oldByLinkedin.get(linkedin), ...emails.map((e) => oldByEmail.get(e))].find(
        (candidate): candidate is string => !!candidate && !usedIds.has(candidate),
      )
      id ??= randomUUID()
      usedIds.add(id)

      insertPerson.run(
        id,
        lastNonEmpty(group, "name"),
        lastNonEmpty(group, "email"),
        linkedin,
        lastNonEmpty(group, "organisation"),
        lastNonEmpty(group, "role"),
        JSON.stringify(engines(group)),
        lastNonEmpty(group, "experience"),
        lastNonEmpty(group, "roleArea"),
        oldFirstSeen.get(id) ?? now,
      )
      for (const email of emails) insertEmail.run(email, id)

      const byList = new Map<string, { status: string; passes: number }>()
      for (const e of group) {
        const reg = byList.get(e.listId)
        if (!reg) byList.set(e.listId, { status: e.status, passes: 1 })
        else {
          reg.passes++
          if (rank(e.status) < rank(reg.status)) reg.status = e.status
        }
      }
      for (const [listId, reg] of byList) insertRegistration.run(id, listId, reg.status, reg.passes)
    }
  })

  return { people: groups.size, rows: entries.length }
}

// Bring the master list up to date on start-up (cheap: a few thousand rows).
const startup = rebuildPeople()
console.log(`People master list: ${startup.people} people from ${startup.rows} guest rows.`)

// ---------- Recycle bin ----------

/**
 * Move a person to the recycle bin. Their emails and LinkedIn profile are
 * excluded, so they stay off the master list after rebuilds and re-imports, and
 * a snapshot of their details is kept for the bin. Their rows in the stored
 * guest lists are untouched, so nothing is lost.
 */
export function removePerson(id: string) {
  const snapshot = listPeople().find((p) => p.id === id)
  if (!snapshot) return null
  const linkedin = (db.prepare("SELECT linkedin FROM people WHERE id = ?").get(id) as { linkedin: string }).linkedin
  const keys = [...snapshot.emails.map((e) => `e:${e}`), ...(linkedin ? [`l:${linkedin}`] : [])]
  const removedId = randomUUID()
  const now = new Date().toISOString()
  tx(() => {
    db.prepare("INSERT INTO removed_people (id, name, snapshot, removed_at) VALUES (?, ?, ?, ?)").run(
      removedId,
      snapshot.name,
      JSON.stringify(snapshot),
      now,
    )
    const insert = db.prepare(
      `INSERT INTO excluded_people (key, name, excluded_at, removed_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET removed_id = excluded.removed_id`,
    )
    keys.forEach((k) => insert.run(k, snapshot.name, now, removedId))
  })
  rebuildPeople()
  return { id: removedId, name: snapshot.name }
}

/** Everyone in the recycle bin, most recently removed first. */
export function listRemoved() {
  const rows = db.prepare("SELECT id, snapshot, removed_at FROM removed_people ORDER BY removed_at DESC").all() as {
    id: string
    snapshot: string
    removed_at: string
  }[]
  return rows.map((r) => ({ id: r.id, removedAt: r.removed_at, person: JSON.parse(r.snapshot) as ReturnType<typeof listPeople>[number] }))
}

/** Take a person out of the recycle bin and back onto the master list. */
export function restorePerson(removedId: string) {
  const { changes } = db.prepare("DELETE FROM removed_people WHERE id = ?").run(removedId)
  if (!changes) return false
  db.prepare("DELETE FROM excluded_people WHERE removed_id = ?").run(removedId) // in case foreign keys are off
  rebuildPeople()
  return true
}

/**
 * Permanently delete someone in the recycle bin: their saved details, their
 * excluded emails / LinkedIn, and every row for them in the stored guest lists.
 * This can't be undone. If a guest list that includes them is imported again,
 * they'll come back as a new person.
 */
export function purgeRemoved(removedId: string) {
  const removed = db.prepare("SELECT name FROM removed_people WHERE id = ?").get(removedId) as { name: string } | undefined
  if (!removed) return null
  const keys = new Set(
    (db.prepare("SELECT key FROM excluded_people WHERE removed_id = ?").all(removedId) as { key: string }[]).map((r) => r.key),
  )

  // Find their guest rows the same way rebuildPeople() recognises people.
  const matches: { listId: string; position: number }[] = []
  for (const list of db.prepare("SELECT id, columns FROM guest_lists").all() as { id: string; columns: string }[]) {
    const c = detectColumns(JSON.parse(list.columns) as string[])
    for (const g of db.prepare(`SELECT position, "values" FROM guests WHERE list_id = ?`).all(list.id) as {
      position: number
      values: string
    }[]) {
      const r = JSON.parse(g.values) as string[]
      const email = c.email >= 0 ? (r[c.email] ?? "").trim().toLowerCase() : ""
      const linkedin = c.linkedin >= 0 ? linkedinSlug(r[c.linkedin] ?? "") : ""
      if ((email && keys.has(`e:${email}`)) || (linkedin && keys.has(`l:${linkedin}`))) {
        matches.push({ listId: list.id, position: g.position })
      }
    }
  }

  tx(() => {
    const del = db.prepare("DELETE FROM guests WHERE list_id = ? AND position = ?")
    for (const m of matches) del.run(m.listId, m.position)
    for (const listId of new Set(matches.map((m) => m.listId))) {
      db.prepare("UPDATE guest_lists SET row_count = (SELECT COUNT(*) FROM guests WHERE list_id = ?) WHERE id = ?").run(listId, listId)
    }
    db.prepare("DELETE FROM excluded_people WHERE removed_id = ?").run(removedId)
    db.prepare("DELETE FROM removed_people WHERE id = ?").run(removedId)
  })
  rebuildPeople()
  return { name: removed.name, rowsDeleted: matches.length, lists: new Set(matches.map((m) => m.listId)).size }
}

// ---------- Per-person overrides ----------

/** Set (or clear, with null) a person's seniority by hand. Applies to this person only. */
export function setPersonSeniority(id: string, value: unknown) {
  const person = db.prepare("SELECT linkedin FROM people WHERE id = ?").get(id) as { linkedin: string } | undefined
  if (!person) return null
  if (value !== null && !(typeof value === "string" && value in KINDS.role.labels)) {
    throw new Error(`seniority must be null or one of: ${Object.keys(KINDS.role.labels).join(", ")}`)
  }
  const emails = (db.prepare("SELECT email FROM person_emails WHERE person_id = ?").all(id) as { email: string }[]).map((r) => r.email)
  const keys = [...emails.map((e) => `e:${e}`), ...(person.linkedin ? [`l:${person.linkedin}`] : [])]
  tx(() => {
    const del = db.prepare("DELETE FROM person_overrides WHERE key = ? AND field = 'seniority'")
    const ins = db.prepare("INSERT INTO person_overrides (key, field, value, updated_at) VALUES (?, 'seniority', ?, ?)")
    const now = new Date().toISOString()
    for (const k of keys) {
      del.run(k)
      if (value !== null) ins.run(k, value, now)
    }
  })
  return listPeople().find((p) => p.id === id) ?? null
}

// ---------- Read ----------

export function listPeople() {
  const people = db
    .prepare(
      "SELECT id, name, email, linkedin, organisation, role, engines, experience, role_area, first_seen_at FROM people ORDER BY name COLLATE NOCASE",
    )
    .all() as {
    id: string
    name: string
    email: string
    linkedin: string
    organisation: string
    role: string
    engines: string
    experience: string
    role_area: string
    first_seen_at: string
  }[]

  const emails = db.prepare("SELECT email, person_id FROM person_emails ORDER BY email").all() as { email: string; person_id: string }[]
  const regs = db
    .prepare(
      `SELECT r.person_id, r.status, r.passes, g.id AS list_id, g.file_name,
              e.id AS event_id, e.name AS event_name, e.date AS event_date
       FROM registrations r
       JOIN guest_lists g ON g.id = r.list_id
       LEFT JOIN events e ON e.id = g.event_id
       ORDER BY COALESCE(e.date, '0000-00-00'), g.created_at`,
    )
    .all() as {
    person_id: string
    status: string
    passes: number
    list_id: string
    file_name: string
    event_id: string | null
    event_name: string | null
    event_date: string | null
  }[]

  const emailsBy = new Map<string, string[]>()
  for (const e of emails) emailsBy.set(e.person_id, [...(emailsBy.get(e.person_id) ?? []), e.email])

  const regsBy = new Map<string, object[]>()
  for (const r of regs) {
    regsBy.set(r.person_id, [
      ...(regsBy.get(r.person_id) ?? []),
      {
        listId: r.list_id,
        fileName: r.file_name,
        eventId: r.event_id,
        eventName: r.event_name,
        eventDate: r.event_date,
        status: r.status,
        passes: r.passes,
      },
    ])
  }

  // Classified groups for each distinct role / organisation. Low-confidence answers count as "Unclear".
  const groups = { role: new Map<string, string>(), org: new Map<string, string>(), person: new Map<string, string>() }
  const personAnswers = new Map<string, { label: string; confidence: number }>()
  for (const c of db.prepare("SELECT kind, input, label, confidence, source FROM classifications").all() as {
    kind: "role" | "org" | "person"
    input: string
    label: string
    confidence: number | null
    source: string
  }[]) {
    if (c.kind === "person") personAnswers.set(c.input, { label: c.label, confidence: c.source === "manual" ? 1 : (c.confidence ?? 0) })
    else groups[c.kind]?.set(c.input, c.source === "manual" || (c.confidence ?? 0) >= MIN_CONFIDENCE ? c.label : "Unclear")
  }
  const groupOf = (kind: "role" | "org", value: string) => (value ? (groups[kind].get(normalise(value)) ?? null) : null)

  // Seniority set by hand for one person wins over the job-title classification.
  const overrides = new Map(
    (db.prepare("SELECT key, value FROM person_overrides WHERE field = 'seniority'").all() as { key: string; value: string }[]).map(
      (r) => [r.key, r.value],
    ),
  )
  const seniorityOverride = (p: { id: string; linkedin: string }) => {
    for (const k of [...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`), ...(p.linkedin ? [`l:${p.linkedin}`] : [])]) {
      const v = overrides.get(k)
      if (v) return v
    }
    return null
  }

  /**
   * Automatic seniority. The whole-person answer (title + years in data +
   * organisation + role area) wins when Jev is confident and places them in a
   * real group; otherwise the job-title-only answer is used. People with no job
   * title need a very confident whole-person answer, and stay "Not specified"
   * rather than "Unclear" when there isn't one.
   */
  const autoSeniority = (p: (typeof people)[number]) => {
    const whole = personAnswers.get(personState(p)?.input ?? "")
    const fromTitle = groupOf("role", p.role)
    const placed = whole && whole.label !== "Unclear"
    if (placed && whole.confidence >= (p.role ? MIN_CONFIDENCE : 0.8)) return whole.label
    return fromTitle
  }

  return people.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    emails: emailsBy.get(p.id) ?? [],
    linkedin: p.linkedin ? `https://www.linkedin.com/in/${p.linkedin}` : "",
    organisation: p.organisation,
    role: p.role,
    engines: JSON.parse(p.engines) as string[],
    experience: p.experience,
    roleArea: p.role_area,
    seniority: seniorityOverride(p) ?? autoSeniority(p),
    seniorityManual: seniorityOverride(p) !== null,
    orgType: groupOf("org", p.organisation),
    firstSeenAt: p.first_seen_at,
    registrations: regsBy.get(p.id) ?? [],
  }))
}
