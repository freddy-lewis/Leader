import { randomUUID } from "node:crypto"

import { db, tx } from "./db.ts"
import { applyReview, checkedInCounts, invitedIds, previewImport, rebuildPeople, setInvites } from "./people.ts"
import { classifyNewValues } from "./classify.ts"
import { dedupeNewOrganisations } from "./organisations.ts"

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

// ---------- Events ----------

interface EventRow {
  id: string
  name: string
  date: string | null
  start_time: string
  end_time: string
  location: string
  partners: string
  topics: string
  luma_url: string
  speakers: string
  capacity: number | null
  description: string
  headcount: number | null
  created_at: string
  list_count?: number
  registrant_count?: number
  place_count?: number
}

interface Speaker {
  name: string
  role: string
  organisation: string
  talk: string
}

/** Speakers from a request body: an array of { name, role?, organisation?, talk? }. Undefined when absent. */
function parseSpeakers(v: unknown): string | undefined {
  if (v === undefined) return undefined
  if (!Array.isArray(v)) throw new HttpError(400, "speakers must be an array.")
  const speakers: Speaker[] = v.map((s) => {
    if (!s || typeof s !== "object") throw new HttpError(400, "Each speaker must be an object.")
    const o = s as Record<string, unknown>
    return { name: str(o.name), role: str(o.role), organisation: str(o.organisation), talk: str(o.talk) }
  })
  if (speakers.some((s) => !s.name)) throw new HttpError(400, "Every speaker needs a name.")
  return JSON.stringify(speakers)
}

/** A Luma event link, or "" to clear it. Undefined when absent. */
function parseLumaUrl(v: unknown): string | undefined {
  if (v === undefined) return undefined
  const url = str(v)
  if (url && !/^https:\/\/(lu\.ma|luma\.com)\/[\w/-]+$/i.test(url)) throw new HttpError(400, "Luma link must look like https://luma.com/abc123.")
  return url
}

const splitList = (v: string) => (v ? v.split(",").map((p) => p.trim()).filter(Boolean) : [])

/** Accept an array or a comma-separated string; store comma-separated, de-duplicated. */
const joinList = (v: unknown) =>
  [...new Set((Array.isArray(v) ? v.map(str) : str(v).split(",")).map((x) => x.trim()).filter(Boolean))].join(", ")

const toEvent = (r: EventRow) => ({
  id: r.id,
  name: r.name,
  date: r.date,
  startTime: r.start_time,
  endTime: r.end_time,
  location: r.location,
  partners: splitList(r.partners),
  topics: splitList(r.topics),
  lumaUrl: r.luma_url,
  speakers: JSON.parse(r.speakers) as Speaker[],
  capacity: r.capacity,
  description: r.description,
  createdAt: r.created_at,
  listCount: r.list_count ?? 0,
  registrantCount: r.registrant_count ?? 0,
  // People with a place: registered and not waitlisted.
  placeCount: r.place_count ?? 0,
  headcount: r.headcount,
  checkedInCount: 0,
  inviteCount: 0,
})

/** Add how many people are on each event's invite list, and how many were checked in. */
function withInvites<T extends { id: string; inviteCount: number; checkedInCount: number }>(events: T[]): T[] {
  const invited = invitedIds()
  const checkedIn = checkedInCounts()
  return events.map((e) => ({ ...e, inviteCount: invited.get(e.id)?.length ?? 0, checkedInCount: checkedIn.get(e.id) ?? 0 }))
}

const EVENT_SELECT = `
  SELECT e.*,
    (SELECT COUNT(*) FROM guest_lists g WHERE g.event_id = e.id) AS list_count,
    (SELECT COUNT(DISTINCT r.person_id) FROM registrations r
       JOIN guest_lists g ON g.id = r.list_id WHERE g.event_id = e.id) AS registrant_count,
    (SELECT COUNT(DISTINCT r.person_id) FROM registrations r
       JOIN guest_lists g ON g.id = r.list_id WHERE g.event_id = e.id AND r.status != 'waitlist') AS place_count
  FROM events e`

export function listEvents() {
  const rows = db.prepare(`${EVENT_SELECT} ORDER BY e.date IS NULL, e.date, e.start_time`).all() as unknown as EventRow[]
  return withInvites(rows.map(toEvent))
}

function getEvent(id: string) {
  const row = db.prepare(`${EVENT_SELECT} WHERE e.id = ?`).get(id) as EventRow | undefined
  if (!row) throw new HttpError(404, "Event not found.")
  return withInvites([toEvent(row)])[0]
}

/** Validate an event body. Date may be null for undated events (e.g. "Miscellaneous events"). */
function parseEvent(body: Record<string, unknown>) {
  const name = str(body.name)
  const date = body.date === null ? null : str(body.date)
  const startTime = str(body.startTime)
  const endTime = str(body.endTime)
  const capacity = body.capacity === null || body.capacity === undefined || body.capacity === "" ? null : Number(body.capacity)
  const partners = joinList(body.partners)
  const topics = joinList(body.topics)

  if (!name) throw new HttpError(400, "Name is required.")
  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Date must be YYYY-MM-DD, or null.")
  for (const t of [startTime, endTime]) {
    if (t && !/^\d{2}:\d{2}$/.test(t)) throw new HttpError(400, "Times must be HH:MM.")
  }
  if (startTime && endTime && endTime <= startTime) throw new HttpError(400, "End time must be after the start time.")
  if (capacity !== null && !(Number.isInteger(capacity) && capacity > 0)) {
    throw new HttpError(400, "Capacity must be a whole number above 0.")
  }
  return {
    name,
    date,
    start_time: startTime,
    end_time: endTime,
    location: str(body.location),
    partners,
    topics,
    capacity,
    description: str(body.description),
    // null = leave as it is when updating (older clients don't send these)
    luma_url: parseLumaUrl(body.lumaUrl) ?? null,
    speakers: parseSpeakers(body.speakers) ?? null,
  }
}

export function createEvent(body: Record<string, unknown>) {
  const id = randomUUID()
  const fields = parseEvent(body)
  const guestIds = body.guestIds === undefined ? [] : parseGuestIds(body.guestIds)
  db.prepare(
    `INSERT INTO events (id, name, date, start_time, end_time, location, partners, topics, capacity, description, luma_url, speakers, created_at)
     VALUES (:id, :name, :date, :start_time, :end_time, :location, :partners, :topics, :capacity, :description, :luma_url, :speakers, :created_at)`,
  ).run({ id, ...fields, luma_url: fields.luma_url ?? "", speakers: fields.speakers ?? "[]", created_at: new Date().toISOString() })
  if (guestIds.length) setInvites(id, guestIds)
  return getEvent(id)
}

const parseGuestIds = (v: unknown) => {
  if (!Array.isArray(v) || !v.every((id) => typeof id === "string")) throw new HttpError(400, "guestIds must be an array of person ids.")
  return v as string[]
}

/** People on an event's invite list (person ids). */
export function getInvites(id: string) {
  getEvent(id) // 404 for unknown events
  return invitedIds(id).get(id) ?? []
}

/** Replace an event's invite list. Body: { guestIds: string[] }. */
export function putInvites(id: string, body: Record<string, unknown>) {
  getEvent(id)
  setInvites(id, parseGuestIds(body.guestIds))
  return getEvent(id)
}

export function updateEvent(id: string, body: Record<string, unknown>) {
  const { changes } = db
    .prepare(
      `UPDATE events SET name = :name, date = :date, start_time = :start_time, end_time = :end_time,
         location = :location, partners = :partners, topics = :topics, capacity = :capacity, description = :description,
         luma_url = COALESCE(:luma_url, luma_url), speakers = COALESCE(:speakers, speakers)
       WHERE id = :id`,
    )
    .run({ id, ...parseEvent(body) })
  if (!changes) throw new HttpError(404, "Event not found.")
  rebuildPeople() // event dates decide whose organisation / role is most recent
  return getEvent(id)
}

/** How many people turned up, counted by hand. Body: { headcount: whole number, or null to clear }. */
export function setHeadcount(id: string, body: Record<string, unknown>) {
  const v = body.headcount
  if (v !== null && !(typeof v === "number" && Number.isInteger(v) && v >= 0)) {
    throw new HttpError(400, "headcount must be a whole number (0 or more), or null.")
  }
  const { changes } = db.prepare("UPDATE events SET headcount = ? WHERE id = ?").run(v as number | null, id)
  if (!changes) throw new HttpError(404, "Event not found.")
  return getEvent(id)
}

export function deleteEvent(id: string) {
  const { changes } = db.prepare("DELETE FROM events WHERE id = ?").run(id)
  if (!changes) throw new HttpError(404, "Event not found.")
  rebuildPeople()
}

// ---------- Guest lists ----------

interface GuestListRow {
  id: string
  file_name: string
  columns: string
  row_count: number
  created_at: string
  event_id: string | null
  event_name: string | null
  event_date: string | null
  registrant_count: number
}

const toSummary = (r: GuestListRow) => ({
  id: r.id,
  fileName: r.file_name,
  rowCount: r.row_count,
  createdAt: r.created_at,
  eventId: r.event_id,
  eventName: r.event_name,
  eventDate: r.event_date,
  registrantCount: r.registrant_count,
})

const LIST_SELECT = `
  SELECT g.*, e.name AS event_name, e.date AS event_date,
    (SELECT COUNT(*) FROM registrations r WHERE r.list_id = g.id) AS registrant_count
  FROM guest_lists g LEFT JOIN events e ON e.id = g.event_id`

export function listGuestLists() {
  const rows = db.prepare(`${LIST_SELECT} ORDER BY g.created_at DESC`).all() as unknown as GuestListRow[]
  return rows.map(toSummary)
}

function getSummary(id: string) {
  const row = db.prepare(`${LIST_SELECT} WHERE g.id = ?`).get(id) as GuestListRow | undefined
  if (!row) throw new HttpError(404, "Guest list not found.")
  return row
}

export function getGuestList(id: string) {
  const list = getSummary(id)
  const guests = db
    .prepare(`SELECT "values" FROM guests WHERE list_id = ? ORDER BY position`)
    .all(id) as { values: string }[]
  return {
    ...toSummary(list),
    header: JSON.parse(list.columns) as string[],
    rows: guests.map((g) => JSON.parse(g.values) as string[]),
  }
}

function parseEventId(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null
  const id = str(value)
  if (!db.prepare("SELECT 1 FROM events WHERE id = ?").get(id)) throw new HttpError(400, "That event doesn’t exist.")
  return id
}

function parseTable(body: Record<string, unknown>) {
  const { header, rows } = body
  const isStrings = (a: unknown): a is string[] => Array.isArray(a) && a.every((v) => typeof v === "string")
  if (!isStrings(header) || header.length === 0) throw new HttpError(400, "header must be a non-empty array of strings.")
  if (!Array.isArray(rows) || !rows.every(isStrings)) throw new HttpError(400, "rows must be an array of string arrays.")
  return { header, rows: rows as string[][] }
}

/**
 * Review a guest list before importing it: who is already on the master list,
 * who is new, possible duplicates and changed details. Saves nothing.
 * Body: { header, rows, eventId? } or, for an event not created yet, { header, rows, eventDate }.
 */
export function previewGuestList(body: Record<string, unknown>) {
  const { header, rows } = parseTable(body)
  const eventId = parseEventId(body.eventId)
  let eventDate: string | null | undefined
  if (eventId) eventDate = (db.prepare("SELECT date FROM events WHERE id = ?").get(eventId) as { date: string | null }).date
  else if ("eventDate" in body) eventDate = body.eventDate === null || body.eventDate === "" ? null : str(body.eventDate)
  if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) throw new HttpError(400, "eventDate must be YYYY-MM-DD, or null.")
  return previewImport(header, rows, eventDate)
}

export function createGuestList(body: Record<string, unknown>) {
  const fileName = str(body.fileName) || "guests.csv"
  const { header, rows } = parseTable(body)
  const eventId = parseEventId(body.eventId)
  try {
    applyReview(body.review) // merges and kept details from the import review
  } catch (err) {
    throw new HttpError(400, (err as Error).message)
  }

  const id = randomUUID()
  tx(() => {
    db.prepare(
      "INSERT INTO guest_lists (id, file_name, columns, row_count, created_at, event_id) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, fileName, JSON.stringify(header), rows.length, new Date().toISOString(), eventId)
    const insert = db.prepare(`INSERT INTO guests (list_id, position, "values") VALUES (?, ?, ?)`)
    rows.forEach((r, i) => insert.run(id, i, JSON.stringify(r)))
  })
  rebuildPeople()
  classifyNewValues() // new job titles / organisations, in the background
  dedupeNewOrganisations() // new spellings of organisations, likewise
  return toSummary(getSummary(id))
}

/** Link a guest list to an event (or unlink with eventId: null). */
export function updateGuestList(id: string, body: Record<string, unknown>) {
  if (!("eventId" in body)) throw new HttpError(400, "Nothing to update.")
  const { changes } = db.prepare("UPDATE guest_lists SET event_id = ? WHERE id = ?").run(parseEventId(body.eventId), id)
  if (!changes) throw new HttpError(404, "Guest list not found.")
  rebuildPeople()
  return toSummary(getSummary(id))
}

export function deleteGuestList(id: string) {
  const { changes } = db.prepare("DELETE FROM guest_lists WHERE id = ?").run(id)
  if (!changes) throw new HttpError(404, "Guest list not found.")
  rebuildPeople() // people who were only in this list leave the master list
}
