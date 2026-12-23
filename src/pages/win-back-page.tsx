import { useMemo, useState } from "react"
import { toast } from "react-toastify"
import { BriefcaseIcon, DownloadIcon, GaugeIcon, SearchIcon, TagsIcon, UserPlusIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FacetFilter } from "@/components/facet-filter"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import type { LeaderEvent } from "@/lib/events"
import { NOT_SPECIFIED, countValues, groupFacet, usePeople, type Person } from "@/lib/people"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { personTopics } from "@/lib/topics"
import { WIN_BACK_INFO } from "@/lib/feature-info"
import { PageHeader } from "@/pages/events-page"

const today = () => new Date().toISOString().slice(0, 10)
const monthYear = (date: string) =>
  new Date(date + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })
const monthsSince = (date: string) => {
  const d = new Date(date + "T00:00")
  const now = new Date()
  return (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth()
}

interface Lapsed {
  person: Person
  /** Past dated events they registered for and got a place at (not waitlisted). */
  came: number
  last: LeaderEvent
  /** Past events held since they last registered for anything. */
  missed: number
  topics: string[]
}

/**
 * Win-back list: regulars who have stopped coming. A regular came to at least
 * `minEvents` past events (waitlisted doesn't count); lapsed means they haven't
 * registered for any of the last `missedEvents` past events, nor for an
 * upcoming one. Undated lists (e.g. "Miscellaneous events") are left out.
 */
function findLapsed(people: Person[], events: LeaderEvent[], minEvents: number, missedEvents: number): Lapsed[] {
  const now = today()
  const past = events.filter((e) => e.date && e.date <= now).sort((a, b) => a.date!.localeCompare(b.date!))
  const position = new Map(past.map((e, i) => [e.id, i]))
  const upcoming = new Set(events.filter((e) => e.date && e.date > now).map((e) => e.id))
  const eventsById = new Map(events.map((e) => [e.id, e]))
  const out: Lapsed[] = []
  for (const p of people) {
    if (p.registrations.some((r) => r.eventId && upcoming.has(r.eventId))) continue
    const came = new Set<number>()
    let lastAny = -1
    for (const r of p.registrations) {
      const i = r.eventId ? position.get(r.eventId) : undefined
      if (i === undefined) continue
      lastAny = Math.max(lastAny, i)
      if (r.status !== "waitlist") came.add(i)
    }
    if (came.size < minEvents) continue
    const missed = past.length - 1 - lastAny
    if (missed < missedEvents) continue
    out.push({
      person: p,
      came: came.size,
      last: past[Math.max(...came)],
      missed,
      topics: personTopics(p, eventsById).slice(0, 3).map((t) => t.topic),
    })
  }
  return out
}

const MIN_OPTIONS = [2, 3, 4, 5, 6]
const MISSED_OPTIONS = [2, 3, 4, 5, 6]

export function WinBackPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const [minEvents, setMinEvents] = useState(3)
  const [missedEvents, setMissedEvents] = useState(3)
  const [sort, setSort] = useState<"events" | "away">("events")
  const [query, setQuery] = useState("")
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [seniorities, setSeniorities] = useState<Set<string>>(new Set())
  const [topics, setTopics] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Person | null>(null)

  const lapsed = useMemo(
    () => (all ? findLapsed(all, events, minEvents, missedEvents) : []),
    [all, events, minEvents, missedEvents],
  )

  const { shown, roleOptions, seniorityOptions, topicOptions } = useMemo(() => {
    const terms = parseQuery(query)
    const topicsOf = new Map(lapsed.map((l) => [l.person.id, l.topics]))
    const searched = terms
      ? lapsed.filter((l) => matches(buildIndex([l.person.name, ...l.person.emails, l.person.organisation, l.person.role]), terms))
      : lapsed
    const filters = {
      role: (l: Lapsed) => !roles.size || roles.has(l.person.roleGroup ?? NOT_SPECIFIED),
      seniority: (l: Lapsed) => !seniorities.size || seniorities.has(l.person.seniority ?? NOT_SPECIFIED),
      topic: (l: Lapsed) => !topics.size || l.topics.some((t) => topics.has(t)),
    }
    const except = (skip: keyof typeof filters) => searched.filter((l) => Object.entries(filters).every(([k, f]) => k === skip || f(l)))
    const shown = searched
      .filter((l) => Object.values(filters).every((f) => f(l)))
      .sort((a, b) =>
        sort === "events"
          ? b.came - a.came || a.missed - b.missed || a.person.name.localeCompare(b.person.name)
          : b.missed - a.missed || b.came - a.came || a.person.name.localeCompare(b.person.name),
      )
    return {
      shown,
      roleOptions: groupFacet(except("role").map((l) => l.person), "roleGroup"),
      seniorityOptions: groupFacet(except("seniority").map((l) => l.person), "seniority"),
      topicOptions: countValues(except("topic").map((l) => l.person), (p) => topicsOf.get(p.id) ?? []),
    }
  }, [lapsed, query, roles, seniorities, topics, sort])

  const filtering = query.trim() !== "" || roles.size + seniorities.size + topics.size > 0
  const upcoming = events.filter((e) => e.date && e.date > today()).sort((a, b) => a.date!.localeCompare(b.date!))

  function exportCsv() {
    const rows = shown.map((l) => [
      l.person.name,
      l.person.email,
      l.person.organisation,
      l.person.role,
      l.person.roleGroup ?? "",
      l.person.seniority ?? "",
      String(l.came),
      l.last.name,
      l.last.date ?? "",
      String(l.missed),
      l.topics.join("; "),
      l.person.linkedin,
    ])
    downloadCsv(
      "win-back.csv",
      toCSV(
        ["name", "email", "organisation", "role", "role_group", "seniority", "events_came", "last_event", "last_event_date", "events_missed", "topics", "linkedin"],
        rows,
      ),
    )
    toast.info(`Exported ${rows.length.toLocaleString()} ${rows.length === 1 ? "person" : "people"} to win-back.csv`)
  }

  async function inviteTo(eventId: string) {
    const event = events.find((e) => e.id === eventId)
    if (!event) return
    try {
      const existing = await api<string[]>("GET", `/events/${eventId}/guests`)
      const ids = new Set(existing)
      const before = ids.size
      for (const l of shown) ids.add(l.person.id)
      const updated = await api<LeaderEvent>("PUT", `/events/${eventId}/guests`, { guestIds: [...ids] })
      const added = ids.size - before
      toast.success(
        added
          ? `Added ${added.toLocaleString()} ${added === 1 ? "person" : "people"} to ${event.name}'s invite list (${updated.inviteCount.toLocaleString()} in total)`
          : `Everyone shown is already on ${event.name}'s invite list`,
      )
    } catch (err) {
      toast.error(`Couldn’t update the invite list: ${(err as Error).message}`)
    }
  }

  const header = (
    <PageHeader
      title="Win-back"
      info={WIN_BACK_INFO}
      description="Regulars who have stopped coming. Invite them back before they drift away for good."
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
          setPeopleState((all ?? []).map((x) => (x.id === p.id ? updated : x)))
          setSelected(updated)
        }}
        onSetRoleGroup={async (p, roleGroup) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { roleGroup })
          setPeopleState((all ?? []).map((x) => (x.id === p.id ? updated : x)))
          setSelected(updated)
        }}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
        <span className="text-muted-foreground">Came to at least</span>
        <NumberSelect value={minEvents} options={MIN_OPTIONS} onChange={setMinEvents} label="Minimum events" />
        <span className="text-muted-foreground">events, but none of the last</span>
        <NumberSelect value={missedEvents} options={MISSED_OPTIONS} onChange={setMissedEvents} label="Events missed" />
        <span className="text-muted-foreground">events.</span>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" placeholder="Search name, email, organisation…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Select value="" onValueChange={inviteTo} disabled={!upcoming.length || !shown.length}>
              <SelectTrigger size="sm" aria-label="Add everyone shown to an upcoming event's invite list" title={upcoming.length ? undefined : "No upcoming events to invite them to"}>
                <UserPlusIcon />
                <SelectValue placeholder="Invite to event" />
              </SelectTrigger>
              <SelectContent align="end">
                {upcoming.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name} ({monthYear(e.date!)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>
              <DownloadIcon />
              Export
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
          <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniorities} onChange={setSeniorities} />
          <FacetFilter title="Topic" icon={TagsIcon} options={topicOptions} selected={topics} onChange={setTopics} />
          {filtering && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setQuery("")
                setRoles(new Set())
                setSeniorities(new Set())
                setTopics(new Set())
              }}
            >
              Reset
              <XIcon />
            </Button>
          )}
          <Select value={sort} onValueChange={(v) => setSort(v as "events" | "away")}>
            <SelectTrigger size="sm" className="ml-auto" aria-label="Sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="events">Most events first</SelectItem>
              <SelectItem value="away">Longest away first</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p role="status" className="-mb-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {filtering ? `${shown.length.toLocaleString()} of ${lapsed.length.toLocaleString()}` : lapsed.length.toLocaleString()}
        </span>{" "}
        lapsed {lapsed.length === 1 ? "regular" : "regulars"}
        {!upcoming.length && " · Add an upcoming event to invite them straight from here"}
      </p>

      <div className="max-h-[calc(100vh-22rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[980px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Organisation</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="text-right">Came to</TableHead>
              <TableHead>Last came</TableHead>
              <TableHead>Away for</TableHead>
              <TableHead>Usually came for</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((l) => (
              <TableRow key={l.person.id} className="cursor-pointer" onClick={() => setSelected(l.person)}>
                <TableCell>
                  <div className="font-medium">{l.person.name || "No name"}</div>
                  <div className="text-xs text-muted-foreground">{l.person.email}</div>
                </TableCell>
                <TableCell className="max-w-56 truncate" title={l.person.organisation}>
                  {l.person.organisation || <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div>{l.person.roleGroup ?? <span className="text-muted-foreground">—</span>}</div>
                  {l.person.seniority && l.person.seniority !== "Unclear" && (
                    <div className="text-xs text-muted-foreground">{l.person.seniority}</div>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {l.came} {l.came === 1 ? "event" : "events"}
                </TableCell>
                <TableCell>
                  <div className="max-w-60 truncate" title={l.last.name}>{l.last.name}</div>
                  <div className="text-xs text-muted-foreground">{monthYear(l.last.date!)}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div className="tabular-nums">{l.missed} events</div>
                  <div className="text-xs text-muted-foreground">
                    {(() => {
                      const m = monthsSince(l.last.date!)
                      return m < 12 ? `${m} months` : `${(m / 12).toFixed(1).replace(/\.0$/, "")} years`
                    })()}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {l.topics.map((t) => (
                      <Badge key={t} variant="secondary" className="font-normal">
                        {t}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!shown.length && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  {lapsed.length ? "No one matches these filters." : "No lapsed regulars with these settings. Your regulars are still coming."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function NumberSelect({ value, options, onChange, label }: { value: number; options: number[]; onChange: (n: number) => void; label: string }) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger size="sm" className="w-16 font-medium" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((n) => (
          <SelectItem key={n} value={String(n)}>
            {n}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
