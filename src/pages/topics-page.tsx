import { useMemo } from "react"
import { LightbulbIcon, TagsIcon, WrenchIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { InfoTip } from "@/components/info-tip"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { TOPICS_INFO, TOPIC_DRAW_INFO } from "@/lib/feature-info"
import { usePeople } from "@/lib/people"
import { eventHref } from "@/lib/router"
import { buildDemand, monthsLabel, monthsSince, type TopicDemand } from "@/lib/topic-demand"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/pages/events-page"

const monthYear = (date: string) => parseDate(date).toLocaleDateString(undefined, { month: "short", year: "numeric" })

/** Topics with a draw first (best first), then ones never run. */
const byDraw = (a: TopicDemand, b: TopicDemand) =>
  (b.draw ?? -1) - (a.draw ?? -1) || b.events.length - a.events.length || a.topic.localeCompare(b.topic)

/** Topic demand planner: what your people want that you haven't run lately. */
export function TopicsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const demand = useMemo(() => (people ? buildDemand(people, events) : null), [people, events])

  const header = (
    <PageHeader
      title="Topic demand"
      info={TOPICS_INFO}
      description="What to run next: which topics drew people, and which tools your people use that no talk has covered."
    />
  )
  if (error) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-destructive">Couldn’t load people: {error}</p></div>
  if (!demand) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-muted-foreground">Loading…</p></div>

  const topics = [...demand.topics].sort(byDraw)

  return (
    <div className="flex flex-col gap-6">
      {header}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <LightbulbIcon className="size-4 text-muted-foreground" />
            Ideas for your next event
          </CardTitle>
          <CardDescription>Tools many of your people use that no talk has covered, then topics that drew well but haven’t run for 6 months or more.</CardDescription>
        </CardHeader>
        <CardContent>
          {demand.ideas.length ? (
            <ol className="flex flex-col divide-y">
              {demand.ideas.map((idea) => (
                <li key={`${idea.kind}-${idea.name}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                  <span className="font-medium">{idea.name}</span>
                  <Badge variant="outline" className="font-normal">
                    {idea.kind === "tool" ? "Tool people use" : "Topic"}
                  </Badge>
                  <span className="basis-full text-sm text-muted-foreground">{idea.reason}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing stands out: every popular tool has been covered and strong topics have run recently.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <WrenchIcon className="size-4 text-muted-foreground" />
            Tools your people use
          </CardTitle>
          <CardDescription>
            From the “engines / warehouses” question on registration forms: {demand.answered.toLocaleString()} people answered. A tool counts as covered when a talk
            mentions it, a speaker works there, or an event is tagged with it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {demand.tools.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tool</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="text-right">Of those asked</TableHead>
                  <TableHead className="text-right">At your last 3 events</TableHead>
                  <TableHead>Covered</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {demand.tools.map((t) => (
                  <TableRow key={t.tool}>
                    <TableCell className="font-medium">{t.tool}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.people.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{Math.round(t.share * 100)}%</TableCell>
                    <TableCell className="text-right tabular-nums">{t.recent.toLocaleString()}</TableCell>
                    <TableCell className="max-w-96 truncate">
                      {t.covered.length ? (
                        <a href={eventHref(t.covered[0].event.id)} className="hover:underline" title={t.covered.map((c) => c.talk ?? c.event.name).join("\n")}>
                          {t.covered.length} {t.covered.length === 1 ? "time" : "times"}, last {monthYear(t.lastCovered!)}
                          {t.covered[0].talk ? `: ${t.covered[0].talk}` : ""}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">Never</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No guest list asked which tools people use.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TagsIcon className="size-4 text-muted-foreground" />
            Topics you’ve run
          </CardTitle>
          <CardDescription>
            From the topics on your past events ({demand.pastCount} with a guest list). “vs nearby” compares a topic’s events with the 4 events closest to each in
            date, since your events have grown a lot. Registrations include the waitlist.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Topic</TableHead>
                <TableHead className="text-right">Events</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead className="text-right">Avg registered</TableHead>
                <TableHead className="text-right">
                  <span className="inline-flex items-center gap-1">
                    vs nearby
                    <InfoTip title={TOPIC_DRAW_INFO.title}>{TOPIC_DRAW_INFO.body}</InfoTip>
                  </span>
                </TableHead>
                <TableHead className="text-right">New people / event</TableHead>
                <TableHead className="text-right">People reached</TableHead>
                <TableHead className="text-right">Talks</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topics.map((t) => {
                const never = !t.events.length
                const months = t.lastRun ? monthsSince(t.lastRun) : null
                return (
                  <TableRow key={t.topic} className={cn(never && "text-muted-foreground")}>
                    <TableCell className="font-medium">
                      {t.topic}
                      {t.next && (
                        <a href={eventHref(t.next.id)} className="ml-2">
                          <Badge variant="secondary" className="font-normal">
                            Next: {monthYear(t.next.date!)}
                          </Badge>
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{t.events.length || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {never ? (
                        "Never"
                      ) : (
                        <a href={eventHref(t.events[0].id)} className="hover:underline" title={t.events.map((e) => `${e.date} ${e.name}`).join("\n")}>
                          {monthYear(t.lastRun!)}
                          <span className={cn("ml-1.5 text-xs", months! >= 6 ? "font-medium text-foreground" : "text-muted-foreground")}>
                            {monthsLabel(months!)} ago
                          </span>
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{never ? "—" : Math.round(t.avgRegistered).toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.draw === null ? "—" : `${t.draw >= 1 ? "+" : "−"}${Math.abs(Math.round((t.draw - 1) * 100))}%`}</TableCell>
                    <TableCell className="text-right tabular-nums">{never ? "—" : Math.round(t.avgFirstTime).toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{never ? "—" : t.reach.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.talks || "—"}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
