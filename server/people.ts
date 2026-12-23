import { createHash, randomUUID } from "node:crypto"

import { db, tx } from "./db.ts"
import { KINDS, MIN_CONFIDENCE, normalise, personState } from "./classify.ts"
import { companyMatcher } from "./career-moves.ts"
import { companyNames } from "./organisations.ts"
import { enrichmentsByKey, type Enrichment } from "./enrich.ts"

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
  checkedIn: number
  ticket: number
  engines: number
  experience: number
  roleArea: number
  utmSource: number
  referrer: number
  leadSource: number
  referredBy: number
  attendedBefore: number
  rating: number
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
    // Luma's export: when the guest was checked in at the door (empty if not).
    checkedIn: find(/^checked[ _-]?in([ _-]?(at|time))?$/i, /^check[ _-]?in[ _-]?(at|time)$/i),
    // Luma's export: the link in the guest's QR code (https://luma.com/check-in/evt-…?pk=…).
    ticket: find(/^qr[ _-]?code([ _-]?url)?$/i),
    engines: find(/engines?\b/i, /warehouses?\b/i),
    experience: find(/how long.*(working|data)/i, /\byoe\b/i, /years? of experience/i, /\bexperience\b/i),
    roleArea: find(/best describes your role/i, /role (area|category|type)/i),
    // How they found the event: Luma's utm_source and referrer, or a sheet's "Lead source".
    utmSource: find(/^utm[ _-]?source$/i),
    referrer: find(/^referr?er$/i),
    leadSource: find(/^lead[ _-]?source$/i, /how did you (hear|find)/i),
    // Luma's referred_by: the email of the guest whose invite link they used.
    referredBy: find(/^referred[ _-]?by$/i),
    attendedBefore: find(/attended.*before/i),
    // Luma's post-event feedback (1–5).
    rating: find(/^survey[ _-]?response[ _-]?rating$/i, /^(feedback[ _-]?)?rating$/i),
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
  ticket: string
  engines: string[]
  experience: string
  roleArea: string
  source: string
  referredBy: string
  attendedBefore: "yes" | "no" | ""
  rating: number | null
}

// Tidy channel names so one source isn't counted under several spellings.
const CHANNELS: [RegExp, string][] = [
  [/^(g ?mail|e-?mail|mail|newsletter)$/i, "Email"],
  [/^(lu\.?ma|luma[ .-]?(feed|discover)?|luma\.com|notification)$/i, "Luma"],
  // Luma's referrer names its city and topic pages ("Bengaluru", "AI").
  [/^(bengaluru|bangalore|hyderabad|gurgaon|gurugram|delhi|new delhi|mumbai|pune|chennai|india|ai|tech|crypto|data)$/i, "Luma discover"],
  [/linked ?in|lnkd/i, "LinkedIn"],
  [/^(google|google\.com)$/i, "Google"],
  [/substack|sbstck/i, "Substack"],
  [/whats ?app/i, "WhatsApp"],
  [/meetup/i, "Meetup"],
  [/chatgpt|openai/i, "ChatGPT"],
  [/^(x|x\.com|twitter|t\.co)$/i, "X"],
  [/slack/i, "Slack"],
  [/telegram|^t\.me$/i, "Telegram"],
  [/instagram/i, "Instagram"],
  [/facebook|^fb$/i, "Facebook"],
]
export function channel(value: string) {
  const v = value.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "").trim()
  // A sheet's "Lead source: Event" says nothing about how they found it.
  if (!v || /^events?$/i.test(v)) return ""
  for (const [re, name] of CHANNELS) if (re.test(v)) return name
  return v
}

// Engine answers that say nothing about a specific engine.
const NON_ENGINES = new Set(["others", "other", "none", "no", "not applicable"])
const ENGINE_SPELLING: Record<string, string> = { bigquery: "BigQuery", "presto/trino": "Presto / Trino" }

/** A Luma QR link → its guest key (the pk parameter); anything else is kept as typed. */
export function ticketId(value: string) {
  const v = value.trim()
  if (!v) return ""
  const pk = /[?&]pk=([^&#\s]+)/.exec(v)
  return pk ? decodeURIComponent(pk[1]) : v
}

/** "Databricks, Presto / Trino, Others" → ["Databricks", "Presto / Trino"] */
function parseEngines(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((v) => clean(v))
    .filter((v) => v && !NON_ENGINES.has(v.toLowerCase()))
    .map((v) => ENGINE_SPELLING[v.toLowerCase().replace(/\s+/g, "")] ?? v)
}

/**
 * Read one guest list's rows into entries, the same way for imports and
 * previews. Rows whose status isn't a registration are skipped; rows for
 * people in the recycle bin are skipped and counted.
 */
function entriesFrom(listId: string, header: string[], rows: string[][], excluded: { has(key: string): boolean }) {
  const c = detectColumns(header)
  const entries: Entry[] = []
  let removed = 0
  for (const r of rows) {
    const at = (i: number) => (i >= 0 ? clean(r[i]) : "")

    const listed = at(c.status).toLowerCase() || "registered"
    if (EXCLUDED_STATUSES.has(listed)) continue
    // Checked in at the door (Luma's checked_in_at) beats any approval status.
    const status = at(c.checkedIn) ? "checked in" : listed

    const name = at(c.name) || [at(c.firstName), at(c.lastName)].filter(Boolean).join(" ")
    const rawEmail = at(c.email)
    const email = rawEmail.includes("@") ? rawEmail.toLowerCase() : ""
    const linkedin = c.linkedin >= 0 ? linkedinSlug(r[c.linkedin] ?? "") : ""

    const keys = [email && `e:${email}`, linkedin && `l:${linkedin}`].filter(Boolean)
    if (keys.some((k) => excluded.has(k))) {
      removed++ // removed from the master list
      continue
    }
    if (!keys.length) {
      if (!name) continue
      keys.push(`n:${name.toLowerCase()}`) // last resort: match on name alone
    }
    entries.push({
      listId,
      keys,
      name,
      email: rawEmail.includes("@") ? rawEmail : "",
      linkedin,
      organisation: at(c.organisation),
      role: at(c.role),
      status,
      ticket: ticketId(at(c.ticket)),
      engines: parseEngines(c.engines >= 0 ? (r[c.engines] ?? "") : ""),
      experience: at(c.experience),
      roleArea: at(c.roleArea),
      source: channel(at(c.utmSource) || at(c.referrer) || at(c.leadSource)),
      referredBy: at(c.referredBy).includes("@") ? at(c.referredBy).toLowerCase() : "",
      attendedBefore: /^y/i.test(at(c.attendedBefore)) ? "yes" : /^n/i.test(at(c.attendedBefore)) ? "no" : "",
      rating: /^[1-5]$/.test(at(c.rating)) ? Number(at(c.rating)) : null,
    })
  }
  return { entries, removed }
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
  const excluded = excludedKeys()

  for (const list of lists) {
    const rows = (guestRows.all(list.id) as { values: string }[]).map((g) => JSON.parse(g.values) as string[])
    for (const e of entriesFrom(list.id, JSON.parse(list.columns) as string[], rows, excluded).entries) {
      e.keys.forEach((k) => uf.union(e.keys[0], k))
      entries.push(e)
    }
  }

  // People confirmed by hand to be the same person. Only keys that are in use
  // are joined, so a link never brings back someone in the recycle bin.
  const inUse = new Set(entries.flatMap((e) => e.keys))
  for (const l of db.prepare("SELECT key_a, key_b FROM person_links").all() as { key_a: string; key_b: string }[])
    if (inUse.has(l.key_a) && inUse.has(l.key_b)) uf.union(l.key_a, l.key_b)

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
      `INSERT INTO registrations (person_id, list_id, status, passes, ticket, organisation, role, source, referred_by, attended_before, rating)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

      type Reg = Pick<Entry, "status" | "ticket" | "organisation" | "role" | "source" | "referredBy" | "attendedBefore" | "rating"> & { passes: number }
      const byList = new Map<string, Reg>()
      for (const e of group) {
        const reg = byList.get(e.listId)
        if (!reg)
          byList.set(e.listId, {
            status: e.status,
            passes: 1,
            ticket: e.ticket,
            organisation: e.organisation,
            role: e.role,
            source: e.source,
            referredBy: e.referredBy,
            attendedBefore: e.attendedBefore,
            rating: e.rating,
          })
        else {
          reg.source ||= e.source
          reg.referredBy ||= e.referredBy
          reg.attendedBefore ||= e.attendedBefore
          reg.rating ??= e.rating
          reg.passes++
          if (rank(e.status) < rank(reg.status)) reg.status = e.status
          reg.ticket ||= e.ticket
          // What they typed on this list (the last answer given, for several passes).
          reg.organisation = e.organisation || reg.organisation
          reg.role = e.role || reg.role
        }
      }
      for (const [listId, reg] of byList)
        insertRegistration.run(id, listId, reg.status, reg.passes, reg.ticket, reg.organisation, reg.role, reg.source, reg.referredBy, reg.attendedBefore, reg.rating)
    }
  })

  return { people: groups.size, rows: entries.length }
}

// Bring the master list up to date on start-up (cheap: a few thousand rows).
const startup = rebuildPeople()
console.log(`People master list: ${startup.people} people from ${startup.rows} guest rows.`)

// ---------- People kept off the master list ----------

/** One-way fingerprint of an identity key: lets an upload skip a forgotten person without keeping who they were. */
export const fingerprint = (key: string) => createHash("sha256").update(`leader-forgotten:${key}`).digest("hex")

/** Keys to skip on rebuilds and imports: people in the recycle bin, and anyone forgotten for good (by fingerprint). */
function excludedKeys() {
  const binned = new Set((db.prepare("SELECT key FROM excluded_people").all() as { key: string }[]).map((r) => r.key))
  const forgotten = new Set((db.prepare("SELECT fingerprint FROM forgotten").all() as { fingerprint: string }[]).map((r) => r.fingerprint))
  return { has: (key: string) => binned.has(key) || (forgotten.size > 0 && forgotten.has(fingerprint(key))) }
}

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

/** Record a privacy action. Never pass a name or email: the log is about what was done, not to whom. */
export function logPrivacy(kind: "export" | "forget" | "purge" | "strip" | "access", detail: string, count: number) {
  db.prepare("INSERT INTO privacy_log (kind, detail, count, at) VALUES (?, ?, ?, ?)").run(kind, detail.slice(0, 300), count, new Date().toISOString())
}

/** Stored guest rows belonging to these identity keys, found the same way rebuildPeople() recognises people. */
export function guestRowsFor(keys: Set<string>) {
  const matches: { listId: string; position: number }[] = []
  for (const list of db.prepare("SELECT id, columns FROM guest_lists").all() as { id: string; columns: string }[]) {
    const c = detectColumns(JSON.parse(list.columns) as string[])
    for (const g of db.prepare(`SELECT position, "values" FROM guests WHERE list_id = ?`).all(list.id) as { position: number; values: string }[]) {
      const r = JSON.parse(g.values) as string[]
      const email = c.email >= 0 ? (r[c.email] ?? "").trim().toLowerCase() : ""
      const linkedin = c.linkedin >= 0 ? linkedinSlug(r[c.linkedin] ?? "") : ""
      if ((email && keys.has(`e:${email}`)) || (linkedin && keys.has(`l:${linkedin}`))) matches.push({ listId: list.id, position: g.position })
    }
  }
  return matches
}

/**
 * Delete everything stored under these identity keys: their rows in the stored guest lists,
 * values set by hand (tags, notes, seniority, pipeline), invites, RSVPs, emails, check-ins,
 * lookups (and binned lookups), job changes, pipeline history, same-person links and recycle
 * bin entries. Can't be undone. Call inside a transaction; rebuild people afterwards.
 */
function eraseKeys(keys: Set<string>, personId?: string) {
  const matches = guestRowsFor(keys)
  const del = db.prepare("DELETE FROM guests WHERE list_id = ? AND position = ?")
  for (const m of matches) del.run(m.listId, m.position)
  for (const listId of new Set(matches.map((m) => m.listId)))
    db.prepare("UPDATE guest_lists SET row_count = (SELECT COUNT(*) FROM guests WHERE list_id = ?) WHERE id = ?").run(listId, listId)

  const emails = [...keys].filter((k) => k.startsWith("e:")).map((k) => k.slice(2))
  const all = [...keys, ...(personId ? [`p:${personId}`] : [])]
  const byKey = (sql: string) => {
    const st = db.prepare(sql)
    for (const k of all) st.run(k)
  }
  byKey("DELETE FROM person_overrides WHERE key = ?")
  byKey("DELETE FROM event_invites WHERE key = ?")
  byKey("DELETE FROM event_rsvps WHERE key = ?")
  byKey("DELETE FROM checkins WHERE key = ?")
  byKey("DELETE FROM enrichments WHERE key = ?")
  byKey("DELETE FROM enrichment_changes WHERE key = ?")
  byKey("DELETE FROM removed_enrichment_rows WHERE key = ?")
  byKey("DELETE FROM pipeline_history WHERE subject = ?")
  byKey("DELETE FROM person_links WHERE key_a = ?1 OR key_b = ?1")
  byKey("DELETE FROM email_messages WHERE key = ?")
  const mail = db.prepare("DELETE FROM email_messages WHERE lower(email) = ?")
  for (const e of emails) mail.run(e)
  // Their recycle bin entries, if any.
  const binned = new Set<string>()
  const findBin = db.prepare("SELECT removed_id FROM excluded_people WHERE key = ? AND removed_id IS NOT NULL")
  for (const k of keys) for (const r of findBin.all(k) as { removed_id: string }[]) binned.add(r.removed_id)
  byKey("DELETE FROM excluded_people WHERE key = ?")
  for (const id of binned) db.prepare("DELETE FROM removed_people WHERE id = ?").run(id)
  return { rowsDeleted: matches.length, lists: new Set(matches.map((m) => m.listId)).size }
}

/**
 * Permanently delete someone in the recycle bin: their saved details, their excluded
 * emails / LinkedIn, their rows in the stored guest lists and everything else kept
 * under their keys. Can't be undone. If a list that includes them is imported again,
 * they come back as a new person (use forgetPerson to keep them out).
 */
export function purgeRemoved(removedId: string) {
  const removed = db.prepare("SELECT name FROM removed_people WHERE id = ?").get(removedId) as { name: string } | undefined
  if (!removed) return null
  const keys = new Set((db.prepare("SELECT key FROM excluded_people WHERE removed_id = ?").all(removedId) as { key: string }[]).map((r) => r.key))
  const result = tx(() => {
    const r = eraseKeys(keys)
    db.prepare("DELETE FROM removed_people WHERE id = ?").run(removedId)
    logPrivacy("purge", "Deleted forever from the recycle bin", 1)
    return r
  })
  rebuildPeople()
  return { name: removed.name, ...result }
}

/**
 * Forget a person for good (a deletion request): everything about them is deleted, and only a
 * one-way fingerprint of each email and LinkedIn is kept, so re-uploaded lists skip them.
 */
export function forgetPerson(id: string) {
  const keys = identityKeys(id)
  if (!keys) return null
  const name = (db.prepare("SELECT name FROM people WHERE id = ?").get(id) as { name: string }).name
  const result = tx(() => {
    const ins = db.prepare("INSERT OR IGNORE INTO forgotten (fingerprint, forgotten_at) VALUES (?, ?)")
    const now = new Date().toISOString()
    for (const k of keys) ins.run(fingerprint(k), now)
    const r = eraseKeys(new Set(keys), id)
    logPrivacy("forget", `${r.rowsDeleted} guest ${r.rowsDeleted === 1 ? "row" : "rows"} in ${r.lists} ${r.lists === 1 ? "list" : "lists"}`, 1)
    return r
  })
  rebuildPeople()
  return { name, ...result }
}

// ---------- Event invites ----------

/** Identity keys of everyone on the master list, by person id. */
export function keysByPerson() {
  const keys = new Map<string, string[]>()
  const add = (id: string, k: string) => keys.set(id, [...(keys.get(id) ?? []), k])
  for (const r of db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[])
    add(r.person_id, `e:${r.email}`)
  for (const r of db.prepare("SELECT id, linkedin FROM people WHERE linkedin != ''").all() as { id: string; linkedin: string }[])
    add(r.id, `l:${r.linkedin}`)
  return keys
}

/** Ids of the people invited to each event (or one event), resolved from stored keys. */
export function invitedIds(eventId?: string) {
  const rows = (
    eventId
      ? db.prepare("SELECT event_id, key FROM event_invites WHERE event_id = ?").all(eventId)
      : db.prepare("SELECT event_id, key FROM event_invites").all()
  ) as { event_id: string; key: string }[]
  const byEvent = new Map<string, Set<string>>()
  for (const r of rows) byEvent.set(r.event_id, (byEvent.get(r.event_id) ?? new Set()).add(r.key))
  const result = new Map<string, string[]>()
  if (!byEvent.size) return result
  for (const [personId, keys] of keysByPerson())
    for (const [ev, invited] of byEvent)
      if (keys.some((k) => invited.has(k))) result.set(ev, [...(result.get(ev) ?? []), personId])
  return result
}

/** Replace an event's invite list with these people. Unknown ids are ignored. */
export function setInvites(eventId: string, personIds: unknown) {
  if (!Array.isArray(personIds) || !personIds.every((id) => typeof id === "string")) {
    throw new Error("guestIds must be an array of person ids.")
  }
  const keys = keysByPerson()
  const now = new Date().toISOString()
  tx(() => {
    db.prepare("DELETE FROM event_invites WHERE event_id = ?").run(eventId)
    const ins = db.prepare("INSERT OR IGNORE INTO event_invites (event_id, key, added_at) VALUES (?, ?, ?)")
    for (const id of new Set(personIds as string[])) for (const k of keys.get(id) ?? []) ins.run(eventId, k, now)
  })
  return invitedIds(eventId).get(eventId) ?? []
}

// ---------- Import review ----------

/** "Shubham Satish Baldava" → "shubham baldava": first and last word, for spotting possible duplicates. */
export function nameKey(name: string) {
  const words = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  return words.length < 2 ? "" : `${words[0]} ${words[words.length - 1]}`
}

const sameText = (a: string, b: string) =>
  a.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim() === b.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim()

type Listed = ReturnType<typeof listPeople>[number]
const brief = (p: Listed) => ({
  id: p.id,
  name: p.name,
  emails: p.emails,
  linkedin: p.linkedin,
  organisation: p.organisation,
  role: p.role,
  events: new Set(p.registrations.map((r) => r.eventId ?? r.listId)).size,
  lastEvent: p.registrations.at(-1)?.eventName ?? p.registrations.at(-1)?.fileName ?? null,
})

/**
 * What importing a guest list would do to the master list, without saving
 * anything: who is already on it (matched by email or LinkedIn), who is new,
 * who has the same name as someone already there but a different email
 * (a possible duplicate), and whose organisation or job title would change.
 *
 * eventDate is the date of the event the list belongs to (null if undated,
 * undefined if the list won't be linked to an event, which counts as today).
 * Changes are only reported when this event is the person's latest, since
 * details come from each person's most recent event.
 */
export function previewImport(header: string[], rows: string[][], eventDate: string | null | undefined) {
  const { entries, removed } = entriesFrom("new", header, rows, excludedKeys())

  // Rows for one person (several passes, or work + personal email) become one group.
  const uf = new UnionFind()
  for (const e of entries) e.keys.forEach((k) => uf.union(e.keys[0], k))
  const groups = new Map<string, Entry[]>()
  for (const e of entries) groups.set(uf.find(e.keys[0]), [...(groups.get(uf.find(e.keys[0])) ?? []), e])

  const people = listPeople()
  const byId = new Map(people.map((p) => [p.id, p]))
  const personByKey = new Map<string, string>()
  for (const [id, keys] of keysByPerson()) for (const k of keys) personByKey.set(k, id)
  for (const p of people) if (!p.emails.length && !p.linkedin) personByKey.set(`n:${p.name.toLowerCase()}`, p.id)
  const byName = new Map<string, Listed[]>()
  for (const p of people) {
    const k = nameKey(p.name)
    if (k) byName.set(k, [...(byName.get(k) ?? []), p])
  }

  const thisDate = eventDate === undefined ? new Date().toISOString().slice(0, 10) : (eventDate ?? "0000-00-00")
  const latest = (p: Listed) => p.registrations.reduce((d, r) => (r.eventDate && r.eventDate > d ? r.eventDate : d), "0000-00-00")
  const last = (g: Entry[], f: "name" | "email" | "linkedin" | "organisation" | "role") => {
    for (let i = g.length - 1; i >= 0; i--) if (g[i][f]) return g[i][f]
    return ""
  }

  let matched = 0
  let merging = 0
  let fresh = 0
  const possible: object[] = []
  const changes: object[] = []

  for (const g of groups.values()) {
    const keys = [...new Set(g.flatMap((e) => e.keys))]
    const ids = [...new Set(keys.map((k) => personByKey.get(k)).filter((id): id is string => !!id))]
    const incoming = {
      name: last(g, "name"),
      email: last(g, "email"),
      linkedin: last(g, "linkedin") ? `https://www.linkedin.com/in/${last(g, "linkedin")}` : "",
      organisation: last(g, "organisation"),
      role: last(g, "role"),
    }
    if (ids.length) {
      matched++
      if (ids.length > 1) merging++
      const p = byId.get(ids[0])!
      if (thisDate >= latest(p)) {
        // Compared with what they typed before (not their enriched current job, which an import never changes).
        for (const field of ["organisation", "role"] as const) {
          const next = incoming[field]
          const before = field === "organisation" ? p.registeredOrganisation : p.registeredRole
          if (next && before && !sameText(next, before)) {
            changes.push({ personId: p.id, name: p.name || incoming.name, field, current: before, incoming: next })
          }
        }
      }
      continue
    }
    const candidates = byName.get(nameKey(incoming.name)) ?? []
    if (candidates.length) possible.push({ key: keys[0], incoming, candidates: candidates.slice(0, 5).map(brief) })
    else fresh++
  }

  return { rows: rows.length, people: groups.size, matched, merging, new: fresh, removed, possible, changes }
}

/**
 * Apply the decisions made in an import review, before the list is saved:
 * - merges: a new person (by one of their identity keys) is the same as an existing person;
 * - keep: keep an existing person's current organisation or job title;
 * - accept: use the new answer (clears an earlier "keep").
 */
export function applyReview(review: unknown) {
  if (review === undefined || review === null) return
  const r = review as { merges?: unknown; keep?: unknown; accept?: unknown }
  const pairs = (v: unknown, a: string, b: string) => {
    if (v === undefined) return []
    if (!Array.isArray(v) || !v.every((x) => x && typeof x[a] === "string" && typeof x[b] === "string")) {
      throw new Error(`review.${a === "key" ? "merges" : "keep/accept"} is malformed.`)
    }
    return v as Record<string, string>[]
  }
  const merges = pairs(r.merges, "key", "personId")
  const keep = pairs(r.keep, "personId", "field")
  const accept = pairs(r.accept, "personId", "field")
  for (const x of [...keep, ...accept]) if (x.field !== "organisation" && x.field !== "role") throw new Error("field must be organisation or role.")

  const keys = keysByPerson()
  const current = new Map(listPeople().map((p) => [p.id, p]))
  const now = new Date().toISOString()
  tx(() => {
    const link = db.prepare("INSERT OR IGNORE INTO person_links (key_a, key_b, created_at) VALUES (?, ?, ?)")
    for (const m of merges) {
      const target = keys.get(m.personId)?.[0]
      if (target && m.key !== target) link.run(m.key, target, now)
    }
    const del = db.prepare("DELETE FROM person_overrides WHERE key = ? AND field = ?")
    const ins = db.prepare("INSERT INTO person_overrides (key, field, value, updated_at) VALUES (?, ?, ?, ?)")
    for (const k of keep) {
      const person = current.get(k.personId)
      const value = k.field === "organisation" ? person?.registeredOrganisation : person?.registeredRole
      if (!value) continue
      for (const key of keys.get(k.personId) ?? []) {
        del.run(key, k.field)
        ins.run(key, k.field, value, now)
      }
    }
    for (const a of accept) for (const key of keys.get(a.personId) ?? []) del.run(key, a.field)
  })
}

// ---------- Per-person overrides ----------

/** A person's pipeline entry as stored (JSON in person_overrides), or null. */
type StoredPipeline = { stage: string; owner: string; followUp: string | null; value: number | null; updatedAt: string }
function parsePipeline(v: string | null): StoredPipeline | null {
  if (!v) return null
  try {
    return { value: null, ...(JSON.parse(v) as Omit<StoredPipeline, "value">) } as StoredPipeline
  } catch {
    return null
  }
}

/** Fields that can be set by hand for one person, and the classification whose groups they take. */
const PERSON_GROUPS = { seniority: "role", roleGroup: "roleGroup" } as const
export type PersonGroupField = keyof typeof PERSON_GROUPS
export const isPersonGroupField = (f: string): f is PersonGroupField => f in PERSON_GROUPS

/** Set (or clear, with null) a person's seniority or role by hand. Applies to this person only. */
export function setPersonGroup(id: string, field: PersonGroupField, value: unknown) {
  const labels = KINDS[PERSON_GROUPS[field]].labels
  if (value !== null && !(typeof value === "string" && value in labels)) {
    throw new Error(`${field} must be null or one of: ${Object.keys(labels).join(", ")}`)
  }
  return setOverride(id, field, value)
}

/** Speaker scouting: where things stand with asking someone to speak. */
export const SPEAKER_STATUSES = ["asked", "yes", "no", "notFit"] as const
const SPEAKER_FIELDS = ["speakerStatus", "speakerNote"] as const
export type SpeakerField = (typeof SPEAKER_FIELDS)[number]
export const isSpeakerField = (f: string): f is SpeakerField => (SPEAKER_FIELDS as readonly string[]).includes(f)
const MAX_NOTE = 500

/** Set (or clear, with null or "") a person's speaker status or note. */
export function setSpeaker(id: string, field: SpeakerField, value: unknown) {
  if (field === "speakerStatus" && value !== null && !(SPEAKER_STATUSES as readonly unknown[]).includes(value)) {
    throw new Error(`speakerStatus must be null or one of: ${SPEAKER_STATUSES.join(", ")}`)
  }
  if (field === "speakerNote" && value !== null && typeof value !== "string") throw new Error("speakerNote must be text.")
  const v = typeof value === "string" ? value.trim().slice(0, MAX_NOTE) : null
  return setOverride(id, field, v || null)
}

/** Notes and tags: the organiser's own labels for a person. */
const MAX_TAG = 40
const MAX_TAGS = 20
const MAX_PERSON_NOTE = 2000
const PERSON_LABEL_FIELDS = ["tags", "note", "doNotContact"] as const
export type PersonLabelField = (typeof PERSON_LABEL_FIELDS)[number]
export const isPersonLabelField = (f: string): f is PersonLabelField => (PERSON_LABEL_FIELDS as readonly string[]).includes(f)

/** Tags from a request: trimmed, spaces collapsed, de-duplicated ignoring case, first spelling kept. */
export function parseTags(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((t) => typeof t === "string")) throw new Error("tags must be an array of text.")
  const seen = new Map<string, string>()
  for (const raw of v as string[]) {
    const t = raw.replace(/\s+/g, " ").trim()
    if (!t) continue
    if (t.length > MAX_TAG) throw new Error(`Tags can be at most ${MAX_TAG} characters.`)
    if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t)
  }
  if (seen.size > MAX_TAGS) throw new Error(`A person can have at most ${MAX_TAGS} tags.`)
  return [...seen.values()]
}

/** Set a person's tags ({ tags: [] } clears them) or note ("" or null clears it). */
export function setPersonLabel(id: string, field: PersonLabelField, value: unknown) {
  if (field === "doNotContact") {
    if (typeof value !== "boolean") throw new Error("doNotContact must be true or false.")
    return setOverride(id, "doNotContact", value ? "1" : null)
  }
  if (field === "tags") {
    const tags = parseTags(value ?? [])
    return setOverride(id, "tags", tags.length ? JSON.stringify(tags) : null)
  }
  if (value !== null && typeof value !== "string") throw new Error("note must be text.")
  const note = typeof value === "string" ? value.trim().slice(0, MAX_PERSON_NOTE) : ""
  return setOverride(id, "note", note || null)
}

/**
 * Add and remove tags for many people at once (e.g. everyone in a filtered list).
 * Body: { ids, add?: string[], remove?: string[] }. Returns how many people changed.
 */
export function tagPeople(body: Record<string, unknown>) {
  const ids = body.ids
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) throw new Error("ids must be an array of person ids.")
  const add = parseTags(body.add ?? [])
  const remove = new Set(parseTags(body.remove ?? []).map((t) => t.toLowerCase()))
  if (!add.length && !remove.size) throw new Error("Nothing to add or remove.")
  const current = new Map(listPeople().map((p) => [p.id, p.tags]))
  let changed = 0
  tx(() => {
    for (const id of ids as string[]) {
      const before = current.get(id)
      if (!before) continue
      const kept = before.filter((t) => !remove.has(t.toLowerCase()))
      const next = [...kept, ...add.filter((t) => !kept.some((k) => k.toLowerCase() === t.toLowerCase()))]
      if (next.length > MAX_TAGS) throw new Error(`A person can have at most ${MAX_TAGS} tags.`)
      if (next.length === before.length && next.every((t, i) => t === before[i])) continue
      writeOverride(identityKeys(id)!, "tags", next.length ? JSON.stringify(next) : null)
      changed++
    }
  })
  return { changed }
}

/** Every identity key of one person (e:<email>, l:<linkedin>); null if there's no such person. */
export function identityKeys(id: string) {
  const person = db.prepare("SELECT linkedin FROM people WHERE id = ?").get(id) as { linkedin: string } | undefined
  if (!person) return null
  const emails = (db.prepare("SELECT email FROM person_emails WHERE person_id = ?").all(id) as { email: string }[]).map((r) => r.email)
  return [...emails.map((e) => `e:${e}`), ...(person.linkedin ? [`l:${person.linkedin}`] : [])]
}

/** Replace one field under the given identity keys (null clears it). Call inside a transaction for many people. */
export function writeOverride(keys: string[], field: string, value: string | null) {
  const del = db.prepare("DELETE FROM person_overrides WHERE key = ? AND field = ?")
  const ins = db.prepare("INSERT INTO person_overrides (key, field, value, updated_at) VALUES (?, ?, ?, ?)")
  const now = new Date().toISOString()
  for (const k of keys) {
    del.run(k, field)
    if (value !== null) ins.run(k, field, value, now)
  }
}

/** Store a value set by hand under every identity key of one person (null clears it). */
function setOverride(id: string, field: string, value: unknown) {
  const keys = identityKeys(id)
  if (!keys) return null
  tx(() => writeOverride(keys, field, value as string | null))
  return listPeople().find((p) => p.id === id) ?? null
}

// ---------- Check-in ----------

/** The keys a person's check-ins are stored under: every email and LinkedIn, or their id if they have neither. */
function checkinKeys(personId: string, emails: string[], linkedin: string) {
  const keys = [...emails.map((e) => `e:${e}`), ...(linkedin ? [`l:${linkedin}`] : [])]
  return keys.length ? keys : [`p:${personId}`]
}

/** A person's check-in keys, or null if there's no such person. */
function keysOf(personId: string) {
  const person = db.prepare("SELECT linkedin FROM people WHERE id = ?").get(personId) as { linkedin: string } | undefined
  if (!person) return null
  const emails = (db.prepare("SELECT email FROM person_emails WHERE person_id = ?").all(personId) as { email: string }[]).map((r) => r.email)
  return checkinKeys(personId, emails, person.linkedin)
}

/** Identity key (e:, l:, p:) → person id, for everyone on the master list. */
function personByKey() {
  const byKey = new Map<string, string>()
  for (const r of db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[]) byKey.set(`e:${r.email}`, r.person_id)
  for (const r of db.prepare("SELECT id, linkedin FROM people").all() as { id: string; linkedin: string }[]) {
    if (r.linkedin) byKey.set(`l:${r.linkedin}`, r.id)
    byKey.set(`p:${r.id}`, r.id)
  }
  return byKey
}

/** People who said yes on Leader's RSVP page for an event, with when they were checked in here (null if not yet). */
export function rsvpGuests(eventId: string) {
  const byKey = personByKey()
  const yes = new Set<string>()
  for (const r of db.prepare("SELECT key FROM event_rsvps WHERE event_id = ? AND answer = 'yes'").all(eventId) as { key: string }[]) {
    const id = byKey.get(r.key)
    if (id) yes.add(id)
  }
  return [...yes].map((personId) => ({ personId, checkedInAt: checkedInTime(eventId, keysOf(personId)!) }))
}

/** On the guest list: registered in an imported guest list, or said yes on Leader's RSVP page. */
function isGuest(eventId: string, personId: string, keys: string[]) {
  const registered = db
    .prepare("SELECT 1 FROM registrations r JOIN guest_lists g ON g.id = r.list_id WHERE r.person_id = ? AND g.event_id = ?")
    .get(personId, eventId)
  if (registered) return true
  return !!db
    .prepare(`SELECT 1 FROM event_rsvps WHERE event_id = ? AND answer = 'yes' AND key IN (${keys.map(() => "?").join(", ")})`)
    .get(eventId, ...keys)
}

/** Already checked in from a Luma export (status "checked in" on their registration)? */
function lumaCheckedIn(eventId: string, personId: string) {
  return !!db
    .prepare("SELECT 1 FROM registrations r JOIN guest_lists g ON g.id = r.list_id WHERE r.person_id = ? AND g.event_id = ? AND r.status = 'checked in'")
    .get(personId, eventId)
}

/**
 * Check someone in at an event. They must be on its guest list. Returns when they
 * were checked in and whether they already were (scanning a ticket twice is fine),
 * or null if they aren't a guest.
 */
export function checkIn(eventId: string, personId: string) {
  const keys = keysOf(personId)
  if (!keys || !isGuest(eventId, personId, keys)) return null
  const before = checkedInTime(eventId, keys)
  if (before) return { checkedInAt: before, already: true, luma: false }
  if (lumaCheckedIn(eventId, personId)) return { checkedInAt: null, already: true, luma: true }
  const ins = db.prepare("INSERT INTO checkins (event_id, key, checked_in_at) VALUES (?, ?, ?) ON CONFLICT (event_id, key) DO NOTHING")
  const now = new Date().toISOString()
  tx(() => {
    for (const k of keys) ins.run(eventId, k, now)
  })
  return { checkedInAt: now, already: false, luma: false }
}

/** Undo a check-in made in Leader. Check-ins from a Luma export can't be undone here. */
export function undoCheckIn(eventId: string, personId: string) {
  const keys = keysOf(personId)
  if (!keys) return false
  const del = db.prepare("DELETE FROM checkins WHERE event_id = ? AND key = ?")
  tx(() => {
    for (const k of keys) del.run(eventId, k)
  })
  return true
}

function checkedInTime(eventId: string, keys: string[]) {
  const row = db
    .prepare(`SELECT MIN(checked_in_at) AS t FROM checkins WHERE event_id = ? AND key IN (${keys.map(() => "?").join(", ")})`)
    .get(eventId, ...keys) as { t: string | null }
  return row.t
}

/** How many different people are checked in at each event, from Luma exports and from Leader. */
export function checkedInCounts() {
  const byKey = personByKey()
  const people = new Map<string, Set<string>>()
  const add = (eventId: string, personId: string) => people.set(eventId, (people.get(eventId) ?? new Set()).add(personId))
  for (const r of db
    .prepare("SELECT r.person_id, g.event_id FROM registrations r JOIN guest_lists g ON g.id = r.list_id WHERE r.status = 'checked in' AND g.event_id IS NOT NULL")
    .all() as { person_id: string; event_id: string }[])
    add(r.event_id, r.person_id)
  for (const c of db.prepare("SELECT event_id, key FROM checkins").all() as { event_id: string; key: string }[]) {
    const id = byKey.get(c.key)
    if (id) add(c.event_id, id)
  }
  return new Map([...people].map(([e, s]) => [e, s.size]))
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
      `SELECT r.person_id, r.status, r.passes, r.source, r.referred_by, r.attended_before, r.rating, g.id AS list_id, g.file_name,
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
    source: string
    referred_by: string
    attended_before: string
    rating: number | null
    list_id: string
    file_name: string
    event_id: string | null
    event_name: string | null
    event_date: string | null
  }[]

  const emailsBy = new Map<string, string[]>()
  for (const e of emails) emailsBy.set(e.person_id, [...(emailsBy.get(e.person_id) ?? []), e.email])

  // Values set by hand for one person, by identity key and field.
  const overrides = new Map<string, Map<string, string>>()
  for (const r of db.prepare("SELECT key, field, value FROM person_overrides").all() as { key: string; field: string; value: string }[])
    overrides.set(r.field, (overrides.get(r.field) ?? new Map()).set(r.key, r.value))
  const overrideOf = (p: { id: string; linkedin: string }, field: string) => {
    const byKey = overrides.get(field)
    if (!byKey) return null
    for (const k of [...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`), ...(p.linkedin ? [`l:${p.linkedin}`] : [])]) {
      const v = byKey.get(k)
      if (v) return v
    }
    return null
  }
  // Tags from every identity key, merged: two records that turn out to be one person keep both sets.
  const tagsOf = (p: { id: string; linkedin: string }) => {
    const byKey = overrides.get("tags")
    if (!byKey) return []
    const seen = new Map<string, string>()
    for (const k of [...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`), ...(p.linkedin ? [`l:${p.linkedin}`] : [])]) {
      const v = byKey.get(k)
      if (!v) continue
      try {
        for (const t of JSON.parse(v) as string[]) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t)
      } catch {
        // ignore a damaged value
      }
    }
    return [...seen.values()]
  }
  // Enriched with treg: a found answer under any identity key, else the latest miss or error.
  const enrichments = enrichmentsByKey()
  const enrichmentOf = (p: { id: string; linkedin: string }): Enrichment | null => {
    const all = [...(p.linkedin ? [`l:${p.linkedin}`] : []), ...(emailsBy.get(p.id) ?? []).map((e) => `e:${e}`)]
      .map((k) => enrichments.get(k))
      .filter((e): e is Enrichment => !!e)
    return all.find((e) => e.state === "found") ?? all.sort((a, b) => b.enrichedAt.localeCompare(a.enrichedAt))[0] ?? null
  }
  // Organisation / job title kept by hand (e.g. "Keep current" in an import review) win over the latest answer.
  for (const p of people) {
    p.organisation = overrideOf(p, "organisation") ?? p.organisation
    p.role = overrideOf(p, "role") ?? p.role
  }

  // Check-ins recorded in Leader: identity key → event id → time.
  const checkins = new Map<string, Map<string, string>>()
  for (const c of db.prepare("SELECT event_id, key, checked_in_at FROM checkins").all() as { event_id: string; key: string; checked_in_at: string }[])
    checkins.set(c.key, (checkins.get(c.key) ?? new Map()).set(c.event_id, c.checked_in_at))
  const linkedinBy = new Map(people.map((p) => [p.id, p.linkedin]))
  const checkedInAt = (personId: string, eventId: string | null) => {
    if (!eventId) return null
    for (const k of checkinKeys(personId, emailsBy.get(personId) ?? [], linkedinBy.get(personId) ?? "")) {
      const t = checkins.get(k)?.get(eventId)
      if (t) return t
    }
    return null
  }

  const regsBy = new Map<
    string,
    {
      listId: string
      fileName: string
      eventId: string | null
      eventName: string | null
      eventDate: string | null
      status: string
      passes: number
      checkedInAt: string | null
      source: string
      referredById: string | null
      referredByName: string
      attendedBefore: string
      rating: number | null
    }[]
  >()
  // Who referred them: the referrer's email → their person id (the organiser and unknown emails give none).
  const personByEmail = new Map(emails.map((e) => [e.email, e.person_id]))
  const nameOf = new Map(people.map((p) => [p.id, p.name]))
  for (const r of regs) {
    const at = checkedInAt(r.person_id, r.event_id)
    regsBy.set(r.person_id, [
      ...(regsBy.get(r.person_id) ?? []),
      {
        listId: r.list_id,
        fileName: r.file_name,
        eventId: r.event_id,
        eventName: r.event_name,
        eventDate: r.event_date,
        // Checked in at the door in Leader counts like Luma's check-in.
        status: at ? "checked in" : r.status,
        passes: r.passes,
        // When they were checked in in Leader; null for Luma check-ins and everyone else.
        checkedInAt: at,
        source: r.source,
        referredById: (r.referred_by && personByEmail.get(r.referred_by)) || null,
        referredByName: (r.referred_by && nameOf.get(personByEmail.get(r.referred_by) ?? "")) || "",
        attendedBefore: r.attended_before,
        rating: r.rating,
      },
    ])
  }

  // People who registered through someone's invite link (Luma's referred_by), by the referrer.
  const referralsBy = new Map<string, { personId: string; name: string; eventId: string | null; eventName: string | null; status: string }[]>()
  for (const [personId, list] of regsBy)
    for (const r of list)
      if (r.referredById && r.referredById !== personId)
        referralsBy.set(r.referredById, [
          ...(referralsBy.get(r.referredById) ?? []),
          { personId, name: nameOf.get(personId) ?? "", eventId: r.eventId, eventName: r.eventName, status: r.status },
        ])

  // Classified groups for each distinct role / organisation. Low-confidence answers count as "Unclear".
  const groups = { role: new Map<string, string>(), roleGroup: new Map<string, string>(), org: new Map<string, string>(), person: new Map<string, string>() }
  const personAnswers = new Map<string, { label: string; confidence: number }>()
  const manualOrg = new Set<string>() // organisation types set by hand
  for (const c of db.prepare("SELECT kind, input, label, confidence, source FROM classifications").all() as {
    kind: "role" | "roleGroup" | "org" | "person"
    input: string
    label: string
    confidence: number | null
    source: string
  }[]) {
    if (c.kind === "org" && c.source === "manual") manualOrg.add(c.input)
    if (c.kind === "person") personAnswers.set(c.input, { label: c.label, confidence: c.source === "manual" ? 1 : (c.confidence ?? 0) })
    else groups[c.kind]?.set(c.input, c.source === "manual" || (c.confidence ?? 0) >= MIN_CONFIDENCE ? c.label : "Unclear")
  }
  const groupOf = (kind: "role" | "roleGroup" | "org", value: string) => (value ? (groups[kind].get(normalise(value)) ?? null) : null)

  // Seniority set by hand for one person wins over the job-title classification.
  const seniorityOverride = (p: { id: string; linkedin: string }) => overrideOf(p, "seniority")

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

  /**
   * Their current job title from enrichment decides seniority and role whenever it
   * can be placed: it's newer than anything typed at registration. It's grouped like
   * any job title (same `role` / `roleGroup` cache). Registration answers are the
   * fallback, and a value set by hand still wins.
   */
  const enrichedGroup = (kind: "role" | "roleGroup", e: Enrichment | null) => {
    const g = e?.state === "found" && e.title ? groupOf(kind, e.title) : null
    return g && g !== "Unclear" ? g : null
  }

  const companies = companyNames()
  const { sameCompany } = companyMatcher()

  return people.map((p) => {
    const enrichment = enrichmentOf(p)
    const autoSen = autoSeniority(p)
    const autoRole = groupOf("roleGroup", p.role)
    const senFromJob = enrichedGroup("role", enrichment)
    const roleFromJob = enrichedGroup("roleGroup", enrichment)
    // Where they work now and as what, once enrichment found them; otherwise what they typed at registration.
    const current = enrichment?.state === "found" ? enrichment : null
    const organisation = current?.company || p.organisation
    const role = current?.title || p.role
    return {
      id: p.id,
      name: p.name,
      email: p.email,
      emails: emailsBy.get(p.id) ?? [],
      linkedin: p.linkedin ? `https://www.linkedin.com/in/${p.linkedin}` : "",
      organisation,
      role,
      // What they typed at registration (most recent), kept for their profile.
      registeredOrganisation: p.organisation,
      // That organisation merged with its other spellings, to tell who has left a company. When it's
      // loosely the same company as where they work now ("SG" / "Societe Generale …"), it's that company.
      registeredCompany: !p.organisation
        ? ""
        : current?.company && p.organisation !== organisation && sameCompany(p.organisation, organisation)
          ? (companies.get(normalise(organisation)) ?? organisation.trim())
          : (companies.get(normalise(p.organisation)) ?? p.organisation.trim()),
      registeredRole: p.role,
      engines: JSON.parse(p.engines) as string[],
      experience: p.experience,
      roleArea: p.role_area,
      seniority: seniorityOverride(p) ?? senFromJob ?? autoSen,
      seniorityManual: seniorityOverride(p) !== null,
      // True when the automatic seniority came from their enriched current job title.
      seniorityFromEnrichment: seniorityOverride(p) === null && senFromJob !== null,
      // Job title deduplicated into a type of work (by Jev, or by hand for this person).
      roleGroup: overrideOf(p, "roleGroup") ?? roleFromJob ?? autoRole,
      roleGroupManual: overrideOf(p, "roleGroup") !== null,
      roleGroupFromEnrichment: overrideOf(p, "roleGroup") === null && roleFromJob !== null,
      orgType: groupOf("org", organisation),
      orgTypeManual: !!organisation && manualOrg.has(normalise(organisation)),
      // Organisation merged with its other spellings (see organisations.ts); "" when none given.
      company: organisation ? (companies.get(normalise(organisation)) ?? organisation.trim()) : "",
      // Speaker scouting: 'asked' | 'yes' | 'no' | 'notFit', or null if not asked yet.
      speakerStatus: overrideOf(p, "speakerStatus"),
      speakerNote: overrideOf(p, "speakerNote") ?? "",
      // The organiser's own labels and note.
      tags: tagsOf(p),
      enrichment,
      note: overrideOf(p, "note") ?? "",
      // Asked not to be contacted: kept out of emails, leads, the pipeline and lookups.
      doNotContact: overrideOf(p, "doNotContact") === "1",
      // Sales pipeline: stage, owner and next follow-up date, or null when not in it.
      pipeline: parsePipeline(overrideOf(p, "pipeline")),
      firstSeenAt: p.first_seen_at,
      registrations: regsBy.get(p.id) ?? [],
      referrals: referralsBy.get(p.id) ?? [],
    }
  })
}
