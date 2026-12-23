import { useMemo, useState } from "react"
import { toast } from "react-toastify"
import { BriefcaseIcon, CircleDotIcon, DownloadIcon, ExternalLinkIcon, GaugeIcon, MicIcon, SearchIcon, StickyNoteIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import { FacetFilter } from "@/components/facet-filter"
import { InfoTip } from "@/components/info-tip"
import { PersonSheet } from "@/components/person-sheet"
import { TopicPicker } from "@/components/topic-picker"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { todayISO, type LeaderEvent, type Speaker } from "@/lib/events"
import { SPEAKERS_INFO, SPEAKER_RECENT_INFO, SPEAKER_SCORE_INFO } from "@/lib/feature-info"
import { allTags, NOT_SPECIFIED, facetKey, groupFacet, usePeople, type FacetOption, type Person, type SpeakerStatus } from "@/lib/people"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { WINDOWS, monthsAgoISO, speakerSearchLinks } from "@/lib/speaker-search"
import { allTopics, personTopics } from "@/lib/topics"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/pages/events-page"

const STATUS_LABELS: Record<SpeakerStatus, string> = { asked: "Asked", yes: "Said yes", no: "Said no", notFit: "Not a fit" }
const NOT_ASKED = "none"
/** Filter value for people who have spoken (or are booked to speak) at one of your events. */
const SPOKEN = "spoken"

/** Points for seniority: people with experience to share. */
const SENIORITY_POINTS: Record<string, number> = {
  "Executive/Founder": 3,
  "Senior/Lead engineer": 3,
  Manager: 2,
  "Product/DevRel": 2,
  Engineer: 1,
}
const MAX_RETURNING = 4
const POINTS_PER_TOPIC = 2
const MAX_TOPIC_POINTS = 6
const PAGE = 100

const monthYear = (date: string) => new Date(date + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })

/** "Shubham Satish Baldava" → "shubham baldava", the same name key the server uses to spot duplicates. */
function nameKey(name: string) {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  return words.length < 2 ? "" : `${words[0]} ${words[words.length - 1]}`
}

interface Talk {
  event: LeaderEvent
  talk: string
}

/**
 * Who has spoken at (or is booked for) which events, matched from each event's
 * speaker list by name. When two people share a name, the speaker's organisation
 * decides; if it still can't, the speaker isn't matched to anyone.
 */
function findTalks(people: Person[], events: LeaderEvent[]) {
  const byName = new Map<string, Person[]>()
  for (const p of people) {
    const k = nameKey(p.name)
    if (k) byName.set(k, [...(byName.get(k) ?? []), p])
  }
  const byPerson = new Map<string, Talk[]>()
  const all: EventTalk[] = []
  for (const e of events) {
    for (const s of e.speakers) {
      let found = byName.get(nameKey(s.name)) ?? []
      if (found.length > 1) found = found.filter((p) => s.organisation && [p.organisation, p.registeredOrganisation].some((o) => facetKey(o) === facetKey(s.organisation)))
      const person = found.length === 1 ? found[0] : null
      all.push({ event: e, talk: s.talk, speaker: s, person })
      if (!person) continue
      const id = person.id
      if (!byPerson.get(id)?.some((t) => t.event.id === e.id)) byPerson.set(id, [...(byPerson.get(id) ?? []), { event: e, talk: s.talk }])
    }
  }
  for (const list of byPerson.values()) list.sort((a, b) => (b.event.date ?? "").localeCompare(a.event.date ?? ""))
  all.sort((a, b) => (b.event.date ?? "").localeCompare(a.event.date ?? ""))
  return { byPerson, all }
}

/** One speaker slot on an event's page; `person` is who they are on the master list, if known. */
interface EventTalk extends Talk {
  speaker: Speaker
  person: Person | null
}

/**
 * Whether a talk is on one of these topics: its title mentions the topic. A
 * talk without a title counts if its event was tagged with the topic. No
 * topics means any talk counts.
 */
function onTopic(t: Talk, topics: string[]) {
  if (!topics.length) return true
  const title = t.talk.toLowerCase()
  // Talk titles often drop the "Apache" ("Iceberg Readiness"), so that matches "Apache Iceberg" too.
  if (title) return topics.some((topic) => title.includes(topic.toLowerCase().replace(/^apache\s+/, "")))
  const tags = new Set(t.event.topics.map((x) => x.toLowerCase()))
  return topics.some((topic) => tags.has(topic.toLowerCase()))
}

interface Candidate {
  person: Person
  score: number
  reasons: string[]
  /** Past dated events they got a place at (waitlisted doesn't count). */
  came: number
  interests: string[]
  talks: Talk[]
}

function score(p: Person, came: number, interests: string[], topics: string[]) {
  const reasons: string[] = []
  let points = 0
  const s = SENIORITY_POINTS[p.seniority ?? ""] ?? 0
  if (s) {
    points += s
    reasons.push(p.seniority!)
  }
  if (came) {
    points += Math.min(came, MAX_RETURNING)
    reasons.push(`Came to ${came} ${came === 1 ? "event" : "events"}`)
  }
  const wanted = new Set(topics.map((t) => t.toLowerCase()))
  const overlap = interests.filter((t) => wanted.has(t.toLowerCase()))
  if (overlap.length) {
    points += Math.min(overlap.length * POINTS_PER_TOPIC, MAX_TOPIC_POINTS)
    reasons.push(`Into ${overlap.slice(0, 2).join(", ")}${overlap.length > 2 ? ` +${overlap.length - 2}` : ""}`)
  }
  return { score: points, reasons }
}

/**
 * Speaker Scout: likely speakers among the people who come to your events,
 * ranked by seniority, how often they come and interest in the topics you pick.
 * Computed in the browser; only the status and note set by hand are saved.
 */
export function SpeakersPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [edited, setEdited] = useState<Map<string, Person>>(new Map())
  const all = useMemo(() => people?.map((p) => edited.get(p.id) ?? p) ?? null, [people, edited])

  const today = todayISO()
  const nextEvent = useMemo(
    () => events.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? null,
    [events, today],
  )
  const [chosenTopics, setTopics] = useState<string[] | null>(null)
  const topics = useMemo(() => chosenTopics ?? nextEvent?.topics ?? [], [chosenTopics, nextEvent])

  const [query, setQuery] = useState("")
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [seniorities, setSeniorities] = useState<Set<string>>(new Set())
  const [statuses, setStatuses] = useState<Set<string>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<Person | null>(null)
  const [months, setMonths] = useState(6)
  const [spokeRecently, setSpokeRecently] = useState(false)
  const [showAllTalks, setShowAllTalks] = useState(false)

  const talks = useMemo(() => (all ? findTalks(all, events) : null), [all, events])
  const since = monthsAgoISO(months)
  const inWindow = (t: Talk) => !!t.event.date && t.event.date >= since && t.event.date < today
  const recentTalks = (talks?.all ?? []).filter((t) => inWindow(t) && onTopic(t, topics))
  const searchLinks = speakerSearchLinks(topics, months)

  const candidates = useMemo(() => {
    if (!all || !talks) return []
    const past = new Set(events.filter((e) => e.date && e.date < today).map((e) => e.id))
    const eventsById = new Map(events.map((e) => [e.id, e]))
    const out: Candidate[] = []
    for (const p of all) {
      const came = new Set(p.registrations.filter((r) => r.eventId && past.has(r.eventId) && r.status !== "waitlist").map((r) => r.eventId)).size
      const spoke = talks.byPerson.get(p.id) ?? []
      // Candidates come from your audience; anyone you've already asked or who has spoken stays listed too.
      if (!came && !spoke.length && !p.speakerStatus) continue
      const interests = personTopics(p, eventsById).map((t) => t.topic)
      out.push({ person: p, came, interests, talks: spoke, ...score(p, came, interests, topics) })
    }
    return out.sort((a, b) => b.score - a.score || b.came - a.came || a.person.name.localeCompare(b.person.name))
  }, [all, talks, events, today, topics])

  const { shown, roleOptions, seniorityOptions, statusOptions } = useMemo(() => {
    const terms = parseQuery(query)
    const searched = terms
      ? candidates.filter((c) => matches(buildIndex([c.person.name, ...c.person.emails, c.person.organisation, c.person.role]), terms))
      : candidates
    const statusKeys = (c: Candidate) => [c.person.speakerStatus ?? NOT_ASKED, ...(c.talks.length ? [SPOKEN] : [])]
    const filters = {
      role: (c: Candidate) => !roles.size || roles.has(c.person.roleGroup ?? NOT_SPECIFIED),
      seniority: (c: Candidate) => !seniorities.size || seniorities.has(c.person.seniority ?? NOT_SPECIFIED),
      status: (c: Candidate) => !statuses.size || statusKeys(c).some((k) => statuses.has(k)),
      recent: (c: Candidate) =>
        !spokeRecently ||
        c.talks.some((t) => !!t.event.date && t.event.date >= since && t.event.date < today && onTopic(t, topics)),
    }
    const except = (skip: keyof typeof filters) => searched.filter((c) => Object.entries(filters).every(([k, f]) => k === skip || f(c)))
    const counts = new Map<string, number>()
    for (const c of except("status")) for (const k of statusKeys(c)) counts.set(k, (counts.get(k) ?? 0) + 1)
    const statusOptions: FacetOption[] = [
      { key: NOT_ASKED, label: "Not asked yet" },
      ...Object.entries(STATUS_LABELS).map(([key, label]) => ({ key, label })),
      { key: SPOKEN, label: "Has spoken" },
    ].map((o) => ({ ...o, count: counts.get(o.key) ?? 0 }))
    return {
      shown: searched.filter((c) => Object.values(filters).every((f) => f(c))),
      roleOptions: groupFacet(except("role").map((c) => c.person), "roleGroup"),
      seniorityOptions: groupFacet(except("seniority").map((c) => c.person), "seniority"),
      statusOptions,
    }
  }, [candidates, query, roles, seniorities, statuses, spokeRecently, since, today, topics])

  const filtering = query.trim() !== "" || roles.size + seniorities.size + statuses.size > 0 || spokeRecently
  const topicSet = new Set(topics.map((t) => t.toLowerCase()))

  async function save(p: Person, change: { speakerStatus: SpeakerStatus | null } | { speakerNote: string }) {
    try {
      const updated = await api<Person>("PATCH", `/people/${p.id}`, change)
      setEdited((prev) => new Map(prev).set(updated.id, updated))
      if (selected?.id === updated.id) setSelected(updated)
    } catch (err) {
      toast.error(`Couldn’t save: ${(err as Error).message}`)
    }
  }

  function exportCsv() {
    const rows = shown.map((c) => [
      c.person.name,
      c.person.email,
      c.person.organisation,
      c.person.role,
      c.person.roleGroup ?? "",
      c.person.seniority ?? "",
      String(c.came),
      c.interests.slice(0, 5).join("; "),
      String(c.score),
      c.talks.map((t) => t.event.name).join("; "),
      c.person.speakerStatus ? STATUS_LABELS[c.person.speakerStatus] : "",
      c.person.speakerNote,
      c.person.linkedin,
    ])
    downloadCsv(
      "speaker-scout.csv",
      toCSV(
        ["name", "email", "organisation", "role", "role_group", "seniority", "events_came", "interests", "score", "spoke_at", "status", "note", "linkedin"],
        rows,
      ),
    )
    toast.info(`Exported ${rows.length.toLocaleString()} ${rows.length === 1 ? "person" : "people"} to speaker-scout.csv`)
  }

  const header = (
    <PageHeader
      title="Speaker Scout"
      info={SPEAKERS_INFO}
      description="Likely speakers among the people who come to your events, and where things stand with asking them."
    />
  )
  if (error) return <div className="flex flex-col gap-6">{header}<p role="alert" className="text-sm text-destructive">{error}</p></div>
  if (!all) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-muted-foreground">Loading people…</p></div>

  return (
    <div className="flex flex-col gap-4">
      {header}
      <PersonSheet
        person={selected}
        events={events}
        people={all}
        onOpenChange={(open) => !open && setSelected(null)}
        onSetSeniority={async (p, seniority) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { seniority })
          setEdited((prev) => new Map(prev).set(updated.id, updated))
          setSelected(updated)
        }}
        onSetRoleGroup={async (p, roleGroup) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { roleGroup })
          setEdited((prev) => new Map(prev).set(updated.id, updated))
          setSelected(updated)
        }}
        onUpdated={(updated) => {
          setEdited((prev) => new Map(prev).set(updated.id, updated))
          setSelected(updated)
        }}
        tagSuggestions={allTags(all ?? [])}
      />

      <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
        <div className="flex items-center gap-1.5">
          <span className="font-medium">Topics to speak on</span>
          <InfoTip title={SPEAKER_SCORE_INFO.title}>{SPEAKER_SCORE_INFO.body}</InfoTip>
          <span className="text-muted-foreground">
            {chosenTopics === null && nextEvent
              ? `· from ${nextEvent.name}, your next event`
              : !topics.length && "· pick topics to favour people interested in them"}
          </span>
          {chosenTopics !== null && nextEvent && (
            <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setTopics(null)}>
              Use {nextEvent.name}’s topics
            </Button>
          )}
        </div>
        <TopicPicker value={topics} options={allTopics(events)} onChange={setTopics} />

        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-3">
          <span className="font-medium">Who spoke on {topics.length === 1 ? "this topic" : topics.length ? "these topics" : "any topic"}</span>
          <InfoTip title={SPEAKER_RECENT_INFO.title}>{SPEAKER_RECENT_INFO.body}</InfoTip>
          <Select value={String(months)} onValueChange={(v) => setMonths(Number(v))}>
            <SelectTrigger size="sm" className="ml-1" aria-label="Time window">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WINDOWS.map((w) => (
                <SelectItem key={w.months} value={String(w.months)}>
                  {w.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-label="At your events" className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">At your events</h3>
              <Toggle
                variant="outline"
                size="sm"
                className="ml-auto"
                pressed={spokeRecently}
                onPressedChange={setSpokeRecently}
                disabled={!recentTalks.some((t) => t.person)}
                title="Show only the people below who gave one of these talks"
              >
                <MicIcon />
                Only them in the list
              </Toggle>
            </div>
            {recentTalks.length ? (
              <ul className="flex flex-col gap-1.5">
                {(showAllTalks ? recentTalks : recentTalks.slice(0, 4)).map((t, i) => (
                  <li key={i} className="leading-snug">
                    {t.person ? (
                      <button type="button" className="cursor-pointer font-medium hover:underline" onClick={() => setSelected(t.person)}>
                        {t.speaker.name}
                      </button>
                    ) : (
                      <span className="font-medium" title="Not on your master list">
                        {t.speaker.name}
                      </span>
                    )}
                    {t.speaker.organisation && <span className="text-muted-foreground"> · {t.speaker.organisation}</span>}
                    <div className="text-xs text-muted-foreground">
                      {t.talk ? `“${t.talk}” at ` : "At "}
                      {t.event.name}, {monthYear(t.event.date!)}
                    </div>
                  </li>
                ))}
                {recentTalks.length > 4 && (
                  <li>
                    <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setShowAllTalks((v) => !v)}>
                      {showAllTalks ? "Show fewer" : `Show all ${recentTalks.length} talks`}
                    </Button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                No talks {topics.length ? "on " + (topics.length === 1 ? "this topic" : "these topics") + " " : ""}at your events in the{" "}
                {WINDOWS.find((w) => w.months === months)!.label.toLowerCase()}. Add speakers on an event’s page.
              </p>
            )}
          </section>
          <section aria-label="On the web" className="flex flex-col gap-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">On the web</h3>
            {searchLinks.length ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {searchLinks.map((l) => (
                    <Button key={l.label} variant="outline" size="sm" asChild>
                      <a href={l.href} target="_blank" rel="noopener noreferrer" title={l.hint}>
                        {l.label}
                        <ExternalLinkIcon />
                      </a>
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Opens in your browser. Only the topics and dates go into these searches, never anything about your guests.
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">Pick a topic to search LinkedIn and event pages for people who spoke on it.</p>
            )}
          </section>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" placeholder="Search name, email, organisation…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv} disabled={!shown.length}>
            <DownloadIcon />
            Export
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FacetFilter title="Status" plural="statuses" icon={CircleDotIcon} options={statusOptions} selected={statuses} onChange={setStatuses} />
          <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
          <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniorities} onChange={setSeniorities} />
          {filtering && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setQuery("")
                setRoles(new Set())
                setSeniorities(new Set())
                setStatuses(new Set())
                setSpokeRecently(false)
              }}
            >
              Reset
              <XIcon />
            </Button>
          )}
        </div>
      </div>

      <p role="status" className="-mb-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {filtering ? `${shown.length.toLocaleString()} of ${candidates.length.toLocaleString()}` : candidates.length.toLocaleString()}
        </span>{" "}
        {candidates.length === 1 ? "person" : "people"}, best matches first
      </p>

      <div className="max-h-[calc(100vh-24rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[1040px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-12 text-right">#</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Organisation</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Interests</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.slice(0, limit).map((c, i) => (
              <TableRow key={c.person.id} className="cursor-pointer" onClick={() => setSelected(c.person)}>
                <TableCell className="text-right text-muted-foreground tabular-nums">{i + 1}</TableCell>
                <TableCell className="max-w-56">
                  <div className="truncate font-medium" title={c.person.name}>{c.person.name || "No name"}</div>
                  <div className="truncate text-xs text-muted-foreground" title={c.person.email}>{c.person.email}</div>
                  {c.talks.length > 0 && (
                    <div className="mt-1 flex items-center gap-1 text-xs text-primary" title={c.talks.map((t) => `${t.event.name}${t.talk ? `: ${t.talk}` : ""}`).join("\n")}>
                      <MicIcon className="size-3 shrink-0" />
                      <span className="truncate">
                      {c.talks[0].event.date && c.talks[0].event.date >= today ? "Speaking at " : "Spoke at "}
                      {c.talks[0].event.name}
                      {c.talks[0].event.date && ` (${monthYear(c.talks[0].event.date)})`}
                      {c.talks.length > 1 && ` +${c.talks.length - 1}`}
                      </span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-40 truncate" title={c.person.organisation}>
                  {c.person.organisation || <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div>{c.person.roleGroup ?? <span className="text-muted-foreground">—</span>}</div>
                  {c.person.seniority && c.person.seniority !== "Unclear" && <div className="text-xs text-muted-foreground">{c.person.seniority}</div>}
                </TableCell>
                <TableCell>
                  <div className="flex max-w-64 flex-wrap gap-1">
                    {[...c.interests.filter((t) => topicSet.has(t.toLowerCase())), ...c.interests.filter((t) => !topicSet.has(t.toLowerCase()))]
                      .slice(0, 3)
                      .map((t) => (
                        <Badge key={t} variant={topicSet.has(t.toLowerCase()) ? "default" : "secondary"} className="font-normal">
                          {t}
                        </Badge>
                      ))}
                  </div>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{c.score}</TableCell>
                <TableCell>
                  <div className="flex max-w-72 flex-wrap gap-1">
                    {c.reasons.map((r) => (
                      <Badge key={r} variant="outline" className="font-normal">
                        {r}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-1">
                    <Select
                      value={c.person.speakerStatus ?? NOT_ASKED}
                      onValueChange={(v) => save(c.person, { speakerStatus: v === NOT_ASKED ? null : (v as SpeakerStatus) })}
                    >
                      <SelectTrigger
                        size="sm"
                        className={cn("w-28", !c.person.speakerStatus && "text-muted-foreground")}
                        aria-label={`Speaker status for ${c.person.name || c.person.email}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NOT_ASKED}>Not asked yet</SelectItem>
                        {Object.entries(STATUS_LABELS).map(([k, label]) => (
                          <SelectItem key={k} value={k}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <NoteButton person={c.person} onSave={(note) => save(c.person, { speakerNote: note })} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!shown.length && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {candidates.length ? "No one matches these filters." : "No one has come to a past event yet."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {shown.length > limit && (
          <div className="flex justify-center border-t p-3">
            <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
              Show {Math.min(PAGE, shown.length - limit)} more of {(shown.length - limit).toLocaleString()}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/** A short note about asking this person (topic idea, who introduced them, when to follow up). */
function NoteButton({ person, onSave }: { person: Person; onSave: (note: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(person.speakerNote)
  const name = person.name || person.email
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(person.speakerNote)
        else if (draft.trim() !== person.speakerNote) void onSave(draft)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={person.speakerNote ? `Note about ${name}: ${person.speakerNote}` : `Add a note about ${name}`}
          title={person.speakerNote || "Add a note"}
          className={cn(person.speakerNote ? "text-primary" : "text-muted-foreground")}
        >
          <StickyNoteIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <p className="text-sm font-medium">Note about {name}</p>
        <Textarea
          autoFocus
          value={draft}
          maxLength={500}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Talk idea, who introduced you, when to follow up…"
          className="min-h-24 text-sm"
        />
        <p className="text-xs text-muted-foreground">Saved when you close this.</p>
      </PopoverContent>
    </Popover>
  )
}
