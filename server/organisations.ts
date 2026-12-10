import { noul } from "@typesafe-ai/sdk"

import { HttpError } from "./api.ts"
import { KINDS, classifyNewValues, getClient, normalise } from "./classify.ts"
import { currentProfiles } from "./current-jobs.ts"
import { db, tx } from "./db.ts"

/**
 * Organisation names people typed, merged into one name per company.
 *
 * 1. Locally: names that differ only by case, punctuation, spacing, legal
 *    suffixes ("Pvt Ltd", "Inc") or a trailing "India" share a group key.
 * 2. Likely pairs of groups (an acronym of the other, the same distinctive first
 *    word, a first word one letter apart, or one the start of the other) are asked to Jev once: "are these
 *    the same organisation?" Only the two organisation names are sent. Answers
 *    are cached in org_matches; pairs Jev is at least SAME_MIN sure of merge.
 * 3. Choices made by hand (org_overrides) win: a name kept on its own is never
 *    merged.
 *
 * Each company is shown under its most common spelling.
 */

/** Merge two groups when Jev is at least this sure they're the same organisation. */
export const SAME_MIN = 0.8

const QUESTION =
  "Are these two names for the same organisation? Answer yes for different spellings, abbreviations or acronyms, legal names, " +
  "and local offices or divisions of one company (for example 'TCS' and 'Tata Consultancy Services', or 'Dell' and 'Dell Technologies'). " +
  "Answer no for different companies that happen to share a word, and for different colleges or universities, even when they belong to the same group."

const LEGAL = /\b(pvt|private|ltd|limited|llp|llc|inc|incorporated|corp|corporation|co|company|plc|gmbh|the)\b/g

/** Words of a name with punctuation and legal suffixes removed: "IBM India Pvt. Ltd" → ["ibm"]. */
function words(name: string) {
  return siteName(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(LEGAL, " ")
    .replace(/\s+/g, " ")
    .replace(/(?<!\bof) india\b/g, " ") // "Amazon India" is Amazon; "Bank of India" keeps its name
    .trim()
    .split(" ")
    .filter(Boolean)
}

/** "https://www.paruluniversity.ac.in/" → "paruluniversity": a website typed as the organisation. */
function siteName(name: string) {
  const site = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\.(?:com|in|ai|io|co|org|net|dev|tech|ac|edu)\b[\w./-]*$/i.exec(name.trim())
  return site ? site[1] : name
}

/** Local group key: the words run together, so "Thought Works" and "ThoughtWorks" match. */
export const groupKey = (name: string) => words(name).join("") || normalise(name)

interface Group {
  key: string
  words: string[]
  /** Most common spelling in the group; what Jev is shown. */
  spelling: string
  people: number
}

/** Every organisation name in use (where people work now, once enriched): normalised name → spelling counts. */
function namesInUse() {
  const names = new Map<string, Map<string, number>>()
  for (const { organisation } of currentProfiles().filter((p) => p.organisation)) {
    const n = normalise(organisation)
    if (!n) continue
    const spellings = names.get(n) ?? new Map<string, number>()
    spellings.set(organisation.trim(), (spellings.get(organisation.trim()) ?? 0) + 1)
    names.set(n, spellings)
  }
  return names
}

const mostCommon = (counts: Map<string, number>) =>
  [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0][0]

function loadGroups() {
  const spellingsByGroup = new Map<string, Map<string, number>>()
  for (const [n, spellings] of namesInUse()) {
    const key = groupKey(n)
    const all = spellingsByGroup.get(key) ?? new Map<string, number>()
    for (const [s, c] of spellings) all.set(s, (all.get(s) ?? 0) + c)
    spellingsByGroup.set(key, all)
  }
  const groups = new Map<string, Group>()
  for (const [key, spellings] of spellingsByGroup) {
    const spelling = mostCommon(spellings)
    groups.set(key, { key, words: words(spelling), spelling, people: [...spellings.values()].reduce((a, b) => a + b, 0) })
  }
  return groups
}

/** Words too common to suggest two organisations are related. */
const GENERIC = new Set(
  ("data tech technology technologies solutions solution services service software systems global labs lab consulting consultancy " +
    "group digital analytics ai cloud info infotech it institute university college school of and for international innovations " +
    "networks network ventures enterprises india bank national new first smart").split(" "),
)

/** One substitution, insertion or deletion apart ("dayanand" / "dayananda"). */
function oneEditApart(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1)
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/** Pairs of groups worth asking Jev about, as [a, b] keys with a < b. */
function candidatePairs(groups: Map<string, Group>) {
  const pairs = new Map<string, [string, string]>()
  const add = (x: string, y: string) => {
    if (x === y) return
    const [a, b] = x < y ? [x, y] : [y, x]
    pairs.set(`${a}\n${b}`, [a, b])
  }
  const byFirst = new Map<string, string[]>()
  const byAcronym = new Map<string, string[]>()
  for (const g of groups.values()) {
    const first = g.words[0]
    if (first && first.length >= 3 && !GENERIC.has(first)) byFirst.set(first, [...(byFirst.get(first) ?? []), g.key])
    const initials = g.words.filter((w) => !["and", "of", "for"].includes(w)).map((w) => w[0]).join("")
    if (g.words.length >= 2 && initials.length >= 2) byAcronym.set(initials, [...(byAcronym.get(initials) ?? []), g.key])
  }
  // The same distinctive first word: "Dell" / "Dell Technologies".
  for (const keys of byFirst.values()) for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) add(keys[i], keys[j])
  // First words one letter apart: "Dayanand Sagar…" / "Dayananda Sagar…".
  const firsts = [...byFirst.keys()].filter((w) => w.length >= 5)
  for (let i = 0; i < firsts.length; i++)
    for (let j = i + 1; j < firsts.length; j++)
      if (oneEditApart(firsts[i], firsts[j])) for (const a of byFirst.get(firsts[i])!) for (const b of byFirst.get(firsts[j])!) add(a, b)
  // One run together at the start of the other: "HCL" / "HCLTech".
  const keys = [...groups.keys()].sort()
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (k.length < 3 || GENERIC.has(k)) continue
    for (let j = i + 1; j < keys.length && keys[j].startsWith(k); j++) add(k, keys[j])
  }
  // An acronym of the other: "TCS" / "Tata Consultancy Services".
  for (const g of groups.values()) if (g.words.length === 1) for (const other of byAcronym.get(g.words[0]) ?? []) add(g.key, other)
  return [...pairs.values()]
}

const initials = (g: Group) => g.words.filter((w) => !["and", "of", "for"].includes(w)).map((w) => w[0]).join("")

/** The acronym side of a pair matched by acronym ("tcs" for TCS / Tata Consultancy Services), or null. */
function acronymSide(a: Group, b: Group) {
  if (a.words.length === 1 && b.words.length >= 2 && initials(b) === a.words[0]) return a.key
  if (b.words.length === 1 && a.words.length >= 2 && initials(a) === b.words[0]) return b.key
  return null
}

// ---------- Company names ----------

/**
 * The company each organisation name belongs to: normalised name → display
 * name. Names nobody else shares map to their own most common spelling.
 */
export function companyNames() {
  const names = namesInUse()
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    let r = k
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!
    return r
  }
  const union = (a: string, b: string) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(rb, ra)
  }
  const groups = loadGroups()
  const matches = (db.prepare("SELECT a, b FROM org_matches WHERE same >= ?").all(SAME_MIN) as { a: string; b: string }[]).filter(
    (m) => groups.has(m.a) && groups.has(m.b),
  )
  // Acronyms are ambiguous ("MT" could be any of several "M… Technologies"), so they're merged last,
  // and only when every company the acronym matched turned out to be the same one.
  const acronymLinks = new Map<string, string[]>()
  for (const m of matches) {
    const side = acronymSide(groups.get(m.a)!, groups.get(m.b)!)
    if (side) acronymLinks.set(side, [...(acronymLinks.get(side) ?? []), side === m.a ? m.b : m.a])
    else union(m.a, m.b)
  }
  for (const [acronym, others] of acronymLinks) {
    if (new Set(others.map(find)).size === 1) union(others[0], acronym)
  }

  const overrides = new Map(
    (db.prepare("SELECT name, joins FROM org_overrides").all() as { name: string; joins: string }[]).map((r) => [r.name, r.joins]),
  )
  // Which company (union root) each name is in; a name kept on its own gets a root of its own.
  const rootOf = (n: string, seen = new Set<string>()): string => {
    const o = overrides.get(n)
    if (o === "") return `own:${n}`
    if (o && !seen.has(o)) return rootOf(o, seen.add(n))
    return find(groupKey(n))
  }
  const spellingsByRoot = new Map<string, Map<string, number>>()
  const roots = new Map<string, string>()
  for (const [n, spellings] of names) {
    const root = rootOf(n)
    roots.set(n, root)
    const all = spellingsByRoot.get(root) ?? new Map<string, number>()
    for (const [s, c] of spellings) all.set(s, (all.get(s) ?? 0) + c)
    spellingsByRoot.set(root, all)
  }
  const label = new Map([...spellingsByRoot].map(([root, spellings]) => [root, mostCommon(spellings)]))
  return new Map([...roots].map(([n, root]) => [n, label.get(root)!]))
}

/**
 * Keep an organisation name on its own (joins = ""), put it with another
 * name's company (joins = that name), or go back to automatic (joins = null).
 */
export function setOrgOverride(body: Record<string, unknown>) {
  const name = normalise(typeof body.name === "string" ? body.name : "")
  if (!name) throw new HttpError(400, "name is required.")
  if (body.joins === null) {
    db.prepare("DELETE FROM org_overrides WHERE name = ?").run(name)
  } else if (typeof body.joins === "string") {
    const joins = normalise(body.joins)
    if (joins === name) throw new HttpError(400, "A name can't join itself.")
    db.prepare(
      "INSERT INTO org_overrides (name, joins, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET joins = excluded.joins, updated_at = excluded.updated_at",
    ).run(name, joins, new Date().toISOString())
  } else {
    throw new HttpError(400, "joins must be a name, \"\" to keep it on its own, or null for automatic.")
  }
  return { name, company: companyNames().get(name) ?? null }
}

/** Every organisation name (normalised) that belongs to a company, by its display name. */
function namesOf(company: string) {
  return [...companyNames()].filter(([, c]) => c === company).map(([n]) => n)
}

/**
 * Merge one organisation into another by hand: every name in `from` joins `into`.
 * Body: { from, into } (display names). Returns the overrides it replaced, so it can be undone
 * with PUT /api/organisations/override for each.
 */
export function mergeOrganisations(body: Record<string, unknown>) {
  const from = typeof body.from === "string" ? body.from : ""
  const into = typeof body.into === "string" ? body.into : ""
  if (!from || !into) throw new HttpError(400, "from and into are required.")
  if (from === into) throw new HttpError(400, "Pick a different organisation to merge.")
  const moving = namesOf(from)
  const target = namesOf(into)[0]
  if (!moving.length) throw new HttpError(404, `No organisation called “${from}”.`)
  if (!target) throw new HttpError(404, `No organisation called “${into}”.`)
  const overrides = new Map(
    (db.prepare("SELECT name, joins FROM org_overrides").all() as { name: string; joins: string }[]).map((r) => [r.name, r.joins]),
  )
  const before = moving.map((name) => ({ name, joins: overrides.has(name) ? overrides.get(name)! : null }))
  const upsert = db.prepare(
    "INSERT INTO org_overrides (name, joins, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET joins = excluded.joins, updated_at = excluded.updated_at",
  )
  const now = new Date().toISOString()
  tx(() => {
    for (const name of moving) if (name !== target) upsert.run(name, target, now)
  })
  return { merged: moving.length, company: companyNames().get(target) ?? into, undo: before }
}

/**
 * Set an organisation's type by hand for every name it's written as, or (label null) go back to
 * automatic, which asks Jev again for those names. Body: { company, label }.
 */
export function setOrganisationType(body: Record<string, unknown>) {
  const company = typeof body.company === "string" ? body.company : ""
  const label = body.label
  if (!company) throw new HttpError(400, "company is required.")
  if (label !== null && !(typeof label === "string" && label in KINDS.org.labels)) {
    throw new HttpError(400, `label must be null or one of: ${Object.keys(KINDS.org.labels).join(", ")}.`)
  }
  const names = namesOf(company)
  if (!names.length) throw new HttpError(404, `No organisation called “${company}”.`)
  const now = new Date().toISOString()
  const set = db.prepare(
    `INSERT INTO classifications (kind, input, label, confidence, source, model, classified_at)
     VALUES ('org', ?, ?, NULL, 'manual', '', ?)
     ON CONFLICT (kind, input) DO UPDATE SET label = excluded.label, confidence = NULL, source = 'manual',
       model = '', classified_at = excluded.classified_at`,
  )
  const clear = db.prepare("DELETE FROM classifications WHERE kind = 'org' AND input = ? AND source = 'manual'")
  tx(() => {
    for (const n of names) {
      if (label === null) clear.run(n)
      else set.run(n, label, now)
    }
  })
  if (label === null) classifyNewValues() // re-ask Jev for the names that lost their label
  return { company, names: names.length, label }
}

// ---------- Jev run ----------

interface DedupeStatus {
  running: boolean
  total: number
  done: number
  failed: number
  /** Pairs Jev was at least SAME_MIN sure about, so far in this run. */
  same: number
  lastError: string | null
  startedAt: string
  finishedAt: string | null
}

let run: DedupeStatus | null = null
export const dedupeStatus = () => run

/**
 * Ask Jev about every likely pair not asked before (with `sample`, only that
 * many, to check quality first). Returns immediately; progress is in dedupeStatus().
 */
export function startDedupe(body: Record<string, unknown>) {
  const sample = body.sample === undefined || body.sample === null ? null : Number(body.sample)
  if (sample !== null && !(Number.isInteger(sample) && sample > 0)) throw new HttpError(400, "sample must be a whole number above 0.")
  if (run?.running) throw new HttpError(409, "Organisations are already being checked.")
  const api = getClient()
  const groups = loadGroups()
  const asked = new Set((db.prepare("SELECT a, b FROM org_matches").all() as { a: string; b: string }[]).map((r) => `${r.a}\n${r.b}`))
  let pending = candidatePairs(groups).filter(([a, b]) => !asked.has(`${a}\n${b}`))
  if (sample !== null) pending = pending.sort(() => Math.random() - 0.5).slice(0, sample)

  run = { running: true, total: pending.length, done: 0, failed: 0, same: 0, lastError: null, startedAt: new Date().toISOString(), finishedAt: null }
  const status = run
  const save = db.prepare(
    `INSERT INTO org_matches (a, b, same, model, checked_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (a, b) DO UPDATE SET same = excluded.same, model = excluded.model, checked_at = excluded.checked_at`,
  )

  const askOne = async ([a, b]: [string, string]) => {
    try {
      const { answers, model } = await api.systemOne({
        // Only the two organisation names leave this computer.
        state: { organisation_1: groups.get(a)!.spelling, organisation_2: groups.get(b)!.spelling },
        questions: { same: noul(QUESTION) },
      })
      save.run(a, b, answers.same.noul, model, new Date().toISOString())
      if (answers.same.noul >= SAME_MIN) status.same++
    } catch (err) {
      status.failed++
      status.lastError = err instanceof Error ? err.message : String(err)
    } finally {
      status.done++
    }
  }

  void (async () => {
    const queue = [...pending]
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let p = queue.shift(); p; p = queue.shift()) await askOne(p)
      }),
    )
    status.running = false
    status.finishedAt = new Date().toISOString()
    console.log(`Checked ${status.done - status.failed} of ${status.total} organisation pairs: ${status.same} the same (${status.failed} failed).`)
  })()

  return status
}

/** After an import, check new likely pairs in the background, once organisations have been checked before. */
export function dedupeNewOrganisations() {
  if (!process.env.TYPESAFE_API_KEY || run?.running) return
  if (!db.prepare("SELECT 1 FROM org_matches LIMIT 1").get()) return
  try {
    startDedupe({})
  } catch (err) {
    console.error("Couldn't check new organisations:", err instanceof Error ? err.message : err)
  }
}
