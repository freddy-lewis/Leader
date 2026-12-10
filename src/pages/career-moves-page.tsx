import { useEffect, useMemo, useState } from "react"
import { ArrowRightIcon, DownloadIcon, LinkIcon, SearchIcon, TrendingUpIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { parseDate } from "@/lib/events"
import { CAREER_MOVES_INFO } from "@/lib/feature-info"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { PageHeader } from "@/pages/events-page"

interface Step {
  organisation: string
  role: string
  from: string | null
  to: string | null
  events: number
  firstEvent: string
}

interface Person {
  id: string
  name: string
  linkedin: string
  history: Step[]
  now: { title: string; company: string; location: string; lookedUpAt: string } | null
  seniorityThen: string | null
  seniorityNow: string | null
  changedBetweenEvents: boolean
  changedEmployer: boolean
  changedTitle: boolean
  movedUp: boolean
}

interface CareerMoves {
  people: Person[]
  counts: { people: number; withCurrentJob: number; changedEmployer: number; changedTitle: number; movedUp: number; changedBetweenEvents: number }
}

type Show = "all" | "employer" | "title" | "up" | "between"
const PAGE = 100
const n = (x: number) => x.toLocaleString()
const month = (d: string | null) => (d ? parseDate(d).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : null)
const job = (role: string, organisation: string) => [role, organisation].filter(Boolean).join(" at ")
const when = (s: Step) => {
  const a = month(s.from)
  const b = month(s.to)
  const span = !a ? "Undated list" : a === b || !b ? a : `${a} – ${b}`
  return `${span} · ${s.events} ${s.events === 1 ? "event" : "events"}`
}

/**
 * Career moves: the older data. What people typed at each event they registered for,
 * next to their current job from enrichment, to follow career moves over time.
 */
export function CareerMovesPage() {
  const [data, setData] = useState<CareerMoves | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState<Show>("all")
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => {
    let cancelled = false
    api<CareerMoves>("GET", "/career-moves")
      .then((r) => !cancelled && setData(r))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  const index = useMemo(
    () =>
      new Map(
        (data?.people ?? []).map((p) => [
          p.id,
          buildIndex([p.name, ...p.history.flatMap((s) => [s.role, s.organisation]), p.now?.title ?? "", p.now?.company ?? ""]),
        ]),
      ),
    [data],
  )

  const shown = useMemo(() => {
    const terms = parseQuery(query)
    return (data?.people ?? []).filter((p) => {
      if (show === "employer" && !p.changedEmployer) return false
      if (show === "title" && !p.changedTitle) return false
      if (show === "up" && !p.movedUp) return false
      if (show === "between" && !p.changedBetweenEvents) return false
      return !terms || matches(index.get(p.id)!, terms)
    })
  }, [data, show, query, index])

  function exportCsv() {
    const rows = shown.map((p) => {
      const first = p.history[0]
      const last = p.history.at(-1)
      return [
        p.name,
        p.linkedin,
        first ? job(first.role, first.organisation) : "",
        first?.from ?? "",
        last ? job(last.role, last.organisation) : "",
        last?.to ?? "",
        p.history.map((s) => `${job(s.role, s.organisation)} (${s.from ?? "undated"}${s.to && s.to !== s.from ? ` to ${s.to}` : ""})`).join("; "),
        p.now?.title ?? "",
        p.now?.company ?? "",
        p.now?.location ?? "",
        p.seniorityThen ?? "",
        p.seniorityNow ?? "",
        p.changedEmployer ? "yes" : "",
        p.changedTitle ? "yes" : "",
        p.movedUp ? "yes" : "",
      ]
    })
    downloadCsv(
      "leader-career-moves.csv",
      toCSV(
        ["name", "linkedin", "first_answer", "first_date", "last_answer", "last_date", "history", "current_title", "current_company", "current_location", "seniority_then", "seniority_now", "changed_employer", "changed_title", "moved_up"],
        rows,
      ),
    )
  }

  const header = (
    <PageHeader
      title="Career moves"
      info={CAREER_MOVES_INFO}
      description="What people told you at each event, next to where they work now: new employers, new job titles, promotions."
    />
  )
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!data)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const c = data.counts
  return (
    <div className="flex flex-col gap-4">
      {header}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name, job title, organisation…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE)
            }}
            className="pl-8"
          />
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>
          <DownloadIcon />
          Export
        </Button>
      </div>

      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={show}
        onValueChange={(v) => {
          if (v) setShow(v as Show)
          setLimit(PAGE)
        }}
        className="flex-wrap"
      >
        <ToggleGroupItem value="all">Everyone · {n(c.people)}</ToggleGroupItem>
        <ToggleGroupItem value="employer">New employer · {n(c.changedEmployer)}</ToggleGroupItem>
        <ToggleGroupItem value="title">New job title · {n(c.changedTitle)}</ToggleGroupItem>
        <ToggleGroupItem value="up">Moved up · {n(c.movedUp)}</ToggleGroupItem>
        <ToggleGroupItem value="between">Changed between your events · {n(c.changedBetweenEvents)}</ToggleGroupItem>
      </ToggleGroup>

      <p className="text-sm text-muted-foreground" role="status">
        {n(shown.length)} {shown.length === 1 ? "person" : "people"} · {n(c.withCurrentJob)} with a current job looked up
      </p>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="min-w-[900px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>What they told you</TableHead>
              <TableHead>Now</TableHead>
              <TableHead>Seniority</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.slice(0, limit).map((p) => (
              <TableRow key={p.id}>
                <TableCell className="align-top">
                  <div className="flex items-center gap-1.5 font-medium">
                    {p.name || <span className="text-muted-foreground italic">No name</span>}
                    {p.linkedin && (
                      <a
                        href={p.linkedin}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${p.name}'s LinkedIn profile`}
                        className="text-muted-foreground hover:text-primary"
                      >
                        <LinkIcon className="size-3" />
                      </a>
                    )}
                  </div>
                </TableCell>
                <TableCell className="max-w-96 align-top whitespace-normal">
                  {p.history.length ? (
                    <ol className="flex flex-col gap-1.5">
                      {p.history.map((s, i) => (
                        <li key={i}>
                          <div>{job(s.role, s.organisation)}</div>
                          <div className="text-xs text-muted-foreground" title={`First given at ${s.firstEvent}`}>
                            {when(s)}
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <span className="text-muted-foreground">Nothing given</span>
                  )}
                </TableCell>
                <TableCell className="max-w-80 align-top whitespace-normal">
                  {p.now ? (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {job(p.now.title, p.now.company)}
                        {p.changedEmployer && (
                          <Badge variant="secondary" className="font-normal">
                            New employer
                          </Badge>
                        )}
                      </div>
                      {p.now.location && <div className="text-xs text-muted-foreground">{p.now.location}</div>}
                    </>
                  ) : (
                    <span className="text-muted-foreground">Not looked up</span>
                  )}
                </TableCell>
                <TableCell className="align-top">
                  {p.seniorityThen || p.seniorityNow ? (
                    <span className="flex flex-wrap items-center gap-1 text-sm">
                      <span className={p.seniorityThen ? undefined : "text-muted-foreground"}>{p.seniorityThen ?? "—"}</span>
                      <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-label="now" />
                      <span className={p.seniorityNow ? undefined : "text-muted-foreground"}>{p.seniorityNow ?? "—"}</span>
                      {p.movedUp && <TrendingUpIcon className="size-4 text-primary" aria-label="Moved up" />}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {shown.length > limit && (
        <Button variant="outline" className="self-center" onClick={() => setLimit((l) => l + PAGE)}>
          Show {n(Math.min(PAGE, shown.length - limit))} more of {n(shown.length - limit)}
        </Button>
      )}
    </div>
  )
}
