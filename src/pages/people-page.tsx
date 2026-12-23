import { useEffect, useMemo, useState } from "react"
import { toast } from "react-toastify"
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BriefcaseIcon,
  Building2Icon,
  CalendarDaysIcon,
  ChevronLeftIcon,
  DatabaseIcon,
  GaugeIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  LinkIcon,
  SearchIcon,
  TagIcon,
  TagsIcon,
  XIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { FacetFilter } from "@/components/facet-filter"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import type { LeaderEvent } from "@/lib/events"
import { NOT_SPECIFIED, allTags, buildFacet, countValues, enriched, eventCount, facetKey, groupFacet, type FacetOption, type Person } from "@/lib/people"
import { EnrichDialog } from "@/components/enrich-dialog"
import { ENRICHMENT_CHANGED } from "@/lib/enrichment"
import { href } from "@/lib/router"
import { cn } from "@/lib/utils"
import { personTopics, type PersonTopic } from "@/lib/topics"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { InfoTip } from "@/components/info-tip"
import { ROLE_INFO, SENIORITY_INFO, type FeatureInfo } from "@/lib/feature-info"
import { PageHeader } from "@/pages/events-page"

const Empty = () => <span className="text-muted-foreground/50">—</span>

const textSort = (a: string, b: string) => {
  if (a === b) return 0
  if (!a) return 1 // blanks last
  if (!b) return -1
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })
}

/** Count how many people have each value of a multi-valued field, most common first. */
const makeColumns = (topicsOf: (p: Person) => PersonTopic[]): ColumnDef<Person>[] => [
  {
    id: "name",
    header: "Name",
    accessorFn: (p) => p.name,
    sortingFn: (a, b) => textSort(a.original.name, b.original.name),
    cell: ({ row: { original: p } }) => (
      <div className="flex flex-col">
        <span className="flex items-center gap-1.5 font-medium">
          {p.name || <span className="text-muted-foreground italic">No name</span>}
          {p.linkedin && (
            <a
              href={p.linkedin}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`${p.name}'s LinkedIn profile`}
              className="text-muted-foreground hover:text-primary"
            >
              <LinkIcon className="size-3" />
            </a>
          )}
        </span>
        {p.email && (
          <a href={`mailto:${p.email}`} onClick={(e) => e.stopPropagation()} className="text-xs text-muted-foreground hover:text-primary hover:underline">
            {p.email}
          </a>
        )}
        {(p.tags.length > 0 || p.doNotContact) && (
          <span className="mt-1 flex max-w-72 flex-wrap gap-1" title={p.note || undefined}>
            {p.doNotContact && (
              <Badge variant="outline" className="h-4.5 border-destructive/40 px-1.5 text-[11px] font-normal text-destructive">
                Do not contact
              </Badge>
            )}
            {p.tags.map((t) => (
              <Badge key={t} variant="secondary" className="h-4.5 px-1.5 text-[11px] font-normal">
                {t}
              </Badge>
            ))}
          </span>
        )}
      </div>
    ),
  },
  {
    id: "organisation",
    header: "Organisation",
    accessorFn: (p) => p.organisation,
    sortingFn: (a, b) => textSort(a.original.organisation, b.original.organisation),
    cell: ({ row: { original: p } }) => {
      const v = p.organisation
      const tip = p.registeredOrganisation && p.registeredOrganisation !== v ? `${v} (at registration: ${p.registeredOrganisation})` : v
      return v ? <span title={tip} className="inline-block max-w-72 truncate align-bottom">{v}</span> : <Empty />
    },
  },
  {
    id: "role",
    header: "Job title",
    accessorFn: (p) => p.role,
    sortingFn: (a, b) => textSort(a.original.role, b.original.role),
    cell: ({ row: { original: p } }) => {
      const v = p.role
      const tip = p.registeredRole && p.registeredRole !== v ? `${v} (at registration: ${p.registeredRole})` : v
      return v ? (
        <span title={tip} className="inline-block max-w-64 truncate align-bottom">
          {v}
        </span>
      ) : (
        <Empty />
      )
    },
  },
  {
    id: "roleGroup",
    header: "Role",
    meta: { info: ROLE_INFO },
    accessorFn: (p) => p.roleGroup ?? "",
    sortingFn: (a, b) => textSort(a.original.roleGroup ?? "", b.original.roleGroup ?? ""),
    cell: ({ row: { original: p } }) =>
      p.roleGroup ? (
        <span className={cn("whitespace-nowrap", p.roleGroup === "Unclear" && "text-muted-foreground")}>{p.roleGroup}</span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "seniority",
    header: "Seniority",
    meta: { info: SENIORITY_INFO },
    accessorFn: (p) => p.seniority ?? "",
    sortingFn: (a, b) => textSort(a.original.seniority ?? "", b.original.seniority ?? ""),
    cell: ({ row: { original: p } }) =>
      p.seniority ? (
        <span className={cn("whitespace-nowrap", p.seniority === "Unclear" && "text-muted-foreground")}>{p.seniority}</span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "events",
    header: "Events",
    accessorFn: (p) => eventCount(p),
    sortDescFirst: true,
    cell: ({ row: { original: p } }) => {
      const n = eventCount(p)
      return (
        <Badge
          variant={n > 1 ? "default" : "secondary"}
          title={p.registrations.map((r) => r.eventName ?? r.fileName).join("\n")}
          className="font-normal tabular-nums"
        >
          {n} {n === 1 ? "event" : "events"}
        </Badge>
      )
    },
  },
  {
    id: "interests",
    header: "Interests",
    accessorFn: (p) => topicsOf(p).length,
    sortDescFirst: true,
    cell: ({ row: { original: p } }) => {
      const topics = topicsOf(p)
      if (!topics.length) return <Empty />
      const shown = topics.slice(0, 2)
      return (
        <span className="flex max-w-80 flex-nowrap items-center gap-1 overflow-hidden" title={topics.map((t) => `${t.topic} (${t.events})`).join("\n")}>
          {shown.map((t) => (
            <Badge key={t.topic} variant="outline" className="font-normal">
              {t.topic}
            </Badge>
          ))}
          {topics.length > shown.length && (
            <span className="text-xs text-muted-foreground">+{topics.length - shown.length}</span>
          )}
        </span>
      )
    },
  },
]

export function PeoplePage({ events }: { events: LeaderEvent[] }) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [orgs, setOrgs] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [eventIds, setEventIds] = useState<Set<string>>(new Set())
  const [topicKeys, setTopicKeys] = useState<Set<string>>(new Set())
  const [engines, setEngines] = useState<Set<string>>(new Set())
  const [seniorities, setSeniorities] = useState<Set<string>>(new Set())
  const [orgTypes, setOrgTypes] = useState<Set<string>>(new Set())
  const [tagKeys, setTagKeys] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Person | null>(null)
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }])

  const [reloadKey, setReloadKey] = useState(0)
  // An enrichment run finished (it goes on in the background, wherever the organiser is): show the new answers.
  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1)
    window.addEventListener(ENRICHMENT_CHANGED, reload)
    return () => window.removeEventListener(ENRICHMENT_CHANGED, reload)
  }, [])
  useEffect(() => {
    let cancelled = false
    api<Person[]>("GET", "/people")
      .then((p) => !cancelled && setPeople(p))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const all = useMemo(() => people ?? [], [people])

  // Search covers name, every email, organisation, role, LinkedIn handle, tags and note.
  const searchIndex = useMemo(
    () => new Map(all.map((p) => [p.id, buildIndex([p.name, ...p.emails, p.organisation, p.role, p.linkedin.replace(/^.*\/in\//, ""), ...p.tags, p.note, p.registeredOrganisation, p.registeredRole])])),
    [all],
  )
  const tagList = useMemo(() => allTags(all), [all])

  // Interests come from the topics of the events each person registered for.
  const topicsById = useMemo(() => {
    const eventsById = new Map(events.map((e) => [e.id, e]))
    return new Map(all.map((p) => [p.id, personTopics(p, eventsById)]))
  }, [all, events])
  const columns = useMemo(() => makeColumns((p) => topicsById.get(p.id) ?? []), [topicsById])

  // Each filter's counts reflect the search and the *other* filter, so you can see
  // e.g. which roles exist at the organisations you've picked.
  const { closeMatches, filtered, orgOptions, roleOptions, eventOptions, topicOptions, engineOptions, seniorityOptions, orgTypeOptions, tagOptions } = useMemo(() => {
    const terms = parseQuery(query)
    // Exact (start-of-word) matches first; close spellings only if there are none.
    const exactCount = terms ? all.filter((p) => matches(searchIndex.get(p.id)!, terms)).length : all.length
    const mode = exactCount === 0 ? "close" : "exact"
    const matchesQuery = (p: Person) => matches(searchIndex.get(p.id)!, terms, mode)
    const inOrgs = (p: Person) => !orgs.size || orgs.has(facetKey(p.company))
    const inRoles = (p: Person) => !roles.size || roles.has(p.roleGroup ?? NOT_SPECIFIED)
    const inEvents = (p: Person) => !eventIds.size || p.registrations.some((r) => r.eventId && eventIds.has(r.eventId))
    const topicsOf = (p: Person) => (topicsById.get(p.id) ?? []).map((t) => t.topic)
    const inTopics = (p: Person) => !topicKeys.size || topicsOf(p).some((t) => topicKeys.has(t))
    const inEngines = (p: Person) => !engines.size || p.engines.some((e) => engines.has(e))

    // Each facet's counts apply every filter except its own.
    const inSeniority = (p: Person) => !seniorities.size || seniorities.has(p.seniority ?? NOT_SPECIFIED)
    const inOrgTypes = (p: Person) => !orgTypes.size || orgTypes.has(p.orgType ?? NOT_SPECIFIED)
    const tagKeysOf = (p: Person) => p.tags.map((t) => t.toLowerCase())
    const inTags = (p: Person) => !tagKeys.size || tagKeysOf(p).some((t) => tagKeys.has(t))
    const filters = {
      tag: inTags,
      org: inOrgs,
      role: inRoles,
      event: inEvents,
      topic: inTopics,
      engine: inEngines,
      seniority: inSeniority,
      orgType: inOrgTypes,
    }
    const except = (skip: keyof typeof filters) => (p: Person) =>
      Object.entries(filters).every(([k, f]) => k === skip || f(p))

    const searched = all.filter(matchesQuery)
    // Event counts: people (after the other filters) registered for each event, newest event first.
    const eventCounts = new Map<string, number>()
    for (const p of searched.filter(except("event")))
      for (const id of new Set(p.registrations.map((r) => r.eventId)))
        if (id) eventCounts.set(id, (eventCounts.get(id) ?? 0) + 1)
    const eventOptions: FacetOption[] = [...events]
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
      .map((e) => ({
        key: e.id,
        label: e.date
          ? `${e.name} (${new Date(e.date + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })})`
          : e.name,
        count: eventCounts.get(e.id) ?? 0,
      }))

    return {
      closeMatches: mode === "close" && searched.length > 0,
      filtered: searched.filter((p) => Object.values(filters).every((f) => f(p))),
      orgOptions: alphabetical(buildFacet(searched.filter(except("org")), "company")),
      roleOptions: alphabetical(groupFacet(searched.filter(except("role")), "roleGroup")),
      eventOptions,
      topicOptions: countValues(searched.filter(except("topic")), topicsOf),
      engineOptions: countValues(searched.filter(except("engine")), (p) => p.engines),
      seniorityOptions: groupFacet(searched.filter(except("seniority")), "seniority"),
      orgTypeOptions: groupFacet(searched.filter(except("orgType")), "orgType"),
      // Keyed ignoring case, labelled with the most common spelling.
      tagOptions: alphabetical(
        countValues(searched.filter(except("tag")), tagKeysOf).map((o) => ({ ...o, label: tagList.find((t) => t.toLowerCase() === o.key) ?? o.key })),
      ),
    }
  }, [all, query, searchIndex, orgs, roles, eventIds, topicKeys, engines, seniorities, orgTypes, tagKeys, tagList, events, topicsById])
  const hasOrgTypes = useMemo(() => all.some((p) => p.orgType), [all])

  const allOrgs = useMemo(() => buildFacet(all, "company"), [all])
  const allRoles = useMemo(() => groupFacet(all, "roleGroup"), [all])

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: true,
    initialState: { pagination: { pageSize: 50 } },
  })

  function clearFilters() {
    setQuery("")
    setOrgs(new Set())
    setRoles(new Set())
    setEventIds(new Set())
    setTopicKeys(new Set())
    setEngines(new Set())
    setSeniorities(new Set())
    setOrgTypes(new Set())
    setTagKeys(new Set())
  }

  const labelOf = (opts: FacetOption[], key: string) =>
    key === NOT_SPECIFIED ? "Not specified" : (opts.find((o) => o.key === key)?.label ?? key)

  function exportCsv() {
    const rows = table.getPrePaginationRowModel().rows.map(({ original: p }) => [
      p.name,
      p.email,
      p.organisation,
      p.role,
      p.emails.join("; "),
      p.linkedin,
      String(eventCount(p)),
      p.registrations.map((r) => r.eventName ?? r.fileName).join("; "),
      (topicsById.get(p.id) ?? []).map((t) => t.topic).join("; "),
      p.engines.join("; "),
      p.roleGroup ?? "",
      p.seniority ?? "",
      p.orgType ?? "",
      p.tags.join("; "),
      p.doNotContact ? "yes" : "",
      p.note,
      p.registeredOrganisation,
      p.registeredRole,
      enriched(p)?.location ?? "",
    ])
    const csv = toCSV(
      ["name", "email", "organisation", "role", "all_emails", "linkedin", "event_count", "events", "interests", "engines", "role_group", "seniority", "org_type", "tags", "do_not_contact", "note", "organisation_at_registration", "role_at_registration", "location"],
      rows,
    )
    downloadCsv("people.csv", csv)
    toast.info(`Exported ${rows.length.toLocaleString()} ${rows.length === 1 ? "person" : "people"} to people.csv`)
  }

  const header = (
    <PageHeader
      title="People"
      description="Everyone from your imported guest lists, matched by LinkedIn profile or email. Click a person to see their events."
    />
  )

  if (error) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">{error}</p>
      </div>
    )
  }
  if (!people) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="py-16 text-center text-sm text-muted-foreground">Loading people…</p>
      </div>
    )
  }
  if (people.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">No people yet</p>
          <p className="text-sm text-muted-foreground">Import a guest list and everyone in it will show up here.</p>
          <Button asChild>
            <a href={href("/guests")}>Import a guest list</a>
          </Button>
        </div>
      </div>
    )
  }

  const facetsOn =
    orgs.size > 0 || roles.size > 0 || eventIds.size > 0 || topicKeys.size > 0 || engines.size > 0 || seniorities.size > 0 || orgTypes.size > 0 || tagKeys.size > 0
  const filtering = query.trim() !== "" || facetsOn
  // One-line summary of who's in the table: people, and the organisations and roles among them.
  const distinct = (values: (string | null)[]) => new Set(values.filter((v) => v && v !== "Unclear").map((v) => facetKey(v!))).size
  const orgCount = distinct(filtered.map((p) => p.company))
  const roleCount = distinct(filtered.map((p) => p.roleGroup))
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`
  const { pageIndex, pageSize } = table.getState().pagination
  const from = filtered.length ? pageIndex * pageSize + 1 : 0
  const to = Math.min((pageIndex + 1) * pageSize, filtered.length)

  return (
    <div className="flex flex-col gap-4">
      {header}

      <PersonSheet
        person={selected}
        events={events}
        people={people}
        onOpenChange={(open) => !open && setSelected(null)}
        onRemove={async (p) => {
          await api("DELETE", `/people/${p.id}`)
          setSelected(null)
          setPeople((prev) => prev?.filter((x) => x.id !== p.id) ?? prev)
          toast.success(
            <span>
              {p.name || "That person"} moved to the recycle bin.{" "}
              <a href={href("/recycle-bin")} className="font-medium underline">
                Open recycle bin
              </a>
            </span>,
          )
        }}
        onForgotten={(p) => {
          setSelected(null)
          setPeople((prev) => prev?.filter((x) => x.id !== p.id) ?? prev)
        }}
        onSetSeniority={async (p, seniority) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { seniority })
          setPeople((prev) => prev?.map((x) => (x.id === p.id ? updated : x)) ?? prev)
          setSelected(updated)
          toast.success(
            seniority
              ? `Seniority set to ${seniority} for ${p.name || "this person"}`
              : `Seniority for ${p.name || "this person"} is automatic again (${updated.seniority ?? "Not specified"})`,
          )
        }}
        onSetRoleGroup={async (p, roleGroup) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { roleGroup })
          setPeople((prev) => prev?.map((x) => (x.id === p.id ? updated : x)) ?? prev)
          setSelected(updated)
          toast.success(
            roleGroup
              ? `Role set to ${roleGroup} for ${p.name || "this person"}`
              : `Role for ${p.name || "this person"} is automatic again (${updated.roleGroup ?? "Not specified"})`,
          )
        }}
        onUpdated={(updated) => {
          setPeople((prev) => prev?.map((x) => (x.id === updated.id ? updated : x)) ?? prev)
          setSelected(updated)
        }}
        tagSuggestions={tagList}
      />

      <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-md">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name, email, organisation, role…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        {filtering && filtered.length > 0 && (
          <BulkTag ids={filtered.map((p) => p.id)} tags={tagList} onDone={() => setReloadKey((k) => k + 1)} className="ml-auto" />
        )}
        <EnrichDialog className={cn(!(filtering && filtered.length > 0) && "ml-auto")} />
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <DownloadIcon />
          Export {filtering ? "filtered" : "all"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FacetFilter title="Organisation" icon={Building2Icon} options={orgOptions} selected={orgs} onChange={setOrgs} />
        <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
        <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniorities} onChange={setSeniorities} />
        {hasOrgTypes && (
          <FacetFilter title="Org type" icon={Building2Icon} options={orgTypeOptions} selected={orgTypes} onChange={setOrgTypes} />
        )}
        <FacetFilter title="Event" icon={CalendarDaysIcon} options={eventOptions} selected={eventIds} onChange={setEventIds} />
        <FacetFilter title="Topic" icon={TagsIcon} options={topicOptions} selected={topicKeys} onChange={setTopicKeys} />
        <FacetFilter title="Engine" icon={DatabaseIcon} options={engineOptions} selected={engines} onChange={setEngines} />
        {tagList.length > 0 && <FacetFilter title="Tag" icon={TagIcon} options={tagOptions} selected={tagKeys} onChange={setTagKeys} />}
        {filtering && (
          <Button variant="destructive" size="sm" onClick={clearFilters}>
            Reset
            <XIcon />
          </Button>
        )}
      </div>
      </div>

      {closeMatches && (
        <p role="status" className="text-sm text-muted-foreground">
          No exact matches for “{query.trim()}”. Showing close spellings.
        </p>
      )}

      {facetsOn && (
        <div className="flex flex-wrap gap-1.5">
          {[...orgs].map((k) => (
            <Chip key={`o:${k}`} kind="Organisation" label={labelOf(allOrgs, k)} onRemove={() => setOrgs(without(orgs, k))} />
          ))}
          {[...roles].map((k) => (
            <Chip key={`r:${k}`} kind="Role" label={labelOf(allRoles, k)} onRemove={() => setRoles(without(roles, k))} />
          ))}
          {[...eventIds].map((k) => (
            <Chip key={`e:${k}`} kind="Event" label={labelOf(eventOptions, k)} onRemove={() => setEventIds(without(eventIds, k))} />
          ))}
          {[...topicKeys].map((k) => (
            <Chip key={`t:${k}`} kind="Topic" label={k} onRemove={() => setTopicKeys(without(topicKeys, k))} />
          ))}
          {[...engines].map((k) => (
            <Chip key={`g:${k}`} kind="Engine" label={k} onRemove={() => setEngines(without(engines, k))} />
          ))}
          {[...seniorities].map((k) => (
            <Chip key={`s:${k}`} kind="Seniority" label={labelOf(seniorityOptions, k)} onRemove={() => setSeniorities(without(seniorities, k))} />
          ))}
          {[...tagKeys].map((k) => (
            <Chip key={`tg:${k}`} kind="Tag" label={labelOf(tagOptions, k)} onRemove={() => setTagKeys(without(tagKeys, k))} />
          ))}
          {[...orgTypes].map((k) => (
            <Chip key={`ot:${k}`} kind="Org type" label={labelOf(orgTypeOptions, k)} onRemove={() => setOrgTypes(without(orgTypes, k))} />
          ))}
        </div>
      )}

      <p role="status" className="-mb-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {filtering ? `${filtered.length.toLocaleString()} of ${plural(people.length, "person", "people")}` : plural(people.length, "person", "people")}
        </span>
        {" · "}
        {plural(orgCount, "organisation", "organisations")}
        {" · "}
        {plural(roleCount, "role", "roles")}
      </p>

      <div className="max-h-[calc(100vh-19rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[1200px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted()
                  const info = (h.column.columnDef.meta as { info?: FeatureInfo } | undefined)?.info
                  return (
                    <TableHead key={h.id} className="px-1" aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="font-medium text-muted-foreground data-[sorted=true]:text-foreground"
                        data-sorted={!!sorted}
                        onClick={h.column.getToggleSortingHandler()}
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {sorted === "asc" ? <ArrowUpIcon /> : sorted === "desc" ? <ArrowDownIcon /> : <ChevronsUpDownIcon className="opacity-40" />}
                      </Button>
                      {info && <InfoTip title={info.title}>{info.body}</InfoTip>}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.original.id}
                  onClick={() => setSelected(row.original)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setSelected(row.original)
                    }
                  }}
                  tabIndex={0}
                  aria-label={`Open ${row.original.name || row.original.email}`}
                  className="cursor-pointer"
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground">
                  No people match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">
          Showing {from.toLocaleString()}–{to.toLocaleString()} of {filtered.length.toLocaleString()}
          {filtered.length !== people.length && ` (filtered from ${people.length.toLocaleString()})`}
        </span>
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <Select value={String(pageSize)} onValueChange={(v) => table.setPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[25, 50, 100, 250].map((n) => (
                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="tabular-nums">Page {pageIndex + 1} of {Math.max(1, table.getPageCount())}</span>
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            <ChevronRightIcon />
          </Button>
        </div>
      </div>
    </div>
  )
}

const without = (set: Set<string>, key: string) => {
  const next = new Set(set)
  next.delete(key)
  return next
}

function Chip({ kind, label, onRemove }: { kind: string; label: string; onRemove: () => void }) {
  return (
    <Badge variant="outline" className="h-6 gap-1 pr-1 font-normal">
      <span className="text-muted-foreground">{kind}:</span> {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${kind.toLowerCase()} filter ${label}`}
        className="ml-0.5 cursor-pointer rounded-sm p-0.5 hover:bg-muted"
      >
        <XIcon className="size-3" />
      </button>
    </Badge>
  )
}

/**
 * A–Z by label. Names starting with a digit come after the letters, then other
 * symbols (often junk like "----"), then "Unclear" and "Not specified".
 */
function alphabetical(options: FacetOption[]) {
  const last = (o: FacetOption) =>
    o.key === NOT_SPECIFIED ? 4 : o.key === "Unclear" ? 3 : /^\p{L}/u.test(o.label) ? 0 : /^\d/.test(o.label) ? 1 : 2
  return [...options].sort((a, b) => last(a) - last(b) || a.label.localeCompare(b.label, undefined, { sensitivity: "base" }))
}

/** Add a tag to, or remove it from, everyone in the filtered list. */
function BulkTag({ ids, tags, onDone, className }: { ids: string[]; tags: string[]; onDone: () => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const [tag, setTag] = useState("")
  const [busy, setBusy] = useState(false)
  const n = ids.length
  const who = `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`

  async function run(action: "add" | "remove") {
    const t = tag.replace(/\s+/g, " ").trim()
    if (!t) return
    const spelled = tags.find((x) => x.toLowerCase() === t.toLowerCase()) ?? t
    setBusy(true)
    try {
      const { changed } = await api<{ changed: number }>("POST", "/people/tags", { ids, [action]: [spelled] })
      toast.success(
        action === "add"
          ? `Tagged ${changed.toLocaleString()} ${changed === 1 ? "person" : "people"} “${spelled}”${changed < n ? ` (${(n - changed).toLocaleString()} already had it)` : ""}`
          : `Removed “${spelled}” from ${changed.toLocaleString()} ${changed === 1 ? "person" : "people"}`,
      )
      setOpen(false)
      setTag("")
      onDone()
    } catch (err) {
      toast.error(`Couldn’t update tags: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          <TagIcon />
          Tag {who}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run("add")
          }}
        >
          <label htmlFor="bulk-tag" className="text-sm font-medium">
            Tag everyone in this list ({who})
          </label>
          <Input id="bulk-tag" list="bulk-tag-list" value={tag} maxLength={40} autoFocus onChange={(e) => setTag(e.target.value)} placeholder="e.g. Met at Gurgaon" />
          <datalist id="bulk-tag-list">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={busy || !tag.trim()} onClick={() => void run("remove")}>
              Remove
            </Button>
            <Button type="submit" size="sm" disabled={busy || !tag.trim()}>
              Add
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
