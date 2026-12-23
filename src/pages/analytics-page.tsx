import { useEffect, useMemo, useState, type ReactNode } from "react"
import { BriefcaseIcon, Building2Icon, GaugeIcon, ScatterChartIcon, TableIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AttendanceMatrix } from "@/components/attendance-matrix"
import { DotPlot, type DotSeries } from "@/components/dot-plot"
import { FacetFilter } from "@/components/facet-filter"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { allTags, NOT_SPECIFIED, SENIORITY_ORDER, buildFacet, eventCount, facetKey, groupFacet, isOrganisation, type Person } from "@/lib/people"
import { cn } from "@/lib/utils"
import { href, orgHref } from "@/lib/router"
import { personTopics } from "@/lib/topics"
import { PageHeader } from "@/pages/events-page"

const perEventSeries: DotSeries[] = [
  { key: "firstTime", label: "First-time", color: "var(--chart-1)" },
  { key: "returning", label: "Returning", color: "var(--chart-2)" },
]
const peopleSeries: DotSeries[] = [{ key: "people", label: "People", color: "var(--chart-1)" }]

const shortDate = (date: string) =>
  parseDate(date).toLocaleDateString(undefined, { month: "short", year: "2-digit" })

export function AnalyticsPage({ events }: { events: LeaderEvent[] }) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [orgs, setOrgs] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [seniorities, setSeniorities] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Person | null>(null)

  useEffect(() => {
    let cancelled = false
    api<Person[]>("GET", "/people")
      .then((p) => !cancelled && setPeople(p))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  const all = useMemo(() => people ?? [], [people])
  const { filtered, orgOptions, roleOptions, seniorityOptions } = useMemo(() => {
    const inOrgs = (p: Person) => !orgs.size || orgs.has(facetKey(p.company))
    const inRoles = (p: Person) => !roles.size || roles.has(p.roleGroup ?? NOT_SPECIFIED)
    const inSeniority = (p: Person) => !seniorities.size || seniorities.has(p.seniority ?? NOT_SPECIFIED)
    return {
      filtered: all.filter((p) => inOrgs(p) && inRoles(p) && inSeniority(p)),
      orgOptions: buildFacet(all.filter((p) => inRoles(p) && inSeniority(p)), "company"),
      roleOptions: groupFacet(all.filter((p) => inOrgs(p) && inSeniority(p)), "roleGroup"),
      seniorityOptions: groupFacet(all.filter((p) => inOrgs(p) && inRoles(p)), "seniority"),
    }
  }, [all, orgs, roles, seniorities])
  const filtering = orgs.size > 0 || roles.size > 0 || seniorities.size > 0

  const stats = useMemo(() => computeStats(filtered, events), [filtered, events])

  const header = (
    <PageHeader
      title="Analytics"
      description="Who registers for your events, and who keeps coming back."
    />
  )
  if (error) return <div className="flex flex-col gap-6">{header}<p role="alert" className="text-sm text-destructive">{error}</p></div>
  if (!people) return <div className="flex flex-col gap-6">{header}<p className="py-16 text-center text-sm text-muted-foreground">Loading…</p></div>
  if (!people.length)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">Nothing to analyse yet</p>
          <p className="text-sm text-muted-foreground">Import guest lists and link them to events.</p>
          <Button asChild>
            <a href={href("/guests")}>Import a guest list</a>
          </Button>
        </div>
      </div>
    )

  return (
    <div className="flex flex-col gap-4">
      {header}

      {/* Filters apply to every chart below */}
      <div className="flex flex-wrap items-center gap-2">
        <FacetFilter title="Organisation" icon={Building2Icon} options={orgOptions} selected={orgs} onChange={setOrgs} />
        <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
        <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniorities} onChange={setSeniorities} />
        {filtering && (
          <Button variant="destructive" size="sm" onClick={() => { setOrgs(new Set()); setRoles(new Set()); setSeniorities(new Set()) }}>
            Reset
            <XIcon />
          </Button>
        )}
        {filtering && (
          <span className="text-sm text-muted-foreground">
            Showing {filtered.length.toLocaleString()} of {all.length.toLocaleString()} people
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="People" value={stats.people.toLocaleString()} />
        <Tile label="Events" value={stats.eventCount.toLocaleString()} />
        <Tile
          label="Came to 2+ events"
          value={stats.returningPeople.toLocaleString()}
          note={stats.people ? `${Math.round((stats.returningPeople / stats.people) * 100)}% of people` : undefined}
        />
        <Tile label="Registrations" value={stats.registrations.toLocaleString()} note="one per person per event" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Who registered for what</CardTitle>
          <CardDescription>
            Every person against every event, oldest on the left. Filter by organisation or role above to compare groups.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AttendanceMatrix people={filtered} events={events} onSelect={setSelected} />
        </CardContent>
      </Card>
      <PersonSheet
        person={selected}
        events={events}
        people={people}
        onOpenChange={(open) => !open && setSelected(null)}
        onRemove={async (p) => {
          await api("DELETE", `/people/${p.id}`)
          setSelected(null)
          setPeople((prev) => prev?.filter((x) => x.id !== p.id) ?? prev)
        }}
        onSetSeniority={async (p, seniority) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { seniority })
          setPeople((prev) => prev?.map((x) => (x.id === p.id ? updated : x)) ?? prev)
          setSelected(updated)
        }}
        onSetRoleGroup={async (p, roleGroup) => {
          const updated = await api<Person>("PATCH", `/people/${p.id}`, { roleGroup })
          setPeople((prev) => prev?.map((x) => (x.id === p.id ? updated : x)) ?? prev)
          setSelected(updated)
        }}
        onUpdated={(updated) => {
          setPeople((prev) => prev?.map((x) => (x.id === updated.id ? updated : x)) ?? prev)
          setSelected(updated)
        }}
        tagSuggestions={allTags(all)}
      />

      <ChartCard
        title="Registrations per event"
        description="One row per dated event, oldest first. Returning people registered for an earlier dated event too. Undated lists (Miscellaneous events) aren’t shown."
        table={{
          columns: ["Event", "Date", "First-time", "Returning", "Total"],
          rows: stats.perEvent.map((e) => [e.name, e.date!, e.firstTime, e.returning, e.firstTime + e.returning]),
        }}
      >
        <DotPlot
          series={perEventSeries}
          dimension="Event"
          subDimension="Date"
          measure="People"
          legendTitle="Registration"
          labelWidth="minmax(8rem, 16rem)"
          rows={stats.perEvent.map((e) => ({
            id: e.id,
            label: e.name,
            sublabel: shortDate(e.date!),
            values: { firstTime: e.firstTime, returning: e.returning },
          }))}
        />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="People by seniority"
          description="Grouped from job title, years in data, organisation and role area. People with none of these aren’t counted."
          table={{ columns: ["Seniority", "People"], rows: stats.seniority.map((d) => [d.label, d.people]) }}
        >
          {stats.seniority.length ? (
            <DotPlot
              series={peopleSeries}
              dimension="Seniority"
              measure="People"
              labelWidth="9.5rem"
              rows={stats.seniority.map((d) => ({ id: d.label, label: d.label, values: { people: d.people } }))}
            />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No job titles have been classified yet.</p>
          )}
        </ChartCard>
        <ChartCard
          title="How many events people register for"
          description="Number of people by how many events they’ve registered for."
          table={{ columns: ["Events", "People"], rows: stats.frequency.map((f) => [f.label, f.people]) }}
        >
          <DotPlot
            series={peopleSeries}
            dimension="Events registered for"
            measure="People"
            labelWidth="9rem"
            rows={stats.frequency.map((f) => ({
              id: f.label,
              label: `${f.label} ${f.label === "1" ? "event" : "events"}`,
              values: { people: f.people },
            }))}
          />
        </ChartCard>

      </div>

      <SeniorityByEvent rows={stats.seniorityByEvent} />

      <div className="grid gap-4 lg:grid-cols-2">
        <TopList
          title="Interest by topic"
          dimension="Topic"
          description="People who registered for at least one event covering each topic. Tag events on the Events page."
          data={stats.topics}
          empty="No event has topics yet."
        />
        <TopList
          title="Engines people use"
          dimension="Engine"
          description="What people said they work with on registration forms."
          data={stats.engines}
          empty="No guest list asked about engines."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopList title="Top organisations" dimension="Organisation" description="People per organisation (10 largest). Click one to see it in depth." data={stats.topOrgs} />
        <TopList
          title="People by role"
          dimension="Role"
          description="Job titles grouped into types of work, whatever the seniority."
          data={stats.roles}
          empty="No job titles have been grouped into roles yet."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopList
          title="Most loyal organisations"
          dimension="Organisation"
          description="Organisations with the most people who came to 2+ events. Click one to see it in depth."
          data={stats.loyalOrgs}
        />
      </div>
    </div>
  )
}

// ---------- Data ----------

function computeStats(people: Person[], events: LeaderEvent[]) {
  // First-time vs returning needs a known order, so only dated events are used.
  // Undated lists (e.g. "Miscellaneous events") overlap dated events and would
  // otherwise make those events' people look like returners.
  const order = events.filter((e) => e.date).sort((a, b) => a.date!.localeCompare(b.date!))
  const rank = new Map(order.map((e, i) => [e.id, i]))
  const perEvent = new Map(order.map((e) => [e.id, { firstTime: 0, returning: 0 }]))

  let registrations = 0
  for (const p of people) {
    registrations += new Set(p.registrations.map((r) => r.eventId ?? `list:${r.listId}`)).size
    const ids = [...new Set(p.registrations.map((r) => r.eventId).filter((id): id is string => !!id && rank.has(id)))]
    ids.sort((a, b) => rank.get(a)! - rank.get(b)!)
    ids.forEach((id, i) => {
      const bucket = perEvent.get(id)!
      if (i === 0) bucket.firstTime++
      else bucket.returning++
    })
  }

  const counts = people.map(eventCount)
  const freq = [1, 2, 3, 4, 5].map((n) => ({
    label: n === 5 ? "5+" : String(n),
    people: counts.filter((c) => (n === 5 ? c >= 5 : c === n)).length,
  }))

  // Organisations merged with their other spellings; answers like "Student" aren't organisations.
  const top = (list: Person[]) =>
    buildFacet(list.filter((p) => isOrganisation(p.company)), "company")
      .filter((o) => o.key !== NOT_SPECIFIED)
      .slice(0, 10)
      .map((o) => ({ label: o.label, people: o.count, href: orgHref(o.label) }))

  const tally = (values: (p: Person) => string[]) => {
    const counts = new Map<string, number>()
    for (const p of people) for (const v of new Set(values(p))) counts.set(v, (counts.get(v) ?? 0) + 1)
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([label, n]) => ({ label, people: n }))
  }
  const eventsById = new Map(events.map((e) => [e.id, e]))

  // Seniority: fixed order, "Unclear" last; people without a job title are left out.
  const seniorityCounts = new Map<string, number>()
  for (const p of people) if (p.seniority) seniorityCounts.set(p.seniority, (seniorityCounts.get(p.seniority) ?? 0) + 1)
  const seniority = SENIORITY_ORDER.filter((s) => seniorityCounts.has(s)).map((label) => ({ label, people: seniorityCounts.get(label)! }))

  // Share of each event's classified registrants (excluding "Unclear") in each group.
  const seniorityByEvent = [...events]
    .filter((e) => e.registrantCount > 0)
    .sort((a, b) => (a.date ?? "0000").localeCompare(b.date ?? "0000"))
    .map((e) => {
      const counts = new Map<string, number>()
      let classified = 0
      for (const p of people) {
        if (!p.seniority || p.seniority === "Unclear" || !p.registrations.some((r) => r.eventId === e.id)) continue
        counts.set(p.seniority, (counts.get(p.seniority) ?? 0) + 1)
        classified++
      }
      return { id: e.id, name: e.name, date: e.date, classified, counts }
    })
    .filter((e) => e.classified > 0)

  return {
    seniority,
    seniorityByEvent,
    topics: tally((p) => personTopics(p, eventsById).map((t) => t.topic)),
    engines: tally((p) => p.engines),
    people: people.length,
    eventCount: events.length,
    returningPeople: counts.filter((c) => c >= 2).length,
    registrations,
    perEvent: order
      .map((e) => ({
        id: e.id,
        name: e.name,
        date: e.date,
        label: shortDate(e.date!),
        ...perEvent.get(e.id)!,
      }))
      .filter((e) => e.firstTime + e.returning > 0),
    frequency: freq,
    topOrgs: top(people),
    roles: groupFacet(people, "roleGroup")
      .filter((o) => o.key !== NOT_SPECIFIED && o.key !== "Unclear")
      .sort((a, b) => b.count - a.count)
      .map((o) => ({ label: o.label, people: o.count })),
    loyalOrgs: top(people.filter((p) => eventCount(p) >= 2)),
  }
}

// ---------- Pieces ----------

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card size="sm" className="gap-0 py-3">
      <CardContent>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold">{value}</div>
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}

/** A chart with a title and a "View as table" toggle (the accessible alternative). */
function ChartCard({
  title,
  description,
  table,
  children,
}: {
  title: string
  description: string
  table: { columns: string[]; rows: (string | number)[][] }
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            {asTable ? <ScatterChartIcon /> : <TableIcon />}
            {asTable ? "Chart" : "Table"}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {asTable ? (
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {table.columns.map((c, i) => (
                    <TableHead key={c} className={i > 0 && typeof table.rows[0]?.[i] === "number" ? "text-right" : undefined}>
                      {c}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((r, i) => (
                  <TableRow key={i}>
                    {r.map((v, j) => (
                      <TableCell key={j} className={typeof v === "number" ? "text-right tabular-nums" : undefined}>
                        {typeof v === "number" ? v.toLocaleString() : v}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  )
}

/** Horizontal bar list for "top N" breakdowns. */
function TopList({
  title,
  dimension,
  description,
  data,
  empty = "No data for these filters.",
}: {
  title: string
  dimension: string
  description: string
  data: { label: string; people: number; href?: string }[]
  empty?: string
}) {
  return (
    <ChartCard title={title} description={description} table={{ columns: [dimension, "People"], rows: data.map((d) => [d.label, d.people]) }}>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <DotPlot
          series={peopleSeries}
          dimension={dimension}
          measure="People"
          defaultSort="desc"
          rows={data.map((d) => ({ id: d.label, label: d.label, href: d.href, values: { people: d.people } }))}
        />
      )}
    </ChartCard>
  )
}

const SENIORITY_COLUMNS = SENIORITY_ORDER.filter((s) => s !== "Unclear")

/**
 * Highlight table (Tableau style): one row per event, one column per seniority
 * group, each cell shaded by that group's share of the event's people.
 */
function SeniorityByEvent({
  rows,
}: {
  rows: { id: string; name: string; date: string | null; classified: number; counts: Map<string, number> }[]
}) {
  const [hover, setHover] = useState<{ row: string; col: string } | null>(null)
  const pctOf = (r: (typeof rows)[number], s: string) => (r.classified ? ((r.counts.get(s) ?? 0) / r.classified) * 100 : 0)
  const max = Math.max(1, ...rows.flatMap((r) => SENIORITY_COLUMNS.map((s) => pctOf(r, s))))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Seniority by event</CardTitle>
        <CardDescription>
          Share of each event’s people in each group, among those with a classified job title. Darker means a larger share.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No job titles have been classified yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-xs" onMouseLeave={() => setHover(null)}>
              <thead>
                <tr>
                  <th className="border-r border-b border-foreground/25 px-2 py-1 text-left font-semibold">Event</th>
                  {SENIORITY_COLUMNS.map((s) => (
                    <th
                      key={s}
                      scope="col"
                      className={cn(
                        "border-b border-foreground/25 px-1 py-1 text-center align-bottom font-semibold",
                        hover?.col === s && "text-primary",
                      )}
                    >
                      {s}
                    </th>
                  ))}
                  <th className="border-b border-l border-foreground/25 px-2 py-1 text-right font-semibold">People</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th
                      scope="row"
                      className="max-w-52 truncate border-r border-foreground/25 px-2 py-1 text-left font-normal"
                      title={r.name}
                    >
                      {r.name}
                      <span className="ml-1.5 text-muted-foreground">
                        {r.date ? parseDate(r.date).toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : "Misc."}
                      </span>
                    </th>
                    {SENIORITY_COLUMNS.map((s) => {
                      const pct = pctOf(r, s)
                      const strength = pct / max
                      return (
                        <td
                          key={s}
                          className="border border-card px-1 py-1 text-center tabular-nums"
                          style={{
                            background: `color-mix(in oklab, var(--chart-1) ${Math.round(strength * 85)}%, transparent)`,
                            color: strength > 0.55 ? "white" : undefined,
                          }}
                          title={`${r.name} · ${s}: ${(r.counts.get(s) ?? 0).toLocaleString()} of ${r.classified.toLocaleString()} (${pct.toFixed(0)}%)`}
                          onMouseEnter={() => setHover({ row: r.id, col: s })}
                        >
                          {pct >= 0.5 ? `${pct.toFixed(0)}%` : "–"}
                        </td>
                      )
                    })}
                    <td className="border-l border-foreground/25 px-2 py-1 text-right text-muted-foreground tabular-nums">
                      {r.classified.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
