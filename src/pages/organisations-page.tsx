import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "react-toastify"
import { Building2Icon, CombineIcon, DownloadIcon, SearchIcon, TrendingUpIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DotPlot, type DotSeries } from "@/components/dot-plot"
import { FacetFilter } from "@/components/facet-filter"
import { InfoTip } from "@/components/info-tip"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { ORGS_INFO, ORG_SPELLINGS_INFO, ORG_TREND_INFO } from "@/lib/feature-info"
import {
  allTags,
  NOT_SPECIFIED,
  ORG_TYPE_ORDER,
  ROLE_GROUP_ORDER,
  SENIORITY_ORDER,
  facetKey,
  isOrganisation,
  type FacetOption,
  type Person,
} from "@/lib/people"
import { href, orgHref } from "@/lib/router"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/pages/events-page"

const monthYear = (date: string) => new Date(date + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** How many recent past events "recent" covers when comparing an organisation's turnout. */
const WINDOW = 3
/** Came to at least this many past events. */
const REGULAR = 3
const PAGE = 100

/** "IBM India Pvt. Ltd." and "IBM India Pvt Ltd" are one spelling. */
const spellingKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "")

export type Trend = "New" | "Growing" | "Steady" | "Shrinking" | "Gone quiet"
const TRENDS: Trend[] = ["New", "Growing", "Steady", "Shrinking", "Gone quiet"]
const TREND_STYLE: Record<Trend, string> = {
  New: "bg-primary/10 text-primary",
  Growing: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  Steady: "bg-muted text-muted-foreground",
  Shrinking: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "Gone quiet": "bg-muted text-muted-foreground line-through decoration-muted-foreground/50",
}

export interface Company {
  name: string
  people: Person[]
  /** How people typed it, most common first; `forms` are the exact variants folded into each. */
  spellings: { name: string; people: number; forms: string[] }[]
  type: string | null
  /** People who came to at least one past event (waitlisted doesn't count). */
  came: number
  regulars: number
  /** Past events at least one of them registered for. */
  events: number
  first: LeaderEvent | null
  last: LeaderEvent | null
  /** People registered for the last WINDOW past events, and the WINDOW before. */
  recent: number
  before: number
  trend: Trend
}

/** The People master list, with a way to reload it after merging or splitting names. */
function usePeopleList() {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    try {
      setPeople(await api<Person[]>("GET", "/people"))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  return { people, setPeople, error, reload }
}

/** Every organisation with its people, turnout and trend, computed from the master list. */
function buildCompanies(people: Person[], events: LeaderEvent[]) {
  const today = todayISO()
  const past = events.filter((e) => e.date && e.date < today).sort((a, b) => a.date!.localeCompare(b.date!))
  const index = new Map(past.map((e, i) => [e.id, i]))
  const recentFrom = past.length - WINDOW
  const beforeFrom = past.length - 2 * WINDOW

  const byName = new Map<string, Person[]>()
  let notOrgs = 0
  for (const p of people) {
    if (!isOrganisation(p.company)) {
      if (p.company) notOrgs++
      continue
    }
    byName.set(p.company, [...(byName.get(p.company) ?? []), p])
  }

  const companies: Company[] = []
  for (const [name, members] of byName) {
    // Spellings that differ only by case, spacing or punctuation count as one, shown the most common way.
    const spellings = new Map<string, Map<string, number>>()
    const types = new Map<string, number>()
    const eventsWith = new Set<number>()
    const recent = new Set<string>()
    const before = new Set<string>()
    let came = 0
    let regulars = 0
    for (const p of members) {
      const typed = p.organisation.trim()
      const form = spellingKey(typed)
      const forms = spellings.get(form) ?? new Map<string, number>()
      spellings.set(form, forms.set(typed, (forms.get(typed) ?? 0) + 1))
      if (p.orgType && p.orgType !== "Unclear") types.set(p.orgType, (types.get(p.orgType) ?? 0) + 1)
      const attended = new Set<number>()
      for (const r of p.registrations) {
        const i = r.eventId ? index.get(r.eventId) : undefined
        if (i === undefined) continue
        eventsWith.add(i)
        if (i >= recentFrom) recent.add(p.id)
        else if (i >= beforeFrom) before.add(p.id)
        if (r.status !== "waitlist") attended.add(i)
      }
      if (attended.size) came++
      if (attended.size >= REGULAR) regulars++
    }
    const sortedEvents = [...eventsWith].sort((a, b) => a - b)
    const firstI = sortedEvents[0]
    const trend: Trend =
      firstI !== undefined && firstI >= recentFrom
        ? "New"
        : !recent.size
          ? "Gone quiet"
          : recent.size > before.size
            ? "Growing"
            : recent.size < before.size
              ? "Shrinking"
              : "Steady"
    companies.push({
      name,
      people: members,
      spellings: [...spellings.values()]
        .map((forms) => {
          const byUse = [...forms.entries()].sort((a, b) => b[1] - a[1])
          return { name: byUse[0][0], people: byUse.reduce((n, [, c]) => n + c, 0), forms: byUse.map(([f]) => f) }
        })
        .sort((a, b) => b.people - a.people),
      type: [...types.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      came,
      regulars,
      events: eventsWith.size,
      first: firstI === undefined ? null : past[firstI],
      last: sortedEvents.length ? past[sortedEvents[sortedEvents.length - 1]] : null,
      recent: recent.size,
      before: before.size,
      // Only upcoming registrations so far: brand new.
      trend: firstI === undefined ? "New" : trend,
    })
  }
  return { companies, past, notOrgs }
}

function TrendBadge({ trend }: { trend: Trend }) {
  return <span className={cn("inline-flex rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", TREND_STYLE[trend])}>{trend}</span>
}

// ---------- All organisations ----------

type Sort = "people" | "regulars" | "events" | "newest"

export function OrganisationsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeopleList()
  const [query, setQuery] = useState("")
  const [types, setTypes] = useState<Set<string>>(new Set())
  const [trends, setTrends] = useState<Set<string>>(new Set())
  const [sort, setSort] = useState<Sort>("people")
  const [limit, setLimit] = useState(PAGE)

  const data = useMemo(() => (people ? buildCompanies(people, events) : null), [people, events])

  const { shown, typeOptions, trendOptions } = useMemo(() => {
    const list = data?.companies ?? []
    const terms = parseQuery(query)
    const searched = terms ? list.filter((c) => matches(buildIndex(c.spellings.map((s) => s.name)), terms)) : list
    const filters = {
      type: (c: Company) => !types.size || types.has(c.type ?? NOT_SPECIFIED),
      trend: (c: Company) => !trends.size || trends.has(c.trend),
    }
    const except = (skip: keyof typeof filters) => searched.filter((c) => Object.entries(filters).every(([k, f]) => k === skip || f(c)))
    const count = (cs: Company[], key: (c: Company) => string) => {
      const m = new Map<string, number>()
      for (const c of cs) m.set(key(c), (m.get(key(c)) ?? 0) + 1)
      return m
    }
    const typeCounts = count(except("type"), (c) => c.type ?? NOT_SPECIFIED)
    const typeOptions: FacetOption[] = [...ORG_TYPE_ORDER.filter((t) => t !== "Unclear"), NOT_SPECIFIED]
      .filter((t) => typeCounts.has(t))
      .map((t) => ({ key: t, label: t === NOT_SPECIFIED ? "Not sure" : t, count: typeCounts.get(t)! }))
    const trendCounts = count(except("trend"), (c) => c.trend)
    const trendOptions: FacetOption[] = TRENDS.map((t) => ({ key: t, label: t, count: trendCounts.get(t) ?? 0 }))
    const byName = (a: Company, b: Company) => a.name.localeCompare(b.name)
    const order: Record<Sort, (a: Company, b: Company) => number> = {
      people: (a, b) => b.people.length - a.people.length || byName(a, b),
      regulars: (a, b) => b.regulars - a.regulars || b.people.length - a.people.length || byName(a, b),
      events: (a, b) => b.events - a.events || b.people.length - a.people.length || byName(a, b),
      newest: (a, b) => (b.first?.date ?? "9999").localeCompare(a.first?.date ?? "9999") || b.people.length - a.people.length || byName(a, b),
    }
    return {
      shown: searched.filter((c) => Object.values(filters).every((f) => f(c))).sort(order[sort]),
      typeOptions,
      trendOptions,
    }
  }, [data, query, types, trends, sort])

  const filtering = query.trim() !== "" || types.size + trends.size > 0
  // Organisation types appear once organisations have been classified.
  const typed = !!data?.companies.some((c) => c.type)
  const header = (
    <PageHeader
      title="Organisations"
      info={ORGS_INFO}
      description="Where your people work or study: who keeps coming, who’s new, and who’s gone quiet. Useful for sponsors, venues and partners."
    />
  )
  if (error) return <div className="flex flex-col gap-6">{header}<p role="alert" className="text-sm text-destructive">{error}</p></div>
  if (!data) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-muted-foreground">Loading organisations…</p></div>

  const merged = data.companies.filter((c) => c.spellings.length > 1).length

  function exportCsv() {
    const rows = shown.map((c) => [
      c.name,
      c.type ?? "",
      String(c.people.length),
      String(c.came),
      String(c.regulars),
      String(c.events),
      c.first?.date ?? "",
      c.last?.date ?? "",
      c.trend,
      c.spellings.map((s) => s.name).join("; "),
    ])
    downloadCsv(
      "organisations.csv",
      toCSV(["organisation", "type", "people", "came", "regulars", "events", "first_seen", "last_seen", "trend", "spellings"], rows),
    )
    toast.info(`Exported ${plural(rows.length, "organisation", "organisations")} to organisations.csv`)
  }

  return (
    <div className="flex flex-col gap-4">
      {header}

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" placeholder="Search organisations…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv} disabled={!shown.length}>
            <DownloadIcon />
            Export
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {typed && <FacetFilter title="Type" icon={Building2Icon} options={typeOptions} selected={types} onChange={setTypes} />}
          <FacetFilter title="Trend" icon={TrendingUpIcon} options={trendOptions} selected={trends} onChange={setTrends} />
          <InfoTip title={ORG_TREND_INFO.title}>{ORG_TREND_INFO.body}</InfoTip>
          {filtering && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setQuery("")
                setTypes(new Set())
                setTrends(new Set())
              }}
            >
              Reset
              <XIcon />
            </Button>
          )}
          <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
            <SelectTrigger size="sm" className="ml-auto" aria-label="Sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="people">Most people first</SelectItem>
              <SelectItem value="regulars">Most regulars first</SelectItem>
              <SelectItem value="events">Most events first</SelectItem>
              <SelectItem value="newest">Newest first</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p role="status" className="-mb-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {filtering ? `${shown.length.toLocaleString()} of ${data.companies.length.toLocaleString()}` : data.companies.length.toLocaleString()}
        </span>{" "}
        organisations · {plural(merged, "merged from several spellings", "merged from several spellings")}
        {data.notOrgs > 0 && ` · ${plural(data.notOrgs, "person", "people")} who answered “Student”, “Freelance” or the like left out`}
      </p>

      <div className="max-h-[calc(100vh-20rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[960px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead>Organisation</TableHead>
              {typed && <TableHead>Type</TableHead>}
              <TableHead className="text-right">People</TableHead>
              <TableHead className="text-right">Came</TableHead>
              <TableHead className="text-right">Regulars</TableHead>
              <TableHead className="text-right">Events</TableHead>
              <TableHead>First seen</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead>Trend</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.slice(0, limit).map((c) => (
              <TableRow key={c.name} className="cursor-pointer" onClick={() => (window.location.hash = orgHref(c.name))}>
                <TableCell className="max-w-72">
                  <a href={orgHref(c.name)} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                    {c.name}
                  </a>
                  {c.spellings.length > 1 && (
                    <div className="truncate text-xs text-muted-foreground" title={c.spellings.map((s) => s.name).join(" · ")}>
                      Also written as {c.spellings.filter((s) => spellingKey(s.name) !== spellingKey(c.name)).slice(0, 2).map((s) => s.name).join(", ")}
                      {c.spellings.length > 3 && ` +${c.spellings.length - 3}`}
                    </div>
                  )}
                </TableCell>
                {typed && <TableCell className="whitespace-nowrap">{c.type ?? <span className="text-muted-foreground">—</span>}</TableCell>}
                <TableCell className="text-right tabular-nums">{c.people.length}</TableCell>
                <TableCell className="text-right tabular-nums">{c.came}</TableCell>
                <TableCell className="text-right tabular-nums">{c.regulars || <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{c.events}</TableCell>
                <TableCell className="whitespace-nowrap">{c.first ? monthYear(c.first.date!) : <span className="text-muted-foreground">Upcoming</span>}</TableCell>
                <TableCell className="whitespace-nowrap">{c.last ? monthYear(c.last.date!) : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell>
                  <TrendBadge trend={c.trend} />
                </TableCell>
              </TableRow>
            ))}
            {!shown.length && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  {data.companies.length ? "No organisations match these filters." : "No organisations yet. Upload a guest list to get started."}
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

// ---------- One organisation ----------

const attendanceSeries: DotSeries[] = [
  { key: "registered", label: "Registered", color: "var(--chart-1)" },
  { key: "came", label: "Came", color: "var(--chart-2)" },
]

export function OrganisationPage({ events, name }: { events: LeaderEvent[]; name: string }) {
  const { people, setPeople, error, reload } = usePeopleList()
  const [selected, setSelected] = useState<Person | null>(null)

  const data = useMemo(() => (people ? buildCompanies(people, events) : null), [people, events])
  const company = data?.companies.find((c) => c.name === name) ?? null

  const back = { label: "Organisations", href: href("/organisations") }
  if (error) return <div className="flex flex-col gap-6"><PageHeader title={name} back={back} /><p role="alert" className="text-sm text-destructive">{error}</p></div>
  if (!data) return <div className="flex flex-col gap-6"><PageHeader title={name} back={back} /><p className="text-sm text-muted-foreground">Loading…</p></div>
  if (!company) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={name} back={back} />
        <p className="text-sm text-muted-foreground">No one on your master list is from an organisation called “{name}”.</p>
      </div>
    )
  }

  return (
    <CompanyDetail
      company={company}
      past={data.past}
      events={events}
      selected={selected}
      onSelect={setSelected}
      onPersonUpdated={(updated) => {
        setPeople((prev) => prev?.map((p) => (p.id === updated.id ? updated : p)) ?? null)
        setSelected(updated)
      }}
      onSpellingsChanged={reload}
      tagSuggestions={allTags(people ?? [])}
      others={data.companies.filter((o) => o.name !== company.name).map((o) => ({ name: o.name, people: o.people.length }))}
    />
  )
}

function CompanyDetail({
  company: c,
  past,
  events,
  selected,
  onSelect,
  onPersonUpdated,
  onSpellingsChanged,
  tagSuggestions,
  others,
}: {
  company: Company
  past: LeaderEvent[]
  events: LeaderEvent[]
  selected: Person | null
  onSelect: (p: Person | null) => void
  onPersonUpdated: (p: Person) => void
  onSpellingsChanged: () => Promise<void>
  tagSuggestions: string[]
  /** Every other organisation, for merging one into this. */
  others: { name: string; people: number }[]
}) {
  const pastIds = new Set(past.map((e) => e.id))
  const today = todayISO()
  const upcoming = events.filter((e) => e.date && e.date >= today)

  // Per past event: how many registered, and how many came (waitlisted doesn't count).
  const perEvent = past.map((e) => {
    let registered = 0
    let came = 0
    for (const p of c.people) {
      const regs = p.registrations.filter((r) => r.eventId === e.id)
      if (!regs.length) continue
      registered++
      if (regs.some((r) => r.status !== "waitlist")) came++
    }
    return { e, registered, came }
  })
  const firstShown = perEvent.findIndex((x) => x.registered > 0)
  const rows = firstShown < 0 ? [] : perEvent.slice(firstShown)

  const members = c.people
    .map((p) => {
      const attended = new Set(p.registrations.filter((r) => r.eventId && pastIds.has(r.eventId) && r.status !== "waitlist").map((r) => r.eventId))
      const last = [...p.registrations].reverse().find((r) => r.eventDate)
      const next = p.registrations.find((r) => r.eventDate && r.eventDate >= today)
      return { p, came: attended.size, last, next }
    })
    .sort((a, b) => b.came - a.came || a.p.name.localeCompare(b.p.name))

  const mix = (field: "seniority" | "roleGroup", order: string[]) => {
    const counts = new Map<string, number>()
    for (const p of c.people) {
      const v = p[field]
      if (v && v !== "Unclear") counts.set(v, (counts.get(v) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
  }

  // Talks at your events by speakers who gave one of its spellings as their organisation.
  const spellingKeys = new Set([c.name, ...c.spellings.map((s) => s.name)].map(facetKey))
  const talks = events
    .flatMap((e) => e.speakers.map((s) => ({ e, s })))
    .filter(({ s }) => spellingKeys.has(facetKey(s.organisation)))
    .sort((a, b) => (b.e.date ?? "").localeCompare(a.e.date ?? ""))

  /** Make a spelling (with all its variants) an organisation of its own. */
  async function keepApart({ name: spelling, forms }: Company["spellings"][number]) {
    const [first, ...rest] = forms
    try {
      await api("PUT", "/organisations/override", { name: first, joins: "" })
      for (const f of rest) await api("PUT", "/organisations/override", { name: f, joins: first })
      await onSpellingsChanged()
      toast.success(
        <span>
          “{spelling}” is now its own organisation.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={async () => {
              for (const f of forms) await api("PUT", "/organisations/override", { name: f, joins: null })
              await onSpellingsChanged()
            }}
          >
            Undo
          </button>
        </span>,
        { autoClose: 10000 },
      )
    } catch (err) {
      toast.error(`Couldn’t change it: ${(err as Error).message}`)
    }
  }

  function exportCsv() {
    const rowsOut = members.map(({ p, came, last }) => [
      p.name,
      p.email,
      p.organisation,
      p.role,
      p.roleGroup ?? "",
      p.seniority ?? "",
      String(came),
      last?.eventName ?? "",
      last?.eventDate ?? "",
      p.linkedin,
    ])
    const file = `${c.name.replace(/[^\w .-]+/g, "")} - people.csv`
    downloadCsv(file, toCSV(["name", "email", "organisation", "role", "role_group", "seniority", "events_came", "last_event", "last_event_date", "linkedin"], rowsOut))
    toast.info(`Exported ${plural(rowsOut.length, "person", "people")} to ${file}`)
  }

  const nextCount = members.filter((m) => m.next).length

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={c.name}
        back={{ label: "Organisations", href: href("/organisations") }}
        description={[c.type, plural(c.people.length, "person", "people"), `came to ${c.events} of ${past.length} past events`].filter(Boolean).join(" · ")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <OrgTypeSelect company={c} onChanged={onSpellingsChanged} />
            <MergeInto company={c.name} others={others} onChanged={onSpellingsChanged} />
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <DownloadIcon />
              Export people
            </Button>
          </div>
        }
      />
      <PersonSheet
        person={selected}
        events={events}
        onOpenChange={(open) => !open && onSelect(null)}
        onSetSeniority={async (p, seniority) => onPersonUpdated(await api<Person>("PATCH", `/people/${p.id}`, { seniority }))}
        onSetRoleGroup={async (p, roleGroup) => onPersonUpdated(await api<Person>("PATCH", `/people/${p.id}`, { roleGroup }))}
        onUpdated={onPersonUpdated}
        tagSuggestions={tagSuggestions}
      />

      <p className="-mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
        <TrendBadge trend={c.trend} />
        {c.first && <span>First came to {c.first.name} ({monthYear(c.first.date!)})</span>}
        {c.last && c.last !== c.first && <span>· last at {c.last.name} ({monthYear(c.last.date!)})</span>}
        <span>
          · {plural(c.recent, "person", "people")} at your last {WINDOW} events, {c.before} at the {WINDOW} before
        </span>
        {c.regulars > 0 && <span>· {plural(c.regulars, "regular", "regulars")}</span>}
        {upcoming.length > 0 && <span>· {plural(nextCount, "person", "people")} registered for upcoming events</span>}
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Turnout by event</CardTitle>
            <CardDescription>People from {c.name} who registered for each past event, and how many came (waitlisted doesn’t count).</CardDescription>
          </CardHeader>
          <CardContent>
            {rows.length ? (
              <DotPlot
                series={attendanceSeries}
                dimension="Event"
                subDimension="Date"
                measure="People"
                legendTitle="People"
                rows={rows.map(({ e, registered, came }) => ({
                  id: e.id,
                  label: e.name,
                  sublabel: monthYear(e.date!),
                  values: { registered, came },
                }))}
              />
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No one from here has registered for a past event yet.</p>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Who they are</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <MixList title="Seniority" items={mix("seniority", SENIORITY_ORDER)} />
              <MixList title="Role" items={mix("roleGroup", ROLE_GROUP_ORDER)} />
            </CardContent>
          </Card>
          {c.spellings.length > 1 && (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-1.5">
                  <CardTitle>Written as</CardTitle>
                  <InfoTip title={ORG_SPELLINGS_INFO.title} align="end">{ORG_SPELLINGS_INFO.body}</InfoTip>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1 text-sm">
                  {c.spellings.map((s) => (
                    <li key={s.name} className="group flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate" title={s.name}>{s.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{s.people}</span>
                      {spellingKey(s.name) !== spellingKey(c.name) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-xs text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={() => keepApart(s)}
                          aria-label={`“${s.name}” is a different organisation`}
                        >
                          Not the same
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          {talks.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Talks at your events</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm">
                  {talks.map(({ e, s }, i) => (
                    <li key={i} className="leading-snug">
                      <span className="font-medium">{s.name}</span>
                      <div className="text-xs text-muted-foreground">
                        {s.talk ? `“${s.talk}” at ` : "At "}
                        {e.name}
                        {e.date && `, ${monthYear(e.date)}`}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <div className="max-h-[calc(100vh-16rem)] min-h-48 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[860px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Job title</TableHead>
              <TableHead>Seniority</TableHead>
              <TableHead className="text-right">Came to</TableHead>
              <TableHead>Last registered</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map(({ p, came, last, next }) => (
              <TableRow key={p.id} className="cursor-pointer" onClick={() => onSelect(p)}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{p.name || "No name"}</span>
                    {came >= REGULAR && <Badge variant="secondary" className="font-normal">Regular</Badge>}
                    {next && <Badge variant="outline" className="font-normal">Coming up</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">{p.email}</div>
                </TableCell>
                <TableCell className="max-w-64 truncate" title={p.role}>{p.role || <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="whitespace-nowrap">{p.seniority && p.seniority !== "Unclear" ? p.seniority : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{plural(came, "event", "events")}</TableCell>
                <TableCell>
                  {last ? (
                    <>
                      <div className="max-w-60 truncate" title={last.eventName ?? ""}>{last.eventName}</div>
                      <div className="text-xs text-muted-foreground">{monthYear(last.eventDate!)}</div>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function MixList({ title, items }: { title: string; items: [string, number][] }) {
  const max = Math.max(1, ...items.map(([, n]) => n))
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</span>
      {items.length ? (
        items.slice(0, 6).map(([label, n]) => (
          <div key={label} className="grid grid-cols-[9rem_1fr_2rem] items-center gap-2" title={`${label}: ${n}`}>
            <span className="truncate">{label}</span>
            <span className="h-1.5 rounded-full bg-primary/70" style={{ width: `${(n / max) * 100}%` }} />
            <span className="text-right text-xs text-muted-foreground tabular-nums">{n}</span>
          </div>
        ))
      ) : (
        <span className="text-muted-foreground">Not known</span>
      )}
    </div>
  )
}

const AUTOMATIC = "__automatic"

/** The organisation's type, set by hand for every spelling of it (or back to automatic). */
function OrgTypeSelect({ company: c, onChanged }: { company: Company; onChanged: () => Promise<void> }) {
  const manual = c.people.some((p) => p.orgTypeManual)
  async function set(value: string) {
    const label = value === AUTOMATIC ? null : value
    try {
      await api("PUT", "/organisations/type", { company: c.name, label })
      await onChanged()
      toast.success(label ? `${c.name} is now “${label}”` : `${c.name}’s type is automatic again; Leader will ask Jev for it`)
    } catch (err) {
      toast.error(`Couldn’t change the type: ${(err as Error).message}`)
    }
  }
  return (
    <Select value={c.type ?? ""} onValueChange={set}>
      <SelectTrigger size="sm" className="w-auto min-w-48" aria-label="Organisation type">
        <span className="text-muted-foreground">Type:</span>
        <SelectValue placeholder="Not set" />
        {manual && <span className="text-xs text-muted-foreground">(by hand)</span>}
      </SelectTrigger>
      <SelectContent align="end">
        {ORG_TYPE_ORDER.filter((t) => t !== "Unclear").map((t) => (
          <SelectItem key={t} value={t}>
            {t}
          </SelectItem>
        ))}
        <SelectItem value="Unclear">Not an organisation / unclear</SelectItem>
        {manual && <SelectItem value={AUTOMATIC}>Automatic (ask Jev again)</SelectItem>}
      </SelectContent>
    </Select>
  )
}

/** Merge another organisation (every way it's written) into this one. */
function MergeInto({ company, others, onChanged }: { company: string; others: { name: string; people: number }[]; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const sorted = useMemo(() => [...others].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name)), [others])

  async function merge(from: string) {
    setOpen(false)
    try {
      const res = await api<{ merged: number; company: string; undo: { name: string; joins: string | null }[] }>("POST", "/organisations/merge", { from, into: company })
      await onChanged()
      // The merged organisation is named after its most common spelling, which may be the other one.
      if (res.company !== company) window.location.hash = orgHref(res.company)
      toast.success(
        <span>
          Merged “{from}” and “{company}”{res.company !== company ? `, shown as “${res.company}” (the most common spelling)` : ""}.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={async () => {
              for (const u of res.undo) await api("PUT", "/organisations/override", u)
              await onChanged()
              if (res.company !== company) window.location.hash = orgHref(company)
            }}
          >
            Undo
          </button>
        </span>,
        { autoClose: 10000 },
      )
    } catch (err) {
      toast.error(`Couldn’t merge: ${(err as Error).message}`)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <CombineIcon />
          Merge…
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <Command>
          <CommandInput placeholder={`Same organisation as ${company}…`} />
          <CommandList>
            <CommandEmpty>No organisation found.</CommandEmpty>
            {sorted.map((o) => (
              <CommandItem key={o.name} value={o.name} onSelect={() => void merge(o.name)}>
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{o.people}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
