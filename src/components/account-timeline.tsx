import { useMemo, useState } from "react"
import { CalendarCheckIcon, CalendarClockIcon, KanbanIcon, LogInIcon, LogOutIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { accountTimeline, type TimelineKind } from "@/lib/account-timeline"
import type { LeaderEvent } from "@/lib/events"
import type { Person } from "@/lib/people"
import type { HistoryItem } from "@/lib/pipeline"
import { eventHref } from "@/lib/router"
import type { JobChange } from "@/lib/signals"

const ICONS: Record<TimelineKind, typeof KanbanIcon> = {
  event: CalendarCheckIcon,
  upcoming: CalendarClockIcon,
  joined: LogInIcon,
  left: LogOutIcon,
  pipeline: KanbanIcon,
}
const SHOWN = 8
const day = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

/** How you know a company, newest first: its events, people joining and leaving, and pipeline steps. */
export function AccountTimeline({
  company,
  people,
  events,
  changes,
  accountHistory,
  personHistory,
  onSelect,
}: {
  company: string
  people: Person[]
  events: LeaderEvent[]
  changes: JobChange[] | null
  accountHistory: HistoryItem[]
  personHistory: Map<string, HistoryItem[]> | null
  onSelect: (p: Person) => void
}) {
  const [all, setAll] = useState(false)
  const entries = useMemo(
    () => (changes && personHistory ? accountTimeline({ company, people, events, changes, accountHistory, personHistory }) : null),
    [company, people, events, changes, accountHistory, personHistory],
  )
  if (!entries) return <p className="text-xs text-muted-foreground">Loading the timeline…</p>
  if (!entries.length) return <p className="text-xs text-muted-foreground">Nothing dated yet: no events, moves or pipeline steps.</p>
  const shown = all ? entries : entries.slice(0, SHOWN)

  return (
    <div>
      <ol className="relative ml-2 border-l">
        {shown.map((t, i) => {
          const Icon = ICONS[t.kind]
          return (
            <li key={i} className="relative pb-3 pl-5 last:pb-0">
              <span className="absolute top-0.5 -left-[9px] flex size-[17px] items-center justify-center rounded-full border bg-card">
                <Icon className="size-2.5 text-primary" />
              </span>
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{day(t.date)}</span>
                {t.event ? (
                  <a href={eventHref(t.event.id)} className="font-medium hover:text-primary hover:underline">
                    {t.title}
                  </a>
                ) : (
                  <span className="font-medium">{t.title}</span>
                )}
                {t.kind === "upcoming" && <span className="text-xs text-primary">Coming up</span>}
                {t.first && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400" title="The first of your events anyone from this company registered for">
                    First event
                  </span>
                )}
              </div>
              {t.detail && <p className="text-xs text-muted-foreground">{t.detail}</p>}
              {(t.kind === "event" || t.kind === "upcoming" || t.people.some((x) => x.detail)) && (
                <p className="text-xs text-muted-foreground">
                  {t.people.map((x, k) => (
                    <span key={x.person.id}>
                      {k > 0 && ", "}
                      <button type="button" className="hover:text-primary" onClick={() => onSelect(x.person)}>
                        {x.person.name}
                      </button>
                      {x.detail && ` (${x.detail})`}
                    </span>
                  ))}
                </p>
              )}
              {t.kind !== "event" && t.kind !== "upcoming" && t.people.length === 1 && !t.people[0].detail && (
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => onSelect(t.people[0].person)}>
                  Open {t.people[0].person.name}
                </button>
              )}
            </li>
          )
        })}
      </ol>
      {entries.length > SHOWN && (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${entries.length}`}
        </Button>
      )}
    </div>
  )
}
