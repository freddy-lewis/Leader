import { randomUUID } from "node:crypto"

import { db, tx } from "./db.ts"

/**
 * The master list of people, built from every imported guest list.
 * Rows are matched across files by email (or by name when there's no email).
 * When someone appears in several files, the most recently imported non-empty
 * organisation / role wins.
 */

// Answers that mean "not given" rather than a real organisation or role.
const PLACEHOLDERS = new Set(["na", "n/a", "n.a", "n.a.", "none", "nil", "null", "-", "--", ".", "not applicable"])

const clean = (v: string | undefined) => {
  const s = (v ?? "").replace(/\s+/g, " ").trim()
  return PLACEHOLDERS.has(s.toLowerCase()) ? "" : s
}

interface ColumnMap {
  name: number
  firstName: number
  lastName: number
  email: number
  organisation: number
  role: number
}

/** Work out which columns hold name, email, organisation and role from the header names. */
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
    email: find(/^e-?mail( address)?$/i, /e-?mail/i),
    organisation: find(/compan/i, /organi[sz]ation/i, /employer/i, /^org$/i, /institution|college|university/i),
    role: find(/job[ _-]?title/i, /designation/i, /\brole\b/i, /position/i, /occupation/i, /^title$/i),
  }
}

const insertPerson = db.prepare(`
  INSERT INTO people (id, identity, name, email, organisation, role, first_seen_at, updated_at)
  VALUES (:id, :identity, :name, :email, :organisation, :role, :now, :now)
  ON CONFLICT (identity) DO UPDATE SET
    name         = CASE WHEN excluded.name <> '' THEN excluded.name ELSE people.name END,
    email        = CASE WHEN excluded.email <> '' THEN excluded.email ELSE people.email END,
    organisation = CASE WHEN excluded.organisation <> '' THEN excluded.organisation ELSE people.organisation END,
    role         = CASE WHEN excluded.role <> '' THEN excluded.role ELSE people.role END,
    updated_at   = excluded.updated_at
  RETURNING id
`)
const insertAppearance = db.prepare(
  "INSERT OR IGNORE INTO person_appearances (person_id, list_id, position) VALUES (?, ?, ?)",
)

/** Add every person in a guest list to the master list. Call inside a transaction. */
export function ingestList(listId: string, header: string[], rows: string[][]) {
  const c = detectColumns(header)
  const now = new Date().toISOString()
  rows.forEach((r, position) => {
    const at = (i: number) => (i >= 0 ? clean(r[i]) : "")
    const name = at(c.name) || [at(c.firstName), at(c.lastName)].filter(Boolean).join(" ")
    const email = at(c.email)
    if (!name && !email) return
    const identity = email ? email.toLowerCase() : `name:${name.toLowerCase()}`
    const { id } = insertPerson.get({
      id: randomUUID(),
      identity,
      name,
      email,
      organisation: at(c.organisation),
      role: at(c.role),
      now,
    }) as { id: string }
    insertAppearance.run(id, listId, position)
  })
}

/** Remove people who no longer appear in any guest list. Call inside a transaction. */
export function removeOrphans() {
  db.exec("DELETE FROM people WHERE id NOT IN (SELECT person_id FROM person_appearances)")
}

/** Add any guest list that isn't in the master list yet (e.g. imported before it existed). */
function backfill() {
  const lists = db
    .prepare(
      `SELECT id, columns FROM guest_lists g
       WHERE row_count > 0 AND NOT EXISTS (SELECT 1 FROM person_appearances a WHERE a.list_id = g.id)
       ORDER BY created_at`,
    )
    .all() as {
    id: string
    columns: string
  }[]
  if (!lists.length) return
  const guests = db.prepare(`SELECT "values" FROM guests WHERE list_id = ? ORDER BY position`)
  tx(() => {
    for (const l of lists) {
      const rows = (guests.all(l.id) as { values: string }[]).map((g) => JSON.parse(g.values) as string[])
      ingestList(l.id, JSON.parse(l.columns) as string[], rows)
    }
  })
  console.log(`Added ${lists.length} guest list(s) to the people master list.`)
}
backfill()

// ---------- Read ----------

export function listPeople() {
  const people = db
    .prepare("SELECT id, name, email, organisation, role, first_seen_at FROM people ORDER BY name COLLATE NOCASE")
    .all() as { id: string; name: string; email: string; organisation: string; role: string; first_seen_at: string }[]

  const appearances = db
    .prepare(
      `SELECT DISTINCT a.person_id, g.id, g.file_name
       FROM person_appearances a JOIN guest_lists g ON g.id = a.list_id
       ORDER BY g.created_at`,
    )
    .all() as { person_id: string; id: string; file_name: string }[]

  const byPerson = new Map<string, { id: string; fileName: string }[]>()
  for (const a of appearances) {
    const list = byPerson.get(a.person_id) ?? []
    list.push({ id: a.id, fileName: a.file_name })
    byPerson.set(a.person_id, list)
  }

  return people.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    organisation: p.organisation,
    role: p.role,
    firstSeenAt: p.first_seen_at,
    lists: byPerson.get(p.id) ?? [],
  }))
}
