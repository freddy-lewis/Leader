import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts"
import { BriefcaseIcon, Building2Icon, TableIcon, XIcon, BarChart3Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FacetFilter } from "@/components/facet-filter"
import { api } from "@/lib/api"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { NOT_SPECIFIED, buildFacet, eventCount, facetKey, type Person } from "@/lib/people"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

const perEventConfig = {
  firstTime: { label: "First-time", color: "var(--chart-1)" },
  returning: { label: "Returning", color: "var(--chart-2)" },
} satisfies ChartConfig

const singleConfig = { people: { label: "People", color: "var(--chart-1)" } } satisfies ChartConfig

const shortDate = (date: string) =>
  parseDate(date).toLocaleDateString(undefined, { month: "short", year: "2-digit" })

export function AnalyticsPage({ events }: { events: LeaderEvent[] }) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [orgs, setOrgs] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())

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
  const { filtered, orgOptions, roleOptions } = useMemo(() => {
    const inOrgs = (p: Person) => !orgs.size || orgs.has(facetKey(p.organisation))
    const inRoles = (p: Person) => !roles.size || roles.has(facetKey(p.role))
    return {
      filtered: all.filter((p) => inOrgs(p) && inRoles(p)),
      orgOptions: buildFacet(all.filter(inRoles), "organisation"),
      roleOptions: buildFacet(all.filter(inOrgs), "role"),
    }
  }, [all, orgs, roles])
  const filtering = orgs.size > 0 || roles.size > 0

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
        {filtering && (
          <Button variant="ghost" size="sm" onClick={() => { setOrgs(new Set()); setRoles(new Set()) }}>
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

      <ChartCard
        title="Registrations per event"
        description="Each bar is one dated event, oldest first. Returning people registered for an earlier dated event too. Undated lists (Miscellaneous events) aren’t shown."
        table={{
          columns: ["Event", "Date", "First-time", "Returning", "Total"],
          rows: stats.perEvent.map((e) => [e.name, e.date!, e.firstTime, e.returning, e.firstTime + e.returning]),
        }}
      >
        <ChartContainer config={perEventConfig} className="aspect-auto h-80 w-full">
          <BarChart data={stats.perEvent} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeOpacity={0.5} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tickMargin={8} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
            <ChartTooltip
              cursor={{ fillOpacity: 0.4 }}
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const e = payload?.[0]?.payload as (typeof stats.perEvent)[number] | undefined
                    return e ? `${e.name}${e.date ? ` · ${shortDate(e.date)}` : ""}` : ""
                  }}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar isAnimationActive={false} dataKey="firstTime" stackId="a" fill="var(--color-firstTime)" stroke="var(--card)" strokeWidth={2} />
            <Bar isAnimationActive={false} dataKey="returning" stackId="a" fill="var(--color-returning)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="How many events people register for"
          description="Number of people by how many events they’ve registered for."
          table={{ columns: ["Events", "People"], rows: stats.frequency.map((f) => [f.label, f.people]) }}
        >
          <ChartContainer config={singleConfig} className="aspect-auto h-64 w-full">
            <BarChart data={stats.frequency} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeOpacity={0.5} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
              <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
              <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent labelFormatter={(l) => `${l} ${l === "1" ? "event" : "events"}`} />} />
              <Bar isAnimationActive={false} dataKey="people" fill="var(--color-people)" radius={[4, 4, 0, 0]}>
                <LabelList dataKey="people" position="top" className="fill-muted-foreground" fontSize={11} />
              </Bar>
            </BarChart>
          </ChartContainer>
        </ChartCard>

        <TopList title="Top organisations" description="People per organisation (10 largest)." data={stats.topOrgs} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopList title="Top roles" description="People per job title (10 largest)." data={stats.topRoles} />
        <TopList
          title="Most loyal organisations"
          description="Organisations with the most people who came to 2+ events."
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

  const top = (list: Person[], field: "organisation" | "role") =>
    buildFacet(list, field)
      .filter((o) => o.key !== NOT_SPECIFIED)
      .slice(0, 10)
      .map((o) => ({ label: o.label, people: o.count }))

  return {
    people: people.length,
    eventCount: events.length,
    returningPeople: counts.filter((c) => c >= 2).length,
    registrations,
    perEvent: order
      .map((e) => ({
        name: e.name,
        date: e.date,
        label: shortDate(e.date!),
        ...perEvent.get(e.id)!,
      }))
      .filter((e) => e.firstTime + e.returning > 0),
    frequency: freq,
    topOrgs: top(people, "organisation"),
    topRoles: top(people, "role"),
    loyalOrgs: top(people.filter((p) => eventCount(p) >= 2), "organisation"),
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
            {asTable ? <BarChart3Icon /> : <TableIcon />}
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
function TopList({ title, description, data }: { title: string; description: string; data: { label: string; people: number }[] }) {
  return (
    <ChartCard title={title} description={description} table={{ columns: ["Name", "People"], rows: data.map((d) => [d.label, d.people]) }}>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No data for these filters.</p>
      ) : (
        <ChartContainer config={singleConfig} className="aspect-auto w-full" style={{ height: Math.max(120, data.length * 30 + 16) }}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis
              type="category"
              dataKey="label"
              tickLine={false}
              axisLine={false}
              width={160}
              fontSize={12}
              tickFormatter={(v: string) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)}
            />
            <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent />} />
            <Bar isAnimationActive={false} dataKey="people" fill="var(--color-people)" radius={[0, 4, 4, 0]} barSize={18}>
              <LabelList dataKey="people" position="right" className="fill-muted-foreground" fontSize={11} />
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </ChartCard>
  )
}
