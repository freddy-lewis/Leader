import { db, tx } from "./db.ts"
import { HttpError } from "./api.ts"
import { detectColumns, guestRowsFor, identityKeys, listPeople, logPrivacy } from "./people.ts"

/**
 * Privacy: what Leader holds, a log of exports and deletions, a person's data on request,
 * and removing stored columns Leader never uses (phone numbers, payments, wallets, ad clicks).
 */

/** People who asked not to be contacted, by person id (any identity key flagged counts). */
export function doNotContactIds() {
  const flagged = new Set((db.prepare("SELECT key FROM person_overrides WHERE field = 'doNotContact'").all() as { key: string }[]).map((r) => r.key))
  const ids = new Set<string>()
  if (!flagged.size) return ids
  for (const r of db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[])
    if (flagged.has(`e:${r.email}`)) ids.add(r.person_id)
  for (const r of db.prepare("SELECT id, linkedin FROM people WHERE linkedin != ''").all() as { id: string; linkedin: string }[])
    if (flagged.has(`l:${r.linkedin}`)) ids.add(r.id)
  return ids
}

// Stored columns that hold personal or payment data Leader never reads.
const SENSITIVE = /phone|whats ?app|mobile|contact (number|no)|^amount|amount_|coupon|eth_address|solana|wallet|click_id|^currency$|^address$/i

/** Columns in stored guest lists that are sensitive and unused, with how many values each holds. */
export function unusedColumns() {
  const byColumn = new Map<string, { column: string; lists: number; values: number }>()
  for (const list of db.prepare("SELECT id, columns FROM guest_lists").all() as { id: string; columns: string }[]) {
    const header = JSON.parse(list.columns) as string[]
    const used = new Set(Object.values(detectColumns(header)).filter((i) => i >= 0))
    const idx = header.map((_, i) => i).filter((i) => header[i].trim() && SENSITIVE.test(header[i].trim()) && !used.has(i))
    if (!idx.length) continue
    const rows = (db.prepare(`SELECT "values" FROM guests WHERE list_id = ?`).all(list.id) as { values: string }[]).map((g) => JSON.parse(g.values) as string[])
    for (const i of idx) {
      const name = header[i].trim()
      const entry = byColumn.get(name) ?? { column: name, lists: 0, values: 0 }
      entry.lists++
      entry.values += rows.filter((r) => (r[i] ?? "").trim()).length
      byColumn.set(name, entry)
    }
  }
  return [...byColumn.values()].sort((a, b) => b.values - a.values || a.column.localeCompare(b.column))
}

/** Blank the given unused columns in every stored guest list (the column names stay). Can't be undone. */
export function stripColumns(body: Record<string, unknown>) {
  const wanted = body.columns
  if (!Array.isArray(wanted) || !wanted.length || !wanted.every((c) => typeof c === "string")) throw new HttpError(400, "columns must be a list of column names.")
  const allowed = new Set(unusedColumns().map((c) => c.column))
  const bad = wanted.filter((c) => !allowed.has(c))
  if (bad.length) throw new HttpError(400, `Only unused sensitive columns can be removed: ${bad.join(", ")}`)
  const strip = new Set(wanted as string[])
  let removed = 0
  tx(() => {
    const update = db.prepare(`UPDATE guests SET "values" = ? WHERE list_id = ? AND position = ?`)
    for (const list of db.prepare("SELECT id, columns FROM guest_lists").all() as { id: string; columns: string }[]) {
      const header = JSON.parse(list.columns) as string[]
      const used = new Set(Object.values(detectColumns(header)).filter((i) => i >= 0))
      const idx = header.map((_, i) => i).filter((i) => strip.has(header[i].trim()) && !used.has(i))
      if (!idx.length) continue
      for (const g of db.prepare(`SELECT position, "values" FROM guests WHERE list_id = ?`).all(list.id) as { position: number; values: string }[]) {
        const r = JSON.parse(g.values) as string[]
        let changed = false
        for (const i of idx)
          if ((r[i] ?? "").trim()) {
            r[i] = ""
            removed++
            changed = true
          }
        if (changed) update.run(JSON.stringify(r), list.id, g.position)
      }
    }
    logPrivacy("strip", [...strip].join(", "), removed)
  })
  return { removed, columns: unusedColumns() }
}

/** Record a CSV download made in the browser: { file, rows }. */
export function logExport(body: Record<string, unknown>) {
  const file = typeof body.file === "string" ? body.file.replace(/[^\w .()-]/g, "").slice(0, 120) : ""
  const rows = Number(body.rows)
  if (!file || !Number.isInteger(rows) || rows < 0) throw new HttpError(400, "file and rows are required.")
  logPrivacy("export", file, rows)
  return { ok: true }
}

/** Everything Leader holds about one person, for an access request. Logged (without who). */
export function personData(id: string) {
  const person = listPeople().find((p) => p.id === id)
  const keys = identityKeys(id)
  if (!person || !keys) throw new HttpError(404, "Person not found.")
  const keySet = new Set(keys)
  const all = [...keys, `p:${id}`]
  const rowsFor = (sql: string) => {
    const st = db.prepare(sql)
    return all.flatMap((k) => st.all(k) as Record<string, unknown>[])
  }
  const lists = new Map((db.prepare("SELECT id, file_name, columns FROM guest_lists").all() as { id: string; file_name: string; columns: string }[]).map((l) => [l.id, l]))
  const guestRows = guestRowsFor(keySet).map((m) => {
    const list = lists.get(m.listId)!
    const header = JSON.parse(list.columns) as string[]
    const values = JSON.parse((db.prepare(`SELECT "values" FROM guests WHERE list_id = ? AND position = ?`).get(m.listId, m.position) as { values: string }).values) as string[]
    return { list: list.file_name, answers: Object.fromEntries(header.map((h, i) => [h || `Column ${i + 1}`, values[i] ?? ""]).filter(([, v]) => v)) }
  })
  logPrivacy("access", "Everything held about one person", 1)
  return {
    exportedAt: new Date().toISOString(),
    person,
    guestListRows: guestRows,
    setByHand: rowsFor("SELECT field, value, updated_at FROM person_overrides WHERE key = ?"),
    lookups: rowsFor("SELECT key, state, title, company, seniority, location, provider, enriched_at, checked_at FROM enrichments WHERE key = ?"),
    jobChanges: rowsFor("SELECT old_title, old_company, new_title, new_company, detected_at FROM enrichment_changes WHERE key = ?"),
    checkIns: rowsFor("SELECT event_id, checked_in_at FROM checkins WHERE key = ?"),
    invites: rowsFor("SELECT event_id, added_at FROM event_invites WHERE key = ?"),
    rsvps: rowsFor("SELECT event_id, answer, answered_at FROM event_rsvps WHERE key = ?"),
    emails: rowsFor("SELECT event_id, subject, body, sent_at FROM email_messages WHERE key = ?"),
    pipelineHistory: rowsFor("SELECT stage, owner, follow_up, note, value, at FROM pipeline_history WHERE subject = ?"),
  }
}

/** What Leader holds and what's been done with it. */
export function privacyOverview() {
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  const dnc = doNotContactIds()
  const names = new Map((db.prepare("SELECT id, name FROM people").all() as { id: string; name: string }[]).map((p) => [p.id, p.name]))
  return {
    people: count("SELECT COUNT(*) AS n FROM people"),
    withLinkedin: count("SELECT COUNT(*) AS n FROM people WHERE linkedin != ''"),
    guestRows: count("SELECT COUNT(*) AS n FROM guests"),
    lists: count("SELECT COUNT(*) AS n FROM guest_lists"),
    lookedUp: count("SELECT COUNT(*) AS n FROM enrichments WHERE state = 'found'"),
    inBin: count("SELECT COUNT(*) AS n FROM removed_people"),
    forgotten: count("SELECT COUNT(*) AS n FROM privacy_log WHERE kind = 'forget'"),
    doNotContact: [...dnc].map((id) => ({ id, name: names.get(id) ?? "" })).sort((a, b) => a.name.localeCompare(b.name)),
    unusedColumns: unusedColumns(),
    log: db.prepare("SELECT id, kind, detail, count, at FROM privacy_log ORDER BY id DESC LIMIT 200").all() as {
      id: number
      kind: string
      detail: string
      count: number
      at: string
    }[],
  }
}
