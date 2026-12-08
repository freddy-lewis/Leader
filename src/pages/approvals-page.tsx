import { useMemo, useState } from "react"
import { toast } from "react-toastify"
import { BriefcaseIcon, CopyIcon, DownloadIcon, GaugeIcon, RotateCcwIcon, SearchIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Toggle } from "@/components/ui/toggle"
import { FacetFilter } from "@/components/facet-filter"
import { PersonSheet } from "@/components/person-sheet"
import { downloadCsv, toCSV } from "@/lib/csv"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { facetKey, groupFacet, usePeople, type Person } from "@/lib/people"
import { approvalsHref, eventHref } from "@/lib/router"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { cn } from "@/lib/utils"
import { InfoTip } from "@/components/info-tip"
import { APPROVALS_INFO, SCORING_INFO } from "@/lib/feature-info"
import { PageHeader } from "@/pages/events-page"

/** Statuses that already hold a seat. Everyone else registered (waitlist, pending, registered) is a candidate. */
const SEATED = new Set(["approved", "checked in", "confirmed", "accepted", "going"])

const DEFAULT_SENIORITY = ["Senior/Lead engineer", "Manager", "Executive/Founder"]
const ORG_CAPS = [0, 2, 3, 5, 10] // 0 = no limit

interface Weights {
  returning: boolean
  topics: boolean
  seniority: Set<string>
  roles: Set<string>
  orgCap: number
}

interface Candidate {
  person: Person
  status: string
  score: number
  reasons: string[]
  /** Past events (before this one) they came to, not waitlisted. */
  pastEvents: number
}

const monthYear = (date: string) =>
  new Date(date + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })

/** Score one registrant. Every point comes with a reason shown in the table. */
function scoreOf(p: Person, event: LeaderEvent, eventsById: Map<string, LeaderEvent>, w: Weights) {
  const reasons: string[] = []
  let score = 0
  const earlier = new Set(
    p.registrations
      .filter((r) => r.eventId && r.eventId !== event.id && r.status !== "waitlist" && r.eventDate && event.date && r.eventDate < event.date)
      .map((r) => r.eventId!),
  )
  if (w.returning && earlier.size) {
    score += Math.min(earlier.size, 3) * 2
    reasons.push(`Came to ${earlier.size} ${earlier.size === 1 ? "event" : "events"}`)
  }
  if (w.topics && event.topics.length) {
    const seen = new Set([...earlier].flatMap((id) => eventsById.get(id)?.topics ?? []))
    const overlap = event.topics.filter((t) => seen.has(t))
    if (overlap.length) {
      score += Math.min(overlap.length, 3)
      reasons.push(`Into ${overlap.slice(0, 2).join(", ")}${overlap.length > 2 ? ` +${overlap.length - 2}` : ""}`)
    }
  }
  if (p.seniority && w.seniority.has(p.seniority)) {
    score += 3
    reasons.push(p.seniority)
  }
  if (p.roleGroup && w.roles.has(p.roleGroup)) {
    score += 3
    reasons.push(p.roleGroup)
  }
  return { score, reasons, pastEvents: earlier.size }
}

/** Your own ticks and unticks for one event, remembered in this browser. */
function useOverrides(eventId: string | null) {
  const key = eventId ? `leader-approvals-${eventId}` : null
  const load = () => {
    try {
      const v = key ? JSON.parse(localStorage.getItem(key) ?? "{}") : {}
      return new Map<string, boolean>(Object.entries(v))
    } catch {
      return new Map<string, boolean>()
    }
  }
  // The page is remounted per event (see App), so loading once is enough.
  const [overrides, setOverrides] = useState(load)
  const save = (next: Map<string, boolean>) => {
    setOverrides(next)
    try {
      if (key) localStorage.setItem(key, JSON.stringify(Object.fromEntries(next)))
    } catch {
      // Storage blocked: choices last until reload.
    }
  }
  return { overrides, save }
}

export function ApprovalsPage({ events, eventId }: { events: LeaderEvent[]; eventId: string | null }) {
  const { people, error } = usePeople()
  const [seniority, setSeniority] = useState<Set<string>>(new Set(DEFAULT_SENIORITY))
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [returning, setReturning] = useState(true)
  const [topics, setTopics] = useState(true)
  const [orgCap, setOrgCap] = useState(5)
  const [seatsInput, setSeatsInput] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<Person | null>(null)
  const { overrides, save } = useOverrides(eventId)

  // Only upcoming events (today or later) with registrants, soonest first: approvals happen before an event.
  const today = todayISO()
  const choices = useMemo(
    () => events.filter((e) => e.registrantCount > 0 && e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!)),
    [events, today],
  )
  const event = choices.find((e) => e.id === eventId) ?? null
  const pastEvent = !event && eventId ? events.find((e) => e.id === eventId) : undefined

  const data = useMemo(() => {
    if (!people || !event) return null
    const eventsById = new Map(events.map((e) => [e.id, e]))
    const w: Weights = { returning, topics, seniority, roles, orgCap }
    const seated: Person[] = []
    const candidates: Candidate[] = []
    for (const p of people) {
      const here = p.registrations.filter((r) => r.eventId === event.id)
      if (!here.length) continue
      if (here.some((r) => SEATED.has(r.status))) {
        seated.push(p)
        continue
      }
      candidates.push({ person: p, status: here[0].status, ...scoreOf(p, event, eventsById, w) })
    }
    candidates.sort(
      (a, b) => b.score - a.score || b.pastEvents - a.pastEvents || a.person.name.localeCompare(b.person.name, undefined, { sensitivity: "base" }),
    )
    return { seated, candidates }
  }, [people, event, events, returning, topics, seniority, roles, orgCap])

  const capacity = event?.capacity ?? null
  const seatedCount = data?.seated.length ?? 0
  const defaultSeats = data ? (capacity !== null ? Math.max(capacity - seatedCount, 0) : Math.min(data.candidates.length, 50)) : 0
  const seats = seatsInput === null ? defaultSeats : Math.max(0, Number(seatsInput) || 0)

  // Pick the top scorers until the seats are full, keeping to the organisation limit
  // (people already seated count towards it). Your own ticks and unticks win.
  const plan = useMemo(() => {
    if (!data) return null
    const perOrg = new Map<string, number>()
    for (const p of data.seated) if (p.organisation) perOrg.set(facetKey(p.organisation), (perOrg.get(facetKey(p.organisation)) ?? 0) + 1)
    const chosen = new Set<string>()
    const capped = new Set<string>()
    for (const c of data.candidates) if (overrides.get(c.person.id) === true) chosen.add(c.person.id)
    for (const c of data.candidates) {
      if (chosen.size >= seats) break
      if (overrides.has(c.person.id)) continue
      const org = c.person.organisation ? facetKey(c.person.organisation) : null
      if (org && orgCap && (perOrg.get(org) ?? 0) >= orgCap) {
        capped.add(c.person.id)
        continue
      }
      chosen.add(c.person.id)
      if (org) perOrg.set(org, (perOrg.get(org) ?? 0) + 1)
    }
    return { chosen, capped }
  }, [data, seats, overrides, orgCap])

  const shown = useMemo(() => {
    if (!data) return []
    const terms = parseQuery(query)
    return terms
      ? data.candidates.filter((c) => matches(buildIndex([c.person.name, ...c.person.emails, c.person.organisation, c.person.role]), terms))
      : data.candidates
  }, [data, query])

  const rank = useMemo(() => new Map(data?.candidates.map((c, i) => [c.person.id, i + 1]) ?? []), [data])
  const chosenList = data && plan ? data.candidates.filter((c) => plan.chosen.has(c.person.id)) : []

  const toggle = (c: Candidate) => {
    const next = new Map(overrides)
    const isChosen = plan?.chosen.has(c.person.id)
    next.set(c.person.id, !isChosen)
    save(next)
  }

  function exportCsv() {
    if (!event) return
    downloadCsv(
      `${event.name} - approve.csv`,
      toCSV(
        ["name", "email", "organisation", "role", "seniority", "status", "score", "why"],
        chosenList.map((c) => [
          c.person.name,
          c.person.email,
          c.person.organisation,
          c.person.role,
          c.person.seniority ?? "",
          c.status,
          String(c.score),
          c.reasons.join("; "),
        ]),
      ),
    )
    toast.info(`Exported ${chosenList.length.toLocaleString()} people to approve`)
  }

  async function copyEmails() {
    try {
      await navigator.clipboard.writeText(chosenList.map((c) => c.person.email).join("\n"))
      toast.success(`Copied ${chosenList.length.toLocaleString()} emails`)
    } catch {
      toast.error("Couldn’t copy to the clipboard. Use Export instead.")
    }
  }

  const header = (
    <PageHeader
      title="Smart approvals"
      info={APPROVALS_INFO}
      description="Too many registrations for the seats? Rank who's waiting by what matters to you, then approve the top of the list in Luma."
      back={event || pastEvent ? { label: (event ?? pastEvent)!.name, href: eventHref((event ?? pastEvent)!.id) } : undefined}
    />
  )

  const eventPicker = (
    <Select value={eventId ?? ""} onValueChange={(id) => (window.location.hash = approvalsHref(id))}>
      <SelectTrigger className="w-full sm:w-96" aria-label="Event">
        <SelectValue placeholder="Choose an event" />
      </SelectTrigger>
      <SelectContent>
        {choices.map((e) => (
          <SelectItem key={e.id} value={e.id}>
            {e.name}
            {e.date ? ` (${monthYear(e.date)})` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  if (error) return <div className="flex flex-col gap-6">{header}<p role="alert" className="text-sm text-destructive">{error}</p></div>
  if (!event)
    return (
      <div className="flex flex-col gap-4">
        {header}
        {choices.length > 0 && eventPicker}
        <p className="text-sm text-muted-foreground">
          {pastEvent
            ? `${pastEvent.name} has already happened. Smart approvals are for upcoming events.`
            : choices.length
              ? "Pick an upcoming event to rank the people waiting for a seat."
              : "No upcoming events have registrations yet. Smart approvals appear on an upcoming event’s page once its guest list is imported."}
        </p>
      </div>
    )
  if (!data || !plan) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-muted-foreground">Loading registrations…</p></div>

  const roleOptions = groupFacet(data.candidates.map((c) => c.person), "roleGroup")
  const seniorityOptions = groupFacet(data.candidates.map((c) => c.person), "seniority")
  const edited = overrides.size > 0

  return (
    <div className="flex flex-col gap-4">
      {header}
      <PersonSheet person={selected} events={events} onOpenChange={(open) => !open && setSelected(null)} />
      {eventPicker}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
        <span>
          <span className="font-medium tabular-nums">{seatedCount.toLocaleString()}</span>{" "}
          <span className="text-muted-foreground">already approved</span>
        </span>
        <span className="text-muted-foreground">·</span>
        <span>
          <span className="font-medium tabular-nums">{data.candidates.length.toLocaleString()}</span>{" "}
          <span className="text-muted-foreground">waiting</span>
        </span>
        <span className="text-muted-foreground">·</span>
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Seats to fill</span>
          <Input
            type="number"
            min={0}
            value={seatsInput ?? String(defaultSeats)}
            onChange={(e) => setSeatsInput(e.target.value)}
            className="h-8 w-20 tabular-nums"
          />
        </label>
        {capacity !== null && seatsInput === null && defaultSeats === 0 && (
          <span className="text-xs text-muted-foreground">The event is at its capacity of {capacity.toLocaleString()}. Raise the seats to approve from the waitlist.</span>
        )}
        {capacity === null && seatsInput === null && (
          <span className="text-xs text-muted-foreground">No capacity set for this event, so this starts at {defaultSeats}.</span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <p className="text-sm font-medium">Prioritise</p>
          <InfoTip title={SCORING_INFO.title}>{SCORING_INFO.body}</InfoTip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle variant="outline" size="sm" pressed={returning} onPressedChange={setReturning} aria-label="Favour returning guests">
            Returning guests
          </Toggle>
          <Toggle
            variant="outline"
            size="sm"
            pressed={topics}
            onPressedChange={setTopics}
            disabled={!event.topics.length}
            title={event.topics.length ? undefined : "This event has no topics"}
            aria-label="Favour interest in this event's topics"
          >
            Interest in this event’s topics
          </Toggle>
          <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniority} onChange={setSeniority} />
          <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
          <Select value={String(orgCap)} onValueChange={(v) => setOrgCap(Number(v))}>
            <SelectTrigger size="sm" aria-label="Most people from one organisation">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ORG_CAPS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n ? `At most ${n} per organisation` : "No limit per organisation"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-md">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search name, email, organisation…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {edited && (
            <Button variant="ghost" size="sm" onClick={() => save(new Map())} title="Forget your own ticks and unticks for this event">
              <RotateCcwIcon />
              Undo my changes
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={copyEmails} disabled={!chosenList.length}>
            <CopyIcon />
            Copy emails
          </Button>
          <Button size="sm" onClick={exportCsv} disabled={!chosenList.length}>
            <DownloadIcon />
            Export {chosenList.length.toLocaleString()} to approve
          </Button>
        </div>
      </div>

      <p role="status" className="-mb-2 text-sm text-muted-foreground">
        <span className={cn("font-medium tabular-nums", chosenList.length > seats ? "text-destructive" : "text-foreground")}>
          {chosenList.length.toLocaleString()} of {seats.toLocaleString()}
        </span>{" "}
        seats picked
        {plan.capped.size > 0 && ` · ${plan.capped.size.toLocaleString()} skipped for the organisation limit`}
        {chosenList.length > seats && " · more ticked than there are seats"}
      </p>

      <div className="max-h-[calc(100vh-22rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <Table className="min-w-[960px]">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10"><span className="sr-only">Approve</span></TableHead>
              <TableHead className="w-12 text-right">#</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Organisation</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((c) => {
              const on = plan.chosen.has(c.person.id)
              const mine = overrides.has(c.person.id)
              return (
                <TableRow
                  key={c.person.id}
                  data-state={on ? "selected" : undefined}
                  className={cn("cursor-pointer", !on && "text-muted-foreground")}
                  onClick={() => setSelected(c.person)}
                >
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(c)}
                      aria-label={`Approve ${c.person.name || c.person.email}`}
                      className="size-4 cursor-pointer accent-primary"
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{rank.get(c.person.id)}</TableCell>
                  <TableCell>
                    <div className={cn("font-medium", on && "text-foreground")}>{c.person.name || "No name"}</div>
                    <div className="text-xs text-muted-foreground">{c.person.email}</div>
                  </TableCell>
                  <TableCell className="max-w-52 truncate" title={c.person.organisation}>
                    {c.person.organisation || "—"}
                    {plan.capped.has(c.person.id) && <div className="text-xs text-muted-foreground">Organisation limit reached</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div>{c.person.roleGroup ?? "—"}</div>
                    {c.person.seniority && c.person.seniority !== "Unclear" && <div className="text-xs text-muted-foreground">{c.person.seniority}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap capitalize">{c.status.replace(/_/g, " ")}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{c.score}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {mine && (
                        <Badge variant="outline" className="font-normal">
                          {on ? "Ticked by you" : "Unticked by you"}
                        </Badge>
                      )}
                      {c.reasons.map((r) => (
                        <Badge key={r} variant="secondary" className="font-normal">
                          {r}
                        </Badge>
                      ))}
                      {!c.reasons.length && !mine && <span className="text-xs">First time, no preferences matched</span>}
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
            {!shown.length && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {data.candidates.length ? "No one matches this search." : "No one is waiting: everyone registered already has a seat."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

