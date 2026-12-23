import { createServer, type IncomingMessage, type ServerResponse } from "node:http"

import {
  HttpError,
  createEvent,
  createGuestList,
  deleteEvent,
  setHeadcount,
  deleteGuestList,
  getGuestList,
  getInvites,
  previewGuestList,
  putInvites,
  updateEvent,
  updateGuestList,
  listEvents,
  listGuestLists,
} from "./api.ts"
import { forgetPerson, listPeople, listRemoved, purgeRemoved, removePerson, restorePerson, isPersonGroupField, setPersonGroup, isSpeakerField, setSpeaker, isPersonLabelField, setPersonLabel, tagPeople, checkIn, undoCheckIn, rsvpGuests } from "./people.ts"
import { listClassifications, overrideClassification, parseKind, runStatus, startRun } from "./classify.ts"
import { listCareerMoves } from "./career-moves.ts"
import { db, dbPath } from "./db.ts"
import { getSetting, putSetting } from "./settings.ts"
import { listJobChanges, listRegistrationMoves } from "./signals.ts"
import { logExport, personData, privacyOverview, stripColumns } from "./privacy.ts"
import { allHistory, listAccountPipeline, personHistory, setAccountPipeline, setPeoplePipeline, setPersonPipeline } from "./pipeline.ts"
import { deleteEnrichment, enrichmentStatus, lookupOffer, refreshOffer, listRemovedEnrichments, purgeEnrichments, restoreEnrichments, resumeEnrichment, startEnrichment, stopEnrichment } from "./enrich.ts"
import { dedupeStatus, mergeOrganisations, setOrgOverride, setOrganisationType, startDedupe } from "./organisations.ts"
import { answerRsvp, emailOverview, followUpStatus, getMessage, getSend, previewEmail, sendEmails, sendFollowUps } from "./email.ts"

const PORT = Number(process.env.PORT ?? 3001)
const HOST = "127.0.0.1" // local only: the database holds guests' personal details
const MAX_BODY = 25 * 1024 * 1024

type Handler = (params: string[], body: Record<string, unknown>, query: URLSearchParams) => unknown

const routes: [method: string, pattern: RegExp, handler: Handler][] = [
  ["GET", /^\/api\/events$/, () => listEvents()],
  ["POST", /^\/api\/events$/, (_, body) => createEvent(body)],
  ["PATCH", /^\/api\/events\/([\w-]+)$/, ([id], body) => updateEvent(id, body)],
  ["DELETE", /^\/api\/events\/([\w-]+)$/, ([id]) => deleteEvent(id)],
  ["PUT", /^\/api\/events\/([\w-]+)\/headcount$/, ([id], body) => setHeadcount(id, body)],
  // Check someone in at the door: { personId } → { personId, name, checkedInAt, already, luma }.
  // They must be on the guest list: registered, or said yes on Leader's RSVP page.
  ["POST", /^\/api\/events\/([\w-]+)\/checkins$/, ([id], body) => {
    const personId = typeof body.personId === "string" ? body.personId : ""
    if (!personId) throw new HttpError(400, "personId is required.")
    const result = checkIn(id, personId)
    if (!result) throw new HttpError(404, "That person isn't on this event's guest list.")
    const { name } = db.prepare("SELECT name FROM people WHERE id = ?").get(personId) as { name: string }
    return { personId, name, ...result }
  }],
  ["DELETE", /^\/api\/events\/([\w-]+)\/checkins\/([\w-]+)$/, ([id, personId]) => {
    if (!undoCheckIn(id, personId)) throw new HttpError(404, "Person not found.")
    return { personId, checkedInAt: null }
  }],
  // People who said yes on Leader's RSVP page, for the Check-in list: [{ personId, checkedInAt }].
  ["GET", /^\/api\/events\/([\w-]+)\/rsvp-guests$/, ([id]) => rsvpGuests(id)],
  ["GET", /^\/api\/events\/([\w-]+)\/guests$/, ([id]) => getInvites(id)],
  ["PUT", /^\/api\/events\/([\w-]+)\/guests$/, ([id], body) => putInvites(id, body)],
  // Guest emails (demo outbox: nothing is delivered).
  ["GET", /^\/api\/events\/([\w-]+)\/emails$/, ([id]) => emailOverview(id)],
  ["POST", /^\/api\/events\/([\w-]+)\/emails$/, ([id], body) => sendEmails(id, body)],
  // Follow-ups after an event, by tier (demo outbox): who's had one, and send to one tier.
  ["GET", /^\/api\/events\/([\w-]+)\/follow-ups$/, ([id]) => followUpStatus(id)],
  ["POST", /^\/api\/events\/([\w-]+)\/follow-ups$/, ([id], body) => sendFollowUps(id, body)],
  ["POST", /^\/api\/events\/([\w-]+)\/emails\/preview$/, ([id], body) => previewEmail(id, body)],
  ["GET", /^\/api\/events\/([\w-]+)\/emails\/([\w-]+)$/, ([id, sendId]) => getSend(id, sendId)],
  ["GET", /^\/api\/emails\/([\w-]+)$/, ([id]) => getMessage(id)],
  ["POST", /^\/api\/emails\/([\w-]+)\/rsvp$/, ([id], body) => answerRsvp(id, body)],
  ["GET", /^\/api\/guest-lists$/, () => listGuestLists()],
  ["POST", /^\/api\/guest-lists$/, (_, body) => createGuestList(body)],
  ["POST", /^\/api\/guest-lists\/preview$/, (_, body) => previewGuestList(body)],
  ["GET", /^\/api\/guest-lists\/([\w-]+)$/, ([id]) => getGuestList(id)],
  ["PATCH", /^\/api\/guest-lists\/([\w-]+)$/, ([id], body) => updateGuestList(id, body)],
  ["DELETE", /^\/api\/guest-lists\/([\w-]+)$/, ([id]) => deleteGuestList(id)],
  ["GET", /^\/api\/people$/, () => listPeople()],
  ["GET", /^\/api\/people\/([\w-]+)$/, ([id]) => {
    const person = listPeople().find((p) => p.id === id)
    if (!person) throw new HttpError(404, "Person not found.")
    return person
  }],
  // Removing a person moves them to the recycle bin; nothing is deleted.
  ["DELETE", /^\/api\/people\/([\w-]+)$/, ([id]) => {
    const removed = removePerson(id)
    if (!removed) throw new HttpError(404, "Person not found.")
    return removed
  }],
  // Per-person values set by hand: seniority or role ({ seniority | roleGroup: "<group>" }, or null for
  // automatic), speaker scouting ({ speakerStatus: "asked" | "yes" | "no" | "notFit" | null } or { speakerNote }),
  // or the organiser's own labels ({ tags: string[] } or { note }).
  ["PATCH", /^\/api\/people\/([\w-]+)$/, ([id], body) => {
    const group = Object.keys(body).find(isPersonGroupField)
    const speaker = Object.keys(body).find(isSpeakerField)
    const label = Object.keys(body).find(isPersonLabelField)
    if (!group && !speaker && !label) throw new HttpError(400, "Nothing to update.")
    let person
    try {
      person = group
        ? setPersonGroup(id, group, body[group])
        : speaker
          ? setSpeaker(id, speaker, body[speaker])
          : setPersonLabel(id, label!, body[label!])
    } catch (err) {
      throw new HttpError(400, (err as Error).message)
    }
    if (!person) throw new HttpError(404, "Person not found.")
    return person
  }],
  // Add / remove tags for many people: { ids, add?: string[], remove?: string[] } → { changed }.
  ["POST", /^\/api\/people\/tags$/, (_, body) => {
    try {
      return tagPeople(body)
    } catch (err) {
      throw new HttpError(400, (err as Error).message)
    }
  }],
  // Sales pipeline, kept in Leader (no CRM). People: { stage?, owner?, followUp?, note? } → the person.
  ["PUT", /^\/api\/pipeline\/people\/([\w-]+)$/, ([id], body) => setPersonPipeline(id, body)],
  ["GET", /^\/api\/pipeline\/people\/([\w-]+)\/history$/, ([id]) => personHistory(id)],
  // Many people at once: { ids, stage?, owner? } → { changed }.
  ["POST", /^\/api\/pipeline\/people$/, (_, body) => setPeoplePipeline(body)],
  // Accounts (companies): list with history; set with { company, stage?, owner?, followUp?, note? }.
  ["GET", /^\/api\/pipeline\/accounts$/, () => listAccountPipeline()],
  // Every pipeline change by person id and by account, oldest first (for Event impact).
  ["GET", /^\/api\/pipeline\/history$/, () => allHistory()],
  ["PUT", /^\/api\/pipeline\/accounts$/, (_, body) => setAccountPipeline(body)],
  // The organiser's settings (e.g. the ideal customer profile for scoring): { value } or { value: null }.
  ["GET", /^\/api\/settings\/([\w-]+)$/, ([key]) => getSetting(key)],
  ["PUT", /^\/api\/settings\/([\w-]+)$/, ([key], body) => putSetting(key, body)],
  // Career moves: what people typed at each event, next to their current job (career history).
  ["GET", /^\/api\/career-moves$/, () => listCareerMoves()],
  ["GET", /^\/api\/recycle-bin$/, () => listRemoved()],
  // Privacy: overview and log, export logging, stripping unused sensitive columns,
  // a person's data on request, and forgetting a person for good.
  ["GET", /^\/api\/privacy$/, () => privacyOverview()],
  ["POST", /^\/api\/privacy\/exports$/, (_, body) => logExport(body)],
  ["POST", /^\/api\/privacy\/strip$/, (_, body) => stripColumns(body)],
  ["GET", /^\/api\/people\/([\w-]+)\/data$/, ([id]) => personData(id)],
  ["POST", /^\/api\/people\/([\w-]+)\/forget$/, ([id]) => {
    const forgotten = forgetPerson(id)
    if (!forgotten) throw new HttpError(404, "Person not found.")
    return forgotten
  }],
  ["POST", /^\/api\/recycle-bin\/([\w-]+)\/restore$/, ([id]) => {
    if (!restorePerson(id)) throw new HttpError(404, "Not in the recycle bin.")
  }],
  // Permanent: deletes their saved details and their rows in the stored guest lists.
  ["DELETE", /^\/api\/recycle-bin\/([\w-]+)$/, ([id]) => {
    const purged = purgeRemoved(id)
    if (!purged) throw new HttpError(404, "Not in the recycle bin.")
    return purged
  }],
  // Enriched data in the recycle bin: list, restore, delete for good.
  ["GET", /^\/api\/recycle-bin\/enrichment$/, () => listRemovedEnrichments()],
  ["POST", /^\/api\/recycle-bin\/enrichment\/([\w-]+)\/restore$/, ([id]) => {
    const r = restoreEnrichments(id)
    if (!r) throw new HttpError(404, "Not in the recycle bin.")
    return r
  }],
  ["DELETE", /^\/api\/recycle-bin\/enrichment\/([\w-]+)$/, ([id]) => {
    const r = purgeEnrichments(id)
    if (!r) throw new HttpError(404, "Not in the recycle bin.")
    return r
  }],
  ["GET", /^\/api\/classifications$/, (_, __, q) => listClassifications(parseKind(q.get("kind")))],
  ["PATCH", /^\/api\/classifications$/, (_, body) => overrideClassification(body)],
  ["POST", /^\/api\/classifications\/run$/, (_, body) => startRun(body)],
  // Person enrichment with treg: status and counts, start a run ({ sample?, ids?, retry?, refresh?, only? }) or stop it,
  // move results to the recycle bin (all, or one person's).
  ["GET", /^\/api\/enrichment$/, () => enrichmentStatus()],
  ["POST", /^\/api\/enrichment\/run$/, (_, body) => startEnrichment(body)],
  // Lookups 30+ days old that could be refreshed, and what it would cost (spends nothing).
  ["GET", /^\/api\/enrichment\/refresh-offer$/, () => refreshOffer()],
  // Job changes noticed on repeat lookups, newest first (for Signals).
  ["GET", /^\/api\/signals\/job-changes$/, () => listJobChanges()],
  ["GET", /^\/api\/signals\/registration-moves$/, () => listRegistrationMoves()],
  // Who on a just-imported guest list hasn't been looked up, and what it would cost (spends nothing).
  ["GET", /^\/api\/guest-lists\/([\w-]+)\/lookup-offer$/, ([id]) => lookupOffer(id)],
  ["POST", /^\/api\/enrichment\/stop$/, () => stopEnrichment()],
  ["DELETE", /^\/api\/enrichment$/, () => deleteEnrichment()],
  ["DELETE", /^\/api\/enrichment\/([\w-]+)$/, ([personId]) => deleteEnrichment(personId)],
  ["GET", /^\/api\/classifications\/run$/, () => runStatus() ?? { running: false }],
  // Organisation spellings merged into companies: ask Jev about likely pairs ({ "sample": n } for a dry run).
  ["POST", /^\/api\/organisations\/dedupe$/, (_, body) => startDedupe(body)],
  ["GET", /^\/api\/organisations\/dedupe$/, () => dedupeStatus() ?? { running: false }],
  // By hand: { name, joins: "" } keeps a name on its own, { name, joins: "<other name>" } merges it, joins: null undoes.
  ["PUT", /^\/api\/organisations\/override$/, (_, body) => setOrgOverride(body)],
  // Merge one organisation into another by hand: { from, into } → { merged, company, undo }.
  ["POST", /^\/api\/organisations\/merge$/, (_, body) => mergeOrganisations(body)],
  // An organisation's type set by hand for all its spellings: { company, label } (null = automatic).
  ["PUT", /^\/api\/organisations\/type$/, (_, body) => setOrganisationType(body)],
]

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, "Request body is too large.")
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed
  } catch {
    // fall through
  }
  throw new HttpError(400, "Body must be a JSON object.")
}

function send(res: ServerResponse, status: number, data?: unknown) {
  if (data === undefined) {
    res.writeHead(status).end()
    return
  }
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  const method = req.method ?? "GET"
  try {
    const matches = routes.filter(([, pattern]) => pattern.test(url.pathname))
    if (!matches.length) throw new HttpError(404, "Not found.")
    const route = matches.find(([m]) => m === method)
    if (!route) throw new HttpError(405, "Method not allowed.")

    const params = route[1].exec(url.pathname)!.slice(1)
    const body = method === "POST" || method === "PATCH" || method === "PUT" ? await readJson(req) : {}
    const result = await route[2](params, body, url.searchParams)
    send(res, result === undefined ? 204 : method === "POST" ? 201 : 200, result)
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message })
    console.error(err)
    send(res, 500, { error: "Something went wrong." })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Leader API on http://${HOST}:${PORT} (database: ${dbPath})`)
  resumeEnrichment() // an enrichment run a restart cut off carries on
})
