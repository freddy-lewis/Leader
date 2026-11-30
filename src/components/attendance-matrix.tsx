import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { eventCount, type Person, type Registration } from "@/lib/people"
import { capitalize, cn } from "@/lib/utils"

const PAGE = 50

type Sort = "events" | "name" | "recent"

/**
 * Dot matrix: one row per person, one column per event (oldest on the left).
 * A filled dot means they registered; a hollow ring means waitlisted.
 */
export function AttendanceMatrix({
  people,
  events,
  onSelect,
}: {
  people: Person[]
  events: LeaderEvent[]
  onSelect: (p: Person) => void
}) {
  const [sort, setSort] = useState<Sort>("events")
  const [limit, setLimit] = useState(PAGE)
  const [hover, setHover] = useState<{ person: Person; event: LeaderEvent; reg: Registration | undefined; col: number; row: number } | null>(null)

  // Undated events (e.g. "Miscellaneous") first, then oldest → newest.
  const columns = useMemo(
    () => [...events].filter((e) => e.registrantCount > 0).sort((a, b) => (a.date ?? "0000").localeCompare(b.date ?? "0000")),
    [events],
  )

  const sorted = useMemo(() => {
    const latest = (p: Person) => p.registrations.reduce((m, r) => (r.eventDate && r.eventDate > m ? r.eventDate : m), "")
    const byName = (a: Person, b: Person) => (a.name || a.email).localeCompare(b.name || b.email)
    return [...people].sort((a, b) =>
      sort === "events"
        ? eventCount(b) - eventCount(a) || latest(b).localeCompare(latest(a)) || byName(a, b)
        : sort === "recent"
          ? latest(b).localeCompare(latest(a)) || eventCount(b) - eventCount(a) || byName(a, b)
          : byName(a, b),
    )
  }, [people, sort])

  const shown = sorted.slice(0, limit)
  const colTotals = columns.map((e) => people.filter((p) => p.registrations.some((r) => r.eventId === e.id)).length)

  const label = (e: LeaderEvent) =>
    e.date ? parseDate(e.date).toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : "Misc."

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={sort}
          onValueChange={(v) => {
            if (!v) return
            setSort(v as Sort)
            setLimit(PAGE)
          }}
        >
          <ToggleGroupItem value="events">Most events</ToggleGroupItem>
          <ToggleGroupItem value="recent">Most recent</ToggleGroupItem>
          <ToggleGroupItem value="name">Name</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-chart-1" /> Registered
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-chart-1" /> Waitlisted
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1 rounded-full bg-muted-foreground/40" /> Not registered
          </span>
        </div>
      </div>

      <div className="relative overflow-x-auto rounded-lg border" onMouseLeave={() => setHover(null)}>
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-44 border-r border-foreground/25 bg-card px-3 py-2 text-left font-semibold">
                Person
              </th>
              <th className="bg-card px-2 py-2 text-right font-semibold">Events</th>
              {columns.map((e, i) => (
                <th
                  key={e.id}
                  title={`${e.name}${e.date ? ` · ${parseDate(e.date).toLocaleDateString(undefined, { dateStyle: "medium" })}` : ""}`}
                  className={cn("min-w-11 bg-card px-1 py-2 text-center font-medium whitespace-nowrap text-muted-foreground", hover?.col === i && "text-foreground")}
                >
                  {label(e)}
                </th>
              ))}
            </tr>
            <tr>
              <th className="sticky left-0 z-10 border-r border-b border-r-foreground/25 border-b-foreground/25 bg-card px-3 pb-2 text-left text-[11px] font-normal text-muted-foreground">
                People per event
              </th>
              <th className="border-b border-foreground/25 bg-card" />
              {colTotals.map((n, i) => (
                <th key={columns[i].id} className="border-b border-foreground/25 bg-card px-1 pb-2 text-center text-[11px] font-normal text-muted-foreground tabular-nums">
                  {n.toLocaleString()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((p, row) => {
              const regs = new Map(p.registrations.filter((r) => r.eventId).map((r) => [r.eventId!, r]))
              return (
                <tr key={p.id} className={cn("group", row % 2 === 1 && "bg-muted/50", hover?.row === row && "bg-primary/8")}>
                  <td className={cn("sticky left-0 z-10 max-w-56 border-r border-foreground/25 px-3 py-1 group-hover:bg-muted", row % 2 === 1 ? "bg-muted" : "bg-card")}>
                    <button
                      type="button"
                      onClick={() => onSelect(p)}
                      className="block w-full cursor-pointer truncate text-left hover:underline"
                      title={[p.name, p.organisation].filter(Boolean).join(" · ")}
                    >
                      {p.name || p.email}
                    </button>
                  </td>
                  <td className="px-2 py-1 text-right text-muted-foreground tabular-nums">{eventCount(p)}</td>
                  {columns.map((e, col) => {
                    const reg = regs.get(e.id)
                    const waitlisted = reg?.status.startsWith("waitlist")
                    return (
                      <td
                        key={e.id}
                        className={cn("h-7 text-center", hover?.col === col && "bg-muted/50")}
                        onMouseEnter={() => setHover({ person: p, event: e, reg, col, row })}
                      >
                        <span
                          className={cn(
                            "inline-block rounded-full align-middle",
                            reg
                              ? waitlisted
                                ? "size-2.5 border-2 border-chart-1"
                                : "size-2.5 bg-chart-1 ring-2 ring-card"
                              : "size-1 bg-muted-foreground/30",
                          )}
                        />
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {hover && (
        <p className="min-h-4 text-xs text-muted-foreground" aria-live="polite">
          <span className="font-medium text-foreground">{hover.person.name || hover.person.email}</span>
          {" · "}
          {hover.event.name}
          {hover.event.date ? ` (${parseDate(hover.event.date).toLocaleDateString(undefined, { dateStyle: "medium" })})` : ""}
          {" · "}
          {hover.reg
            ? `${capitalize(hover.reg.status)}${hover.reg.passes > 1 ? `, ${hover.reg.passes} passes` : ""}`
            : "Not registered"}
        </p>
      )}
      {!hover && <p className="min-h-4 text-xs text-muted-foreground">Hover a dot for details. Click a name to open their timeline.</p>}

      <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">
          Showing {shown.length.toLocaleString()} of {sorted.length.toLocaleString()} people
        </span>
        {shown.length < sorted.length && (
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
            Show {Math.min(PAGE, sorted.length - shown.length)} more
          </Button>
        )}
      </div>
    </div>
  )
}
