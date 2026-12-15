import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "react-toastify"
import { CheckIcon, ExternalLinkIcon, SearchIcon, Undo2Icon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { formatEventDate, parseDate, todayISO, type LeaderEvent } from "@/lib/events"
import { CHECKIN_INFO } from "@/lib/feature-info"
import type { Person } from "@/lib/people"
import { useAccountPipeline } from "@/lib/pipeline"
import { priorities, type Priority } from "@/lib/playbook"
import { scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { checkinHref, emailsHref, eventHref } from "@/lib/router"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/pages/events-page"

type Show = "all" | "waiting" | "in" | "meet"

const SHOWN = 100
const STATUS_ORDER = ["checked in", "approved", "confirmed", "accepted", "going", "registered", "waitlist", "waitlisted"]
const rank = (s: string) => (STATUS_ORDER.indexOf(s) === -1 ? STATUS_ORDER.length : STATUS_ORDER.indexOf(s))
const isWaitlist = (s: string) => s.startsWith("waitlist")
const monthYear = (date: string) => parseDate(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })

/**
 * Events you can check people in at: today's first, then upcoming (soonest first),
 * then past ones with a guest list (newest first). Upcoming events are listed even
 * before their guest list is imported, since Leader's own RSVPs count as guests.
 */
function choosable(events: LeaderEvent[]) {
  const today = todayISO()
  const dated = events.filter((e) => e.date)
  return [
    ...dated.filter((e) => e.date === today),
    ...dated.filter((e) => e.date! > today).sort((a, b) => a.date!.localeCompare(b.date!)),
    ...dated.filter((e) => e.date! < today && e.registrantCount > 0).sort((a, b) => b.date!.localeCompare(a.date!)),
  ]
}

interface Guest {
  person: Person
  /** Their status in the guest list, or "rsvp" for someone who said yes on Leader's RSVP page. */
  status: string
  checkedIn: boolean
  /** When they were checked in here; null for check-ins that came from a Luma export. */
  at: string | null
}

/** Check people in at the door: #/checkin (today's or the next event) or #/checkin/<event id>. */
export function CheckinPage({ events, eventId, loading, onChanged }: { events: LeaderEvent[]; eventId: string | null; loading: boolean; onChanged: () => void }) {
  const options = useMemo(() => choosable(events), [events])
  const event = eventId ? events.find((e) => e.id === eventId) : options[0]
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [show, setShow] = useState<Show>("all")
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [rsvps, setRsvps] = useState<{ personId: string; checkedInAt: string | null }[]>([])
  const search = useRef<HTMLInputElement>(null)
  const { icp } = useIcp()
  const { accounts: accountPipeline } = useAccountPipeline()
  // Who sales should meet: Hot leads, people from Hot accounts, anyone in the pipeline.
  const matters = useMemo(() => {
    if (!people || !icp || !accountPipeline) return new Map<string, Priority>()
    const leads = scoreLeads(people, events, icp)
    return priorities(leads, scoreAccounts(leads), accountPipeline)
  }, [people, events, icp, accountPipeline])

  const load = () =>
    Promise.all([
      api<Person[]>("GET", "/people").then(setPeople),
      event ? api<{ personId: string; checkedInAt: string | null }[]>("GET", `/events/${event.id}/rsvp-guests`).then(setRsvps) : null,
    ]).catch((e: Error) => setError(e.message))
  useEffect(() => {
    void load()
  }, [event?.id])

  const guests = useMemo<Guest[]>(() => {
    if (!people || !event) return []
    const registered = people
      .filter((p) => p.registrations.some((r) => r.eventId === event.id))
      .map((p) => {
        const here = p.registrations.filter((r) => r.eventId === event.id)
        const status = here.map((r) => r.status).sort((a, b) => rank(a) - rank(b))[0]
        return { person: p, status, checkedIn: status === "checked in", at: here.find((r) => r.checkedInAt)?.checkedInAt ?? null }
      })
    // People who said yes on Leader's RSVP page but aren't in an imported guest list.
    const listed = new Set(registered.map((g) => g.person.id))
    const byId = new Map(people.map((p) => [p.id, p]))
    const rsvped = rsvps
      .filter((r) => !listed.has(r.personId) && byId.has(r.personId))
      .map((r) => ({ person: byId.get(r.personId)!, status: "rsvp", checkedIn: !!r.checkedInAt, at: r.checkedInAt }))
    return [...registered, ...rsvped].sort((a, b) => a.person.name.localeCompare(b.person.name, undefined, { sensitivity: "base" }))
  }, [people, rsvps, event])

  const index = useMemo(
    () => new Map(guests.map((g) => [g.person.id, buildIndex([g.person.name, ...g.person.emails, g.person.organisation, g.person.role])])),
    [guests],
  )
  const terms = parseQuery(query)
  const found = guests.filter((g) => !terms || matches(index.get(g.person.id)!, terms))
  const shown = found
    .filter((g) => (show === "in" ? g.checkedIn : show === "waiting" ? !g.checkedIn : show === "meet" ? matters.has(g.person.id) : true))
    .sort((a, b) => (show === "in" ? (b.at ?? "").localeCompare(a.at ?? "") : 0))
  const checkedIn = guests.filter((g) => g.checkedIn).length
  const places = guests.filter((g) => !isWaitlist(g.status) || g.checkedIn).length
  const waitlisted = guests.length - places

  /** Update one person's registrations here without reloading everyone. */
  function patch(personId: string, at: string | null) {
    setRsvps((prev) => prev.map((r) => (r.personId === personId ? { ...r, checkedInAt: at } : r)))
    setPeople((prev) =>
      prev?.map((p) =>
        p.id !== personId
          ? p
          : { ...p, registrations: p.registrations.map((r) => (r.eventId === event!.id ? { ...r, status: at ? "checked in" : r.status, checkedInAt: at } : r)) },
      ) ?? prev,
    )
  }

  async function checkIn(g: Guest) {
    if (g.checkedIn || busy.has(g.person.id)) return
    setBusy((b) => new Set(b).add(g.person.id))
    try {
      const { checkedInAt } = await api<{ checkedInAt: string }>("POST", `/events/${event!.id}/checkins`, { personId: g.person.id })
      patch(g.person.id, checkedInAt)
      onChanged()
      const m = matters.get(g.person.id)
      if (m)
        toast.info(`${g.person.name || "Guest"} just arrived. ${m.reasons.join(" · ")}${m.owner ? `. ${m.owner} should say hello.` : "."}`, { autoClose: 10000 })
      else toast.success(`${g.person.name || "Guest"} checked in`, { autoClose: 2000 })
    } catch (err) {
      toast.error(`Couldn’t check in: ${(err as Error).message}`)
    } finally {
      setBusy((b) => {
        const n = new Set(b)
        n.delete(g.person.id)
        return n
      })
    }
  }

  async function undo(g: Guest) {
    try {
      await api("DELETE", `/events/${event!.id}/checkins/${g.person.id}`)
      // Reload to get back their status from the guest list (approved, waitlisted, …).
      await load()
      onChanged()
    } catch (err) {
      toast.error(`Couldn’t undo: ${(err as Error).message}`)
    }
  }

  const picker = options.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={event?.id} onValueChange={(id) => (window.location.hash = checkinHref(id))}>
        <SelectTrigger className="w-80 max-w-full" aria-label="Event">
          <SelectValue placeholder="Choose an event" />
        </SelectTrigger>
        <SelectContent>
          {options.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              <span className="truncate">{e.name}</span>
              <span className="text-muted-foreground">{e.date === todayISO() ? "Today" : monthYear(e.date!)}</span>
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

  const header = (
    <PageHeader
      title="Check-in"
      info={CHECKIN_INFO}
      description={event ? `${formatEventDate(event)}. Search a name and press Enter to check them in.` : "Check people in at the door."}
      action={picker}
    />
  )

  if (!event) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">{loading ? "Loading…" : eventId ? "Event not found." : "No upcoming event, and no past event has a guest list yet."}</p>
      </div>
    )
  }
  if (error) return <div className="flex flex-col gap-6">{header}<p role="alert" className="text-sm text-destructive">Couldn’t load people: {error}</p></div>
  if (!people) return <div className="flex flex-col gap-6">{header}<p className="text-sm text-muted-foreground">Loading…</p></div>

  const pct = places ? Math.round((checkedIn / places) * 100) : 0
  const single = terms ? found.filter((g) => !g.checkedIn) : []
  const rsvpCount = guests.filter((g) => g.status === "rsvp").length

  if (!guests.length) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p className="font-medium text-foreground">No guests for this event yet.</p>
          <p className="mt-1">
            Upload the Luma guest list on the{" "}
            <a className="underline underline-offset-2" href="#/guests">
              Guest list
            </a>{" "}
            page, or invite people from{" "}
            <a className="underline underline-offset-2" href={emailsHref(event.id)}>
              Email guests
            </a>
            : those who say yes show up here.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      {event.date! < todayISO() && (
        <p className="text-sm text-muted-foreground">This event is over. Check-ins you add here still count towards its turnout.</p>
      )}

      <Card size="sm">
        <CardContent className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-semibold tabular-nums">{checkedIn.toLocaleString()}</span>
            <span className="text-sm text-muted-foreground">
              checked in of {places.toLocaleString()} with a place ({pct}%)
              {waitlisted > 0 && ` · ${waitlisted.toLocaleString()} waitlisted`}
              {rsvpCount > 0 && ` · ${rsvpCount.toLocaleString()} from Leader RSVPs`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Checked in">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-64 flex-1 sm:max-w-md">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={search}
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // At the door: one match left → Enter checks them in and clears the box for the next guest.
              if (e.key === "Enter" && single.length === 1) {
                void checkIn(single[0])
                setQuery("")
              }
            }}
            placeholder="Name, email or organisation"
            aria-label="Find a guest"
            className="h-11 pl-9 text-base"
          />
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={show} onValueChange={(v) => v && setShow(v as Show)}>
          <ToggleGroupItem value="all">All · {found.length.toLocaleString()}</ToggleGroupItem>
          <ToggleGroupItem value="waiting">Not yet · {found.filter((g) => !g.checkedIn).length.toLocaleString()}</ToggleGroupItem>
          <ToggleGroupItem value="in">Checked in · {found.filter((g) => g.checkedIn).length.toLocaleString()}</ToggleGroupItem>
          {matters.size > 0 && (
            <ToggleGroupItem value="meet" title="Hot leads, people from Hot accounts, and anyone in the pipeline">
              To meet · {found.filter((g) => matters.has(g.person.id)).length.toLocaleString()}
            </ToggleGroupItem>
          )}
        </ToggleGroup>
      </div>
      {terms && single.length === 1 && <p className="-mt-2 text-xs text-muted-foreground">Press Enter to check in {single[0].person.name || "this guest"}.</p>}

      {shown.length ? (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {shown.slice(0, SHOWN).map((g) => (
            <li key={g.person.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", g.checkedIn && "bg-muted/40")}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{g.person.name || g.person.email || "No name"}</span>
                  {isWaitlist(g.status) && !g.checkedIn && <Badge variant="outline" className="font-normal">Waitlisted</Badge>}
                  {g.status === "rsvp" && <Badge variant="outline" className="font-normal">RSVP’d in Leader</Badge>}
                  {matters.has(g.person.id) && (
                    <Badge className="font-normal" title={matters.get(g.person.id)!.reasons.join(" · ")}>
                      Meet{matters.get(g.person.id)!.owner ? `: ${matters.get(g.person.id)!.owner}` : ""}
                    </Badge>
                  )}
                  {g.person.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="font-normal">
                      {t}
                    </Badge>
                  ))}
                </div>
                <div className="truncate text-sm text-muted-foreground">
                  {[g.person.role, g.person.organisation].filter(Boolean).join(" · ") || g.person.email}
                </div>
              </div>
              {g.checkedIn ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="flex items-center gap-1 font-medium text-foreground">
                    <CheckIcon className="size-4" />
                    {g.at ? `Checked in ${timeOf(g.at)}` : "Checked in (Luma)"}
                  </span>
                  {g.at && (
                    <Button variant="ghost" size="sm" onClick={() => void undo(g)} aria-label={`Undo check-in for ${g.person.name}`}>
                      <Undo2Icon />
                      Undo
                    </Button>
                  )}
                </div>
              ) : (
                <Button size="lg" disabled={busy.has(g.person.id)} onClick={() => void checkIn(g)} aria-label={`Check in ${g.person.name}`}>
                  <CheckIcon />
                  Check in
                </Button>
              )}
            </li>
          ))}
          {shown.length > SHOWN && (
            <li className="px-4 py-3 text-center text-sm text-muted-foreground">
              Showing {SHOWN} of {shown.length.toLocaleString()}. Search to find someone.
            </li>
          )}
        </ul>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {terms ? `No one registered matches “${query.trim()}”.` : show === "in" ? "No one checked in yet." : "Everyone’s checked in."}
        </p>
      )}
    </div>
  )
}
