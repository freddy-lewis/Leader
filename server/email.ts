/**
 * Guest emails, demo only: "sending" saves each email to the outbox in the
 * database and nothing leaves this computer. Every email carries Yes / No
 * links to Leader's own RSVP page (#/rsvp/<message id>), which records the
 * answer for that event.
 */
import { randomUUID } from "node:crypto"

import { HttpError } from "./api.ts"
import { db, tx } from "./db.ts"
import { invitedIds, keysByPerson } from "./people.ts"
import { doNotContactIds } from "./privacy.ts"

type Kind = "invite" | "reminder" | "test" | `follow-up:${Tier}`
type Tier = "hot" | "warm" | "nurture"
const TIERS: Tier[] = ["hot", "warm", "nurture"]
type Answer = "yes" | "no"

interface EventInfo {
  id: string
  name: string
  date: string | null
  start_time: string
  end_time: string
  location: string
  luma_url: string
}

interface Recipient {
  personId: string
  name: string
  email: string
  key: string // identity key the email is sent to, 'e:<email>'
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

function getEvent(id: string) {
  const ev = db
    .prepare("SELECT id, name, date, start_time, end_time, location, luma_url FROM events WHERE id = ?")
    .get(id) as EventInfo | undefined
  if (!ev) throw new HttpError(404, "Event not found.")
  return ev
}

// ---------- Templates ----------

function longDate(date: string | null) {
  if (!date) return "a date to be announced"
  const [y, m, d] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** "AARYAN SINGH" / "aaryan singh" → "Aaryan Singh"; names already in mixed case are kept. */
const tidyName = (name: string) =>
  name === name.toUpperCase() || name === name.toLowerCase()
    ? name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase())
    : name

/** The next event still to come (after this one and not before today), for {next_event_name} / {next_event_date} in follow-ups. */
function nextEvent(ev: EventInfo) {
  const today = new Date().toLocaleDateString("en-CA")
  const after = ev.date && ev.date > today ? ev.date : today
  return db.prepare("SELECT name, date FROM events WHERE date > ? AND id != ? ORDER BY date LIMIT 1").get(after, ev.id) as
    | { name: string; date: string }
    | undefined
}

/** Fill in {first_name}, {event_name} and the other fields. Unknown {fields} are left as typed. */
function render(template: string, ev: EventInfo, to: { name: string }) {
  const name = tidyName(to.name.trim())
  const next = template.includes("{next_event") ? nextEvent(ev) : null
  const values: Record<string, string> = {
    next_event_name: next?.name ?? "our next event",
    next_event_date: next ? longDate(next.date) : "soon",
    first_name: name.split(/\s+/)[0] || "there",
    name: name || "there",
    event_name: ev.name,
    event_date: longDate(ev.date),
    event_time: ev.start_time ? (ev.end_time ? `${ev.start_time}–${ev.end_time}` : ev.start_time) : "",
    location: ev.location || "a venue to be announced",
  }
  return template.replace(/\{(\w+)\}/g, (match, field: string) => values[field] ?? match)
}

function parseTemplate(body: Record<string, unknown>) {
  const subject = str(body.subject)
  const text = typeof body.body === "string" ? body.body.trim() : ""
  if (!subject) throw new HttpError(400, "Add a subject.")
  if (!text) throw new HttpError(400, "Write the email first.")
  if (subject.length > 200) throw new HttpError(400, "The subject is too long.")
  if (text.length > 10_000) throw new HttpError(400, "The email is too long.")
  return { subject, body: text }
}

// ---------- Who gets what ----------

/** Everyone on the event's invite list with their email, plus where they stand. */
function guestStatus(eventId: string) {
  const ids = invitedIds(eventId).get(eventId) ?? []
  const keys = keysByPerson()
  const people = new Map(
    (db.prepare("SELECT id, name, email FROM people").all() as { id: string; name: string; email: string }[]).map((p) => [p.id, p]),
  )
  const registered = new Set(
    (
      db
        .prepare(
          `SELECT DISTINCT r.person_id FROM registrations r JOIN guest_lists g ON g.id = r.list_id WHERE g.event_id = ?`,
        )
        .all(eventId) as { person_id: string }[]
    ).map((r) => r.person_id),
  )
  const answers = new Map(
    (db.prepare("SELECT key, answer, answered_at FROM event_rsvps WHERE event_id = ?").all(eventId) as {
      key: string
      answer: Answer
      answered_at: string
    }[]).map((r) => [r.key, r]),
  )
  const sent = new Map<string, { count: number; reminded: boolean; last: string; lastId: string }>()
  for (const m of db
    .prepare(
      `SELECT m.id, m.key, m.sent_at, s.kind FROM email_messages m JOIN email_sends s ON s.id = m.send_id
       WHERE m.event_id = ? AND s.kind IN ('invite', 'reminder') ORDER BY m.sent_at`,
    )
    .all(eventId) as { id: string; key: string; sent_at: string; kind: Kind }[]) {
    const s = sent.get(m.key)
    sent.set(m.key, {
      count: (s?.count ?? 0) + 1,
      reminded: (s?.reminded ?? false) || m.kind === "reminder",
      last: m.sent_at,
      lastId: m.id,
    })
  }

  return ids.flatMap((personId) => {
    const p = people.get(personId)
    if (!p) return []
    const personKeys = keys.get(personId) ?? []
    // The latest answer and every email sent, across all of the person's addresses.
    const answer = personKeys
      .map((k) => answers.get(k))
      .filter((a) => a !== undefined)
      .sort((a, b) => b.answered_at.localeCompare(a.answered_at))[0]
    const mails = personKeys.map((k) => sent.get(k)).filter((s) => s !== undefined)
    const last = mails.sort((a, b) => b.last.localeCompare(a.last))[0]
    return [
      {
        personId,
        name: p.name,
        email: p.email,
        registered: registered.has(personId),
        answer: answer?.answer ?? null,
        answeredAt: answer?.answered_at ?? null,
        emailsSent: mails.reduce((n, s) => n + s.count, 0),
        reminded: mails.some((s) => s.reminded),
        lastSentAt: last?.last ?? null,
        lastMessageId: last?.lastId ?? null,
      },
    ]
  })
}

type Guest = ReturnType<typeof guestStatus>[number]

/**
 * Invites go to people never emailed about this event; a reminder (one each) to
 * people emailed who haven't answered or registered.
 */
function recipientsFor(kind: "invite" | "reminder", guests: Guest[]): Recipient[] {
  const doNotContact = doNotContactIds()
  return guests
    .filter((g) => g.email && !doNotContact.has(g.personId) && (kind === "invite" ? g.emailsSent === 0 : g.emailsSent > 0 && !g.reminded && !g.answer && !g.registered))
    .map((g) => ({ personId: g.personId, name: g.name, email: g.email, key: `e:${g.email}` }))
}

// ---------- API ----------

/** The event's guests and where each stands, the counts, and every send so far (subjects as one guest saw them). */
export function emailOverview(eventId: string) {
  getEvent(eventId)
  const guests = guestStatus(eventId)
  const sends = db
    .prepare(
      `SELECT s.id, s.kind, s.recipient_count, s.sent_at,
         (SELECT m.subject FROM email_messages m WHERE m.send_id = s.id ORDER BY m.name LIMIT 1) AS subject,
         (SELECT GROUP_CONCAT(m.email, ', ') FROM email_messages m WHERE m.send_id = s.id AND s.kind = 'test') AS test_to,
         (SELECT m.id FROM email_messages m WHERE m.send_id = s.id ORDER BY m.name LIMIT 1) AS sample_id
       FROM email_sends s WHERE s.event_id = ? ORDER BY s.sent_at DESC`,
    )
    .all(eventId) as {
    id: string
    kind: Kind
    subject: string
    recipient_count: number
    sent_at: string
    test_to: string | null
    sample_id: string | null
  }[]
  return {
    guests,
    counts: {
      invited: guests.length,
      noEmail: guests.filter((g) => !g.email).length,
      toInvite: recipientsFor("invite", guests).length,
      toRemind: recipientsFor("reminder", guests).length,
      emailed: guests.filter((g) => g.emailsSent > 0).length,
      yes: guests.filter((g) => g.answer === "yes").length,
      no: guests.filter((g) => g.answer === "no").length,
      registered: guests.filter((g) => g.registered).length,
    },
    sends: sends.map((s) => ({
      id: s.id,
      kind: s.kind,
      subject: s.subject,
      recipientCount: s.recipient_count,
      sentAt: s.sent_at,
      testTo: s.test_to,
      sampleId: s.sample_id,
    })),
  }
}

/** The email as the first recipient would see it. Body: { kind, subject, body }. */
export function previewEmail(eventId: string, body: Record<string, unknown>) {
  const ev = getEvent(eventId)
  const kind = body.kind === "reminder" ? "reminder" : "invite"
  const subject = str(body.subject)
  const text = typeof body.body === "string" ? body.body : ""
  const guests = guestStatus(eventId)
  const to = recipientsFor(kind, guests)[0] ?? guests.find((g) => g.email) ?? { name: "Asha Rao", email: "asha@example.com" }
  return { to: { name: to.name, email: to.email }, subject: render(subject, ev, to), body: render(text, ev, to) }
}

/**
 * "Send" an invite or reminder to everyone it is due to, or a test to one address.
 * Body: { kind: 'invite' | 'reminder' | 'test', subject, body, to? (test only) }.
 */
export function sendEmails(eventId: string, body: Record<string, unknown>) {
  const ev = getEvent(eventId)
  const kind = body.kind
  if (kind !== "invite" && kind !== "reminder" && kind !== "test") throw new HttpError(400, "kind must be invite, reminder or test.")
  const template = parseTemplate(body)

  let recipients: Recipient[]
  if (kind === "test") {
    const to = str(body.to).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new HttpError(400, "Enter an email address for the test.")
    const sample = guestStatus(eventId).find((g) => g.email)
    // Filled in with a real guest's name so the test shows what they'll see.
    recipients = [{ personId: "", name: sample?.name ?? "Asha Rao", email: to, key: `test:${to}` }]
  } else {
    recipients = recipientsFor(kind, guestStatus(eventId))
    if (!recipients.length) {
      throw new HttpError(400, kind === "invite" ? "Everyone on the invite list has already been emailed." : "Everyone who hasn’t replied has already had a reminder.")
    }
  }

  const sendId = randomUUID()
  const now = new Date().toISOString()
  tx(() => {
    db.prepare(
      "INSERT INTO email_sends (id, event_id, kind, subject, body, recipient_count, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(sendId, eventId, kind, template.subject, template.body, recipients.length, now)
    const insert = db.prepare(
      `INSERT INTO email_messages (id, send_id, event_id, key, name, email, subject, body, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const r of recipients) {
      insert.run(randomUUID(), sendId, eventId, r.key, r.name, r.email, render(template.subject, ev, r), render(template.body, ev, r), now)
    }
  })
  return { sendId, sent: recipients.length, ...emailOverview(eventId) }
}

/** Every email in one send, for the outbox. */
export function getSend(eventId: string, sendId: string) {
  const messages = db
    .prepare(
      `SELECT m.id, m.name, m.email, m.key, m.sent_at, r.answer
       FROM email_messages m LEFT JOIN event_rsvps r ON r.event_id = m.event_id AND r.key = m.key
       WHERE m.event_id = ? AND m.send_id = ? ORDER BY m.name COLLATE NOCASE`,
    )
    .all(eventId, sendId) as { id: string; name: string; email: string; key: string; sent_at: string; answer: Answer | null }[]
  if (!messages.length) throw new HttpError(404, "Send not found.")
  return messages.map(({ key: _, sent_at, ...m }) => ({ ...m, sentAt: sent_at }))
}

/** One email with its event and the RSVP answer so far: used by the outbox viewer and the RSVP page. */
export function getMessage(id: string) {
  const m = db.prepare("SELECT m.*, s.kind FROM email_messages m JOIN email_sends s ON s.id = m.send_id WHERE m.id = ?").get(id) as
    | { id: string; event_id: string; key: string; name: string; email: string; subject: string; body: string; sent_at: string; kind: Kind }
    | undefined
  if (!m) throw new HttpError(404, "This invitation link isn’t valid.")
  const ev = getEvent(m.event_id)
  const rsvp = db.prepare("SELECT answer, answered_at FROM event_rsvps WHERE event_id = ? AND key = ?").get(m.event_id, m.key) as
    | { answer: Answer; answered_at: string }
    | undefined
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    subject: m.subject,
    body: m.body,
    sentAt: m.sent_at,
    test: m.key.startsWith("test:"),
    // Follow-ups after an event carry no RSVP buttons.
    followUp: m.kind.startsWith("follow-up"),
    event: {
      id: ev.id,
      name: ev.name,
      date: ev.date,
      startTime: ev.start_time,
      endTime: ev.end_time,
      location: ev.location,
      lumaUrl: ev.luma_url,
    },
    answer: rsvp?.answer ?? null,
    answeredAt: rsvp?.answered_at ?? null,
  }
}

// ---------- Follow-ups after an event ----------

/** Who has had a follow-up for this event, and how many per tier. */
export function followUpStatus(eventId: string) {
  getEvent(eventId)
  const rows = db
    .prepare(
      `SELECT m.key, s.kind FROM email_messages m JOIN email_sends s ON s.id = m.send_id
       WHERE m.event_id = ? AND s.kind LIKE 'follow-up:%'`,
    )
    .all(eventId) as { key: string; kind: Kind }[]
  const byPerson = new Map<string, string>()
  for (const [id, keys] of keysByPerson()) for (const k of keys) byPerson.set(k, id)
  const sent: Record<Tier, number> = { hot: 0, warm: 0, nurture: 0 }
  const people = new Set<string>()
  for (const r of rows) {
    sent[r.kind.slice("follow-up:".length) as Tier]++
    const id = byPerson.get(r.key)
    if (id) people.add(id)
  }
  return { sent, people: [...people] }
}

/**
 * "Send" a follow-up to one tier of an event's guests (demo outbox, like invites).
 * Body: { tier: 'hot' | 'warm' | 'nurture', ids, subject, body }. Skips people who weren't
 * registered for the event, have no email, asked not to be contacted, or already had one.
 */
export function sendFollowUps(eventId: string, body: Record<string, unknown>) {
  const ev = getEvent(eventId)
  const tier = body.tier as Tier
  if (!TIERS.includes(tier)) throw new HttpError(400, "tier must be hot, warm or nurture.")
  const ids = body.ids
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) throw new HttpError(400, "ids must be a list of person ids.")
  const template = parseTemplate(body)
  const registered = new Set(
    (db.prepare("SELECT DISTINCT r.person_id FROM registrations r JOIN guest_lists g ON g.id = r.list_id WHERE g.event_id = ?").all(eventId) as {
      person_id: string
    }[]).map((r) => r.person_id),
  )
  const done = new Set(followUpStatus(eventId).people)
  const doNotContact = doNotContactIds()
  const people = new Map((db.prepare("SELECT id, name, email FROM people").all() as { id: string; name: string; email: string }[]).map((p) => [p.id, p]))
  const recipients: Recipient[] = []
  for (const id of new Set(ids as string[])) {
    const p = people.get(id)
    if (!p?.email || !registered.has(id) || doNotContact.has(id) || done.has(id)) continue
    recipients.push({ personId: id, name: p.name, email: p.email, key: `e:${p.email.toLowerCase()}` })
  }
  if (!recipients.length) throw new HttpError(400, "Nobody left to follow up in this group.")
  const sendId = randomUUID()
  const now = new Date().toISOString()
  tx(() => {
    db.prepare("INSERT INTO email_sends (id, event_id, kind, subject, body, recipient_count, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      sendId,
      eventId,
      `follow-up:${tier}`,
      template.subject,
      template.body,
      recipients.length,
      now,
    )
    const insert = db.prepare(
      `INSERT INTO email_messages (id, send_id, event_id, key, name, email, subject, body, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const r of recipients) insert.run(randomUUID(), sendId, eventId, r.key, r.name, r.email, render(template.subject, ev, r), render(template.body, ev, r), now)
  })
  return { sendId, recipients: recipients.length, ...followUpStatus(eventId) }
}

/** Record a guest's answer from the RSVP page. Body: { answer: 'yes' | 'no' }. */
export function answerRsvp(id: string, body: Record<string, unknown>) {
  const answer = body.answer
  if (answer !== "yes" && answer !== "no") throw new HttpError(400, "answer must be yes or no.")
  const m = db.prepare("SELECT event_id, key FROM email_messages WHERE id = ?").get(id) as { event_id: string; key: string } | undefined
  if (!m) throw new HttpError(404, "This invitation link isn’t valid.")
  db.prepare(
    `INSERT INTO event_rsvps (event_id, key, answer, answered_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (event_id, key) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at`,
  ).run(m.event_id, m.key, answer, new Date().toISOString())
  return getMessage(id)
}
