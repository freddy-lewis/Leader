import { useState } from "react"
import { toast } from "react-toastify"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DotPlot, type DotSeries } from "@/components/dot-plot"
import { api } from "@/lib/api"
import { parseDate, todayISO, type LeaderEvent } from "@/lib/events"
import { TURNOUT_INFO } from "@/lib/feature-info"
import { eventHref } from "@/lib/router"
import { came, countedEvents, forecastTurnout, percent, showUpRate, typicalRate } from "@/lib/turnout"
import { Stat } from "@/pages/event-detail-page"
import { PageHeader } from "@/pages/events-page"

const turnoutSeries: DotSeries[] = [
  { key: "places", label: "Had a place", color: "var(--chart-1)" },
  { key: "came", label: "Came", color: "var(--chart-2)" },
]

const shortDate = (date: string) => parseDate(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })

/**
 * Turnout across events: enter headcounts for past events, see show-up rates,
 * and expected turnout for upcoming ones. Check-ins weren't used in Luma, so
 * the headcount is the only measure of who came.
 */
export function TurnoutPage({ events, loading, onSaved }: { events: LeaderEvent[]; loading: boolean; onSaved: () => void }) {
  const today = todayISO()
  const past = events.filter((e) => e.date && e.date < today).sort((a, b) => b.date!.localeCompare(a.date!))
  const upcoming = events.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))
  const counted = countedEvents(events)
  const typical = typicalRate(events)
  const next = upcoming[0]
  const nextForecast = next ? forecastTurnout(next, events) : null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Turnout"
        info={TURNOUT_INFO}
        description="How many people actually turn up, from your headcounts or check-ins, and what to expect at upcoming events."
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Card size="sm">
          <CardContent>
            <dt className="text-xs text-muted-foreground">Typical show-up rate</dt>
            <dd className="text-2xl font-semibold tabular-nums">{typical === null ? "—" : percent(typical)}</dd>
            <dd className="text-xs text-muted-foreground">
              {typical === null ? "Add headcounts below" : "of people with a place turn up"}
            </dd>
          </CardContent>
        </Card>
        <Stat label="Past events counted" value={counted.length} note={`of ${past.length.toLocaleString()} past ${past.length === 1 ? "event" : "events"}`} />
        <Card size="sm" className="col-span-2 lg:col-span-1">
          <CardContent>
            <dt className="truncate text-xs text-muted-foreground">Expected at {next ? next.name : "your next event"}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{nextForecast ? `~${nextForecast.expected.toLocaleString()}` : "—"}</dd>
            <dd className="text-xs text-muted-foreground">
              {!next
                ? "No upcoming events"
                : nextForecast
                  ? `${nextForecast.low !== nextForecast.high ? `${nextForecast.low.toLocaleString()}–${nextForecast.high.toLocaleString()} of ` : "of "}${next.placeCount.toLocaleString()} with a place`
                  : !next.placeCount
                    ? "Upload its guest list to forecast"
                    : "Add headcounts to forecast"}
            </dd>
          </CardContent>
        </Card>
      </dl>

      {upcoming.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Upcoming events</CardTitle>
            <CardDescription>
              People with a place × the typical show-up rate of past events
              {counted.length ? `, from ${counted.length} counted ${counted.length === 1 ? "event" : "events"}` : ""}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Have a place</TableHead>
                  <TableHead className="text-right">Expected</TableHead>
                  <TableHead className="text-right">Range</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcoming.map((e) => {
                  const f = forecastTurnout(e, events)
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="max-w-80 truncate">
                        <a href={eventHref(e.id)} className="hover:underline">
                          {e.name}
                        </a>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{shortDate(e.date!)}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.placeCount ? e.placeCount.toLocaleString() : "—"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{f ? `~${f.expected.toLocaleString()}` : "—"}</TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {f ? `${f.low.toLocaleString()}–${f.high.toLocaleString()}` : !e.placeCount ? "No guest list" : "Needs headcounts"}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Past events</CardTitle>
          <CardDescription>
            Type your best count of people in the room; it saves when you press Enter or click away. Leave it empty if you don’t know: events
            with check-ins use those instead.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading && !events.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : past.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Had a place</TableHead>
                  <TableHead className="text-right">Checked in</TableHead>
                  <TableHead className="w-32 text-right">Came (headcount)</TableHead>
                  <TableHead className="text-right">Show-up rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {past.map((e) => {
                  const rate = showUpRate(e)
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="max-w-80 truncate">
                        <a href={eventHref(e.id)} className="hover:underline">
                          {e.name}
                        </a>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{shortDate(e.date!)}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.placeCount ? e.placeCount.toLocaleString() : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.checkedInCount ? e.checkedInCount.toLocaleString() : "—"}</TableCell>
                      <TableCell className="py-1 text-right">
                        <HeadcountInput key={`${e.id}-${e.headcount}`} event={e} onSaved={onSaved} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{rate === null ? "—" : percent(rate)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No past events yet.</p>
          )}
        </CardContent>
      </Card>

      {counted.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Places and turnout</CardTitle>
            <CardDescription>Counted past events, oldest first. The gap between the dots is the people who had a place but didn’t come.</CardDescription>
          </CardHeader>
          <CardContent>
            <DotPlot
              series={turnoutSeries}
              dimension="Event"
              subDimension="Date"
              measure="People"
              legendTitle="People"
              labelWidth="minmax(8rem, 16rem)"
              rows={counted.map((e) => ({
                id: e.id,
                label: e.name,
                href: eventHref(e.id),
                sublabel: `${shortDate(e.date!)}${came(e)!.from === "check-ins" ? " · check-ins" : ""}`,
                values: { places: e.placeCount, came: came(e)!.n },
              }))}
            />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

/** A headcount cell: saves on Enter or blur when the value changed; Escape puts it back. */
function HeadcountInput({ event, onSaved }: { event: LeaderEvent; onSaved: () => void }) {
  const initial = event.headcount === null ? "" : String(event.headcount)
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)
  const value = draft.trim() === "" ? null : Number(draft)
  const valid = value === null || (Number.isInteger(value) && value >= 0)

  async function save() {
    if (draft === initial || saving) return
    if (!valid) {
      toast.error("The headcount must be a whole number.")
      setDraft(initial)
      return
    }
    setSaving(true)
    try {
      await api("PUT", `/events/${event.id}/headcount`, { headcount: value })
      onSaved()
    } catch (err) {
      toast.error(`Couldn’t save the headcount: ${(err as Error).message}`)
      setDraft(initial)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Input
      type="number"
      inputMode="numeric"
      min={0}
      value={draft}
      disabled={saving}
      placeholder="—"
      aria-label={`Headcount for ${event.name}`}
      aria-invalid={!valid}
      className="ml-auto h-8 w-24 text-right tabular-nums"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
        if (e.key === "Escape") setDraft(initial)
      }}
    />
  )
}
