import { useMemo, useState } from "react"
import { Building2Icon, ExternalLinkIcon, SparklesIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { DotPlot, type DotSeries } from "@/components/dot-plot"
import { buildMix, type MixDimension, type Who } from "@/lib/audience-mix"
import { formatEventDate, parseDate, todayISO, type LeaderEvent } from "@/lib/events"
import { MIX_INFO } from "@/lib/feature-info"
import { usePeople } from "@/lib/people"
import { eventHref, mixHref, orgHref } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

const series: DotSeries[] = [
  { key: "here", label: "This event", color: "var(--chart-1)" },
  { key: "usual", label: "Usually", color: "var(--chart-2)" },
]

const monthYear = (date: string) => parseDate(date).toLocaleDateString(undefined, { month: "short", year: "numeric" })
const points = (d: number) => (d === 0 ? "same" : `${d > 0 ? "+" : "−"}${Math.abs(d)} ${Math.abs(d) === 1 ? "pt" : "pts"}`)

const WHO_LABEL: Record<Who, string> = { all: "Everyone registered", place: "With a place", waitlist: "Waitlisted" }

/** Events that can be compared: dated, with a guest list. Upcoming first (soonest first), then past (newest first). */
function choosable(events: LeaderEvent[]) {
  const today = todayISO()
  const dated = events.filter((e) => e.date && e.registrantCount > 0)
  return [
    ...dated.filter((e) => e.date! >= today).sort((a, b) => a.date!.localeCompare(b.date!)),
    ...dated.filter((e) => e.date! < today).sort((a, b) => b.date!.localeCompare(a.date!)),
  ]
}

/**
 * Who registered for one event, against who usually comes. Under Insights at
 * #/mix (the next upcoming event, else the latest), or #/mix/<event id> from an event's page.
 */
export function AudienceMixPage({ events, eventId, loading }: { events: LeaderEvent[]; eventId: string | null; loading: boolean }) {
  const options = useMemo(() => choosable(events), [events])
  const event = eventId ? events.find((e) => e.id === eventId) : options[0]
  const { people, error } = usePeople()
  const [who, setWho] = useState<Who>("all")
  const mix = useMemo(() => (people && event?.date ? buildMix(people, events, event, who) : null), [people, events, event, who])

  const picker = options.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={event?.id} onValueChange={(id) => (window.location.hash = mixHref(id))}>
        <SelectTrigger className="w-80 max-w-full" aria-label="Event">
          <SelectValue placeholder="Choose an event" />
        </SelectTrigger>
        <SelectContent>
          {options.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              <span className="truncate">{e.name}</span>
              <span className="text-muted-foreground">{monthYear(e.date!)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {event && (
        <Button variant="ghost" size="sm" asChild>
          <a href={eventHref(event.id)}>
            <ExternalLinkIcon />
            Event page
          </a>
        </Button>
      )}
    </div>
  )

  if (!event) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Audience mix" info={MIX_INFO} description="Who registered for an event, against who usually comes." action={picker} />
        <p className="text-sm text-muted-foreground">
          {loading ? "Loading…" : eventId ? "Event not found." : "No dated event has a guest list yet."}
        </p>
      </div>
    )
  }

  const hasWaitlist = event.placeCount < event.registrantCount
  const span = mix?.baselineEvents.length
    ? `${monthYear(mix.baselineEvents[mix.baselineEvents.length - 1].date!)} – ${monthYear(mix.baselineEvents[0].date!)}`
    : ""

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Audience mix"
        info={MIX_INFO}
        description={`Who registered for an event, against who usually comes. ${formatEventDate(event)}.`}
        action={picker}
      />

      {!event.date ? (
        <p className="text-sm text-muted-foreground">Undated events can’t be compared with earlier ones.</p>
      ) : error ? (
        <p className="text-sm text-destructive">Couldn’t load people: {error}</p>
      ) : !mix ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !mix.baselineEvents.length ? (
        <p className="text-sm text-muted-foreground">There are no earlier events with a guest list to compare with.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {hasWaitlist && (
              <ToggleGroup type="single" variant="outline" size="sm" value={who} onValueChange={(v) => v && setWho(v as Who)}>
                {(["all", "place", "waitlist"] as Who[]).map((w) => (
                  <ToggleGroupItem key={w} value={w}>
                    {WHO_LABEL[w]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            <p className="text-sm text-muted-foreground">
              {mix.count.toLocaleString()} {mix.count === 1 ? "person" : "people"}
              {who === "all" ? " registered" : who === "place" ? " with a place" : " waitlisted"}, against{" "}
              {mix.usualCount.toLocaleString()} registrations at your last {mix.baselineEvents.length} past{" "}
              {mix.baselineEvents.length === 1 ? "event" : "events"} ({span}).
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SparklesIcon className="size-4 text-muted-foreground" />
                What stands out
              </CardTitle>
              <CardDescription>Differences of 5 points or more from your usual audience.</CardDescription>
            </CardHeader>
            <CardContent>
              {mix.highlights.length ? (
                <ul className="flex flex-col gap-2">
                  {mix.highlights.map((h) => {
                    const Icon = h.diff > 0 ? TrendingUpIcon : TrendingDownIcon
                    return (
                      <li key={`${h.dimension}-${h.label}`} className="flex items-baseline gap-2 text-sm">
                        <Icon className="size-4 shrink-0 translate-y-0.5 text-muted-foreground" aria-hidden />
                        <span>
                          <strong className="font-medium">{h.label === "First event with you" ? "First-timers" : h.label}</strong>{" "}
                          <span className="text-muted-foreground">({h.dimension.toLowerCase()})</span> {h.diff > 0 ? "more" : "fewer"} than usual:{" "}
                          <span className="text-muted-foreground">
                            {h.herePct}% here, {h.usualPct}% usually ({points(h.diff)})
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">This audience looks much like your usual one.</p>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {mix.dims.map((d) => (
              <MixCard key={d.key} dim={d} />
            ))}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2Icon className="size-4 text-muted-foreground" />
                  Organisations
                </CardTitle>
                <CardDescription>
                  The 5 biggest organisations make up <strong className="font-medium text-foreground">{mix.top5}%</strong> of people here who named one, against{" "}
                  {mix.usualTop5}% at a usual event.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {mix.orgs.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Organisation</TableHead>
                        <TableHead className="text-right">People</TableHead>
                        <TableHead className="text-right">Here</TableHead>
                        <TableHead className="text-right">Usually</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {mix.orgs.map((o) => (
                        <TableRow key={o.company}>
                          <TableCell className="max-w-56 truncate">
                            <a href={orgHref(o.company)} className="hover:underline">
                              {o.company}
                            </a>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{o.here.toLocaleString()}</TableCell>
                          <TableCell className="text-right tabular-nums">{o.herePct}%</TableCell>
                          <TableCell className="text-right text-muted-foreground tabular-nums">{o.usualPct}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="py-6 text-center text-sm text-muted-foreground">No organisations given.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

const DESCRIPTIONS: Record<MixDimension["key"], string> = {
  returning: "Whether this was their first event with you.",
  seniority: "From job titles. People with none, or unclear ones, aren’t counted.",
  role: "Type of work, from job titles. People with none, or unclear ones, aren’t counted.",
  orgType: "Kind of organisation they work at. Unclear ones aren’t counted.",
  tools: "Of people asked which engines / warehouses they use. People can pick several, so shares add up to more than 100%.",
}

function MixCard({ dim }: { dim: MixDimension }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{dim.title}</CardTitle>
        <CardDescription>
          {DESCRIPTIONS[dim.key]} Based on {dim.hereKnown.toLocaleString()} here and {dim.usualKnown.toLocaleString()} usually.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DotPlot
          series={series}
          dimension={dim.title}
          subDimension="Change"
          subWidth="4.5rem"
          measure="% of people"
          legendTitle="Share of people"
          labelWidth="minmax(7rem, 11rem)"
          rows={dim.rows.map((r) => ({
            id: r.label,
            label: r.label,
            sublabel: points(r.diff),
            values: { here: r.herePct, usual: r.usualPct },
          }))}
        />
      </CardContent>
    </Card>
  )
}
