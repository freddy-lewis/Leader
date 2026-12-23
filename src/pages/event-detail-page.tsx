import { useMemo, useState } from "react"
import { toast } from "react-toastify"
import { ArrowLeftIcon, ClipboardListIcon, DownloadIcon, ExternalLinkIcon, HandshakeIcon, ListChecksIcon, MailIcon, PieChartIcon, ScanLineIcon, MailPlusIcon, MapPinIcon, MicIcon, PencilIcon, PlusIcon, SearchIcon, TagsIcon, Trash2Icon, UserPlusIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { StatusBadge } from "@/components/cell-value"
import { InfoTip } from "@/components/info-tip"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { TURNOUT_INFO } from "@/lib/feature-info"
import { came, forecastTurnout, percent, showUpRate } from "@/lib/turnout"
import { downloadCsv, toCSV } from "@/lib/csv"
import { formatEventDate, todayISO, type LeaderEvent, type NewEvent, type Speaker } from "@/lib/events"
import { allTags, eventCount, usePeople, type Person } from "@/lib/people"
import { approvalsHref, checkinHref, emailsHref, href, mixHref, playbookHref } from "@/lib/router"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { allTopics } from "@/lib/topics"
import { cn } from "@/lib/utils"
import { BackButton, GuestsDialog, TopicsDialog } from "@/pages/events-page"

// Statuses that mean someone registered, best first (for people with several rows).
const STATUS_ORDER = ["checked in", "approved", "confirmed", "accepted", "going", "registered", "waitlist", "waitlisted"]
const statusRank = (s: string) => (STATUS_ORDER.indexOf(s) === -1 ? STATUS_ORDER.length : STATUS_ORDER.indexOf(s))

const PAGE = 100

/** Smart approvals only make sense before the event: today or later. */
const isUpcoming = (e: LeaderEvent) => !!e.date && e.date >= todayISO()

/** Everything about one event: details, topics, speakers and who registered. */
export function EventDetailPage({
  eventId,
  events,
  loading,
  onUpdate,
  onGuestsSaved,
}: {
  eventId: string
  events: LeaderEvent[]
  loading: boolean
  onUpdate: (id: string, e: NewEvent) => Promise<unknown>
  onGuestsSaved: () => void
}) {
  const event = events.find((e) => e.id === eventId)
  const { people: loaded, error: peopleError } = usePeople()
  // Tags and notes edited here, so reopening someone shows what was saved.
  const [edited, setEdited] = useState<Map<string, Person>>(new Map())
  const people = useMemo(() => loaded?.map((p) => edited.get(p.id) ?? p) ?? null, [loaded, edited])
  const [editing, setEditing] = useState<"topics" | "speakers" | "guests" | null>(null)
  const [selected, setSelected] = useState<Person | null>(null)
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState(PAGE)

  // People registered for this event, with their status here and whether it was their first event.
  const attendees = useMemo(() => {
    if (!people || !event) return []
    return people
      .filter((p) => p.registrations.some((r) => r.eventId === event.id))
      .map((p) => {
        const here = p.registrations.filter((r) => r.eventId === event.id)
        const status = here.map((r) => r.status).sort((a, b) => statusRank(a) - statusRank(b))[0]
        const earlier = event.date ? p.registrations.some((r) => r.eventDate && r.eventDate < event.date!) : false
        return { person: p, status, passes: here.reduce((n, r) => n + r.passes, 0), firstTime: !earlier, events: eventCount(p) }
      })
      .sort((a, b) => a.person.name.localeCompare(b.person.name, undefined, { sensitivity: "base" }))
  }, [people, event])

  const filtered = useMemo(() => {
    const terms = parseQuery(query)
    if (!terms) return attendees
    return attendees.filter((a) =>
      matches(buildIndex([a.person.name, ...a.person.emails, a.person.organisation, a.person.role]), terms),
    )
  }, [attendees, query])

  if (!event) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-muted-foreground">{loading ? "Loading event…" : "This event doesn’t exist any more."}</p>
        {!loading && (
          <Button variant="outline" size="sm" asChild>
            <a href={href("/events")}>
              <ArrowLeftIcon />
              All events
            </a>
          </Button>
        )}
      </div>
    )
  }

  const isPast = !event.date || event.date < todayISO()
  const firstTime = attendees.filter((a) => a.firstTime).length
  const statusCounts = new Map<string, number>()
  for (const a of attendees) statusCounts.set(a.status, (statusCounts.get(a.status) ?? 0) + 1)
  const rest = ({ id: _id, createdAt: _c, listCount: _l, registrantCount: _r, inviteCount: _i, ...fields }: LeaderEvent) => fields

  function exportAttendees() {
    const rows = filtered.map((a) => [
      a.person.name,
      a.person.email,
      a.person.organisation,
      a.person.role,
      a.person.roleGroup ?? "",
      a.person.seniority ?? "",
      a.status,
      a.firstTime ? "yes" : "no",
      String(a.events),
      a.person.linkedin,
    ])
    downloadCsv(
      `${event!.name} - attendees.csv`,
      toCSV(["name", "email", "organisation", "role", "role_group", "seniority", "status", "first_event", "events_attended", "linkedin"], rows),
    )
    toast.info(`Exported ${rows.length.toLocaleString()} ${rows.length === 1 ? "attendee" : "attendees"}`)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackButton label="All events" href={href("/events")} />
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading text-3xl font-normal tracking-[-0.02em]">{event.name}</h1>
              {isPast && <Badge variant="secondary">Past</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{formatEventDate(event)}</p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {event.location && (
                <span className="flex items-center gap-1">
                  <MapPinIcon className="size-3.5" />
                  {event.location}
                </span>
              )}
              {event.partners.length > 0 && (
                <span className="flex items-center gap-1">
                  <HandshakeIcon className="size-3.5" />
                  {event.partners.join(", ")}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {event.lumaUrl && (
              <Button variant="outline" size="sm" asChild>
                <a href={event.lumaUrl} target="_blank" rel="noreferrer">
                  <ExternalLinkIcon />
                  Luma page
                </a>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setEditing("guests")}>
              <UserPlusIcon />
              {event.inviteCount > 0 ? "Edit guests" : "Add guests"}
            </Button>
            {isUpcoming(event) && (
              <Button variant="outline" size="sm" asChild>
                <a href={checkinHref(event.id)}>
                  <ScanLineIcon />
                  Check-in
                </a>
              </Button>
            )}
            {event.date && (event.registrantCount > 0 || isUpcoming(event)) && (
              <Button variant="outline" size="sm" asChild>
                <a href={playbookHref(event.id)}>
                  <ClipboardListIcon />
                  Playbook
                </a>
              </Button>
            )}
            {event.registrantCount > 0 && event.date && (
              <Button variant="outline" size="sm" asChild>
                <a href={mixHref(event.id)}>
                  <PieChartIcon />
                  Audience mix
                </a>
              </Button>
            )}
            {event.registrantCount > 0 && isUpcoming(event) && (
              <Button variant="outline" size="sm" asChild>
                <a href={approvalsHref(event.id)}>
                  <ListChecksIcon />
                  Smart approvals
                </a>
              </Button>
            )}
            {event.inviteCount > 0 && (
              <Button variant="outline" size="sm" asChild>
                <a href={emailsHref(event.id)}>
                  <MailIcon />
                  Email guests
                </a>
              </Button>
            )}
          </div>
        </div>
        {event.description && <p className="mt-3 max-w-3xl text-sm">{event.description}</p>}
      </div>

      <dl className={cn("grid grid-cols-2 gap-3", event.date ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        <Stat label="Registered" value={event.registrantCount} note={event.capacity ? `of ${event.capacity.toLocaleString()} capacity` : undefined} />
        <Stat label="First event with you" value={firstTime} note={attendees.length ? pct(firstTime, attendees.length) : undefined} />
        <Stat label="Returning" value={attendees.length - firstTime} note={attendees.length ? pct(attendees.length - firstTime, attendees.length) : undefined} />
        <Stat label="To invite" value={event.inviteCount} icon={MailPlusIcon} />
        {event.date && <TurnoutStat event={event} events={events} onSaved={onGuestsSaved} />}
      </dl>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TagsIcon className="size-4 text-muted-foreground" />
              Topics
            </CardTitle>
            <CardAction>
              <Button variant="ghost" size="sm" onClick={() => setEditing("topics")}>
                <PencilIcon />
                Edit
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {event.topics.length ? (
              <div className="flex flex-wrap gap-1.5">
                {event.topics.map((t) => (
                  <Badge key={t} variant="outline" className="font-normal">
                    {t}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No topics yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MicIcon className="size-4 text-muted-foreground" />
              Speakers
              {event.speakers.length > 0 && <Badge variant="secondary">{event.speakers.length}</Badge>}
            </CardTitle>
            <CardAction>
              <Button variant="ghost" size="sm" onClick={() => setEditing("speakers")}>
                <PencilIcon />
                {event.speakers.length ? "Edit" : "Add"}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {event.speakers.length ? (
              <ol className="flex flex-col gap-3">
                {talks(event.speakers).map(({ talk, speakers }, i) => (
                  <li key={`${talk}-${i}`} className="flex flex-col gap-0.5">
                    {talk && <div className="font-medium">{talk}</div>}
                    <div className="text-sm text-muted-foreground">
                      {speakers.map((s, j) => (
                        <span key={j}>
                          {j > 0 && (j === speakers.length - 1 ? " and " : ", ")}
                          <span className="text-foreground">{s.name}</span>
                          {(s.role || s.organisation) && ` (${[s.role, s.organisation].filter(Boolean).join(", ")})`}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">No speakers yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attendees</CardTitle>
          <CardDescription>
            Everyone who registered, from the guest lists linked to this event
            {statusCounts.size > 1 &&
              `: ${[...statusCounts]
                .sort((a, b) => statusRank(a[0]) - statusRank(b[0]))
                .map(([s, n]) => `${n.toLocaleString()} ${s}`)
                .join(", ")}`}
            .
          </CardDescription>
          {attendees.length > 0 && (
            <CardAction>
              <Button variant="outline" size="sm" onClick={exportAttendees}>
                <DownloadIcon />
                Export {query ? "filtered" : "all"}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {peopleError ? (
            <p role="alert" className="text-sm text-destructive">Couldn’t load attendees: {peopleError}</p>
          ) : !people ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading attendees…</p>
          ) : attendees.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No guest list is linked to this event yet. Import one on the{" "}
              <a href={href("/guests")} className="underline">
                Guest list
              </a>{" "}
              page.
            </p>
          ) : (
            <>
              <div className="relative w-full sm:w-72">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setShown(PAGE)
                  }}
                  placeholder="Search attendees…"
                  aria-label="Search attendees"
                  className="pl-8"
                />
              </div>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Name</TableHead>
                      <TableHead>Organisation</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Seniority</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Events</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.slice(0, shown).map((a) => (
                      <TableRow key={a.person.id} className="cursor-pointer" onClick={() => setSelected(a.person)}>
                        <TableCell className="max-w-64">
                          <button
                            type="button"
                            className="block w-full truncate text-left font-medium hover:underline"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelected(a.person)
                            }}
                          >
                            {a.person.name || <span className="text-muted-foreground italic">No name</span>}
                          </button>
                          <div className="truncate text-xs text-muted-foreground">{a.person.email}</div>
                        </TableCell>
                        <TableCell className="max-w-56 truncate">{a.person.organisation || <Dash />}</TableCell>
                        <TableCell className="max-w-56 truncate">{a.person.role || <Dash />}</TableCell>
                        <TableCell className="whitespace-nowrap">{a.person.seniority ?? <Dash />}</TableCell>
                        <TableCell>
                          <StatusBadge value={a.status} />
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap tabular-nums">
                          {a.firstTime ? (
                            <Badge variant="outline" className="font-normal">
                              First
                            </Badge>
                          ) : (
                            a.events
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {filtered.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                          No attendees match “{query}”.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              {filtered.length > shown && (
                <Button variant="outline" size="sm" className="self-center" onClick={() => setShown(filtered.length)}>
                  Show all {filtered.length.toLocaleString()}
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                “First” means this was the first of your events they registered for. Events counts every event they’ve registered for.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <PersonSheet
        person={selected}
        events={events}
        people={people}
        onOpenChange={(open) => !open && setSelected(null)}
        onUpdated={(updated) => {
          setEdited((prev) => new Map(prev).set(updated.id, updated))
          setSelected(updated)
        }}
        tagSuggestions={allTags(people ?? [])}
      />

      <TopicsDialog
        event={editing === "topics" ? event : null}
        options={allTopics(events)}
        onClose={() => setEditing(null)}
        onSave={async (e, topics) => {
          await onUpdate(e.id, { ...rest(e), topics })
          toast.success(`Topics updated for ${e.name}`)
        }}
      />
      {editing === "speakers" && (
        <SpeakersDialog
          event={event}
          onClose={() => setEditing(null)}
          onSave={async (speakers, lumaUrl) => {
            await onUpdate(event.id, { ...rest(event), speakers, lumaUrl })
            toast.success(`Speakers saved for ${event.name}`)
            setEditing(null)
          }}
        />
      )}
      {editing === "guests" && (
        <GuestsDialog
          event={event}
          events={events}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            onGuestsSaved()
          }}
        />
      )}
    </div>
  )
}

/** Speakers grouped by talk, in the order the talks first appear. */
function talks(speakers: Speaker[]) {
  const groups: { talk: string; speakers: Speaker[] }[] = []
  for (const s of speakers) {
    const g = s.talk ? groups.find((x) => x.talk === s.talk) : undefined
    if (g) g.speakers.push(s)
    else groups.push({ talk: s.talk, speakers: [s] })
  }
  return groups
}

const pct = (n: number, total: number) => `${Math.round((n / total) * 100)}% of attendees`

function Dash() {
  return <span className="text-muted-foreground/50">—</span>
}

/**
 * Past events: how many turned up, counted by hand, and the show-up rate.
 * Upcoming events: expected turnout from the show-up rates of past events.
 */
function TurnoutStat({ event, events, onSaved }: { event: LeaderEvent; events: LeaderEvent[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const past = event.date! < todayISO()

  if (!past) {
    const f = forecastTurnout(event, events)
    return (
      <Card size="sm">
        <CardContent>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Expected turnout
            <InfoTip title={TURNOUT_INFO.title}>{TURNOUT_INFO.body}</InfoTip>
          </dt>
          <dd className="text-2xl font-semibold tabular-nums">{f ? `~${f.expected.toLocaleString()}` : "—"}</dd>
          <dd className="text-xs text-muted-foreground">
            {f
              ? `${f.low !== f.high ? `${f.low.toLocaleString()}–${f.high.toLocaleString()} of ` : "of "}${event.placeCount.toLocaleString()} with a place, from ${f.basedOn} past ${f.basedOn === 1 ? "event" : "events"}`
              : !event.placeCount
                ? "Upload the guest list to forecast"
                : "Add headcounts to past events to forecast"}
            {event.checkedInCount > 0 && ` · ${event.checkedInCount.toLocaleString()} checked in so far`}
          </dd>
        </CardContent>
      </Card>
    )
  }

  const rate = showUpRate(event)
  async function save(headcount: number | null) {
    try {
      await api("PUT", `/events/${event.id}/headcount`, { headcount })
      setOpen(false)
      onSaved()
    } catch (err) {
      toast.error(`Couldn’t save the headcount: ${(err as Error).message}`)
    }
  }
  const value = draft.trim() === "" ? null : Number(draft)
  const valid = value === null || (Number.isInteger(value) && value >= 0)

  return (
    <Card size="sm">
      <CardContent>
        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {event.headcount === null && event.checkedInCount > 0 ? "Came (checked in)" : "Came (headcount)"}
          <InfoTip title={TURNOUT_INFO.title}>{TURNOUT_INFO.body}</InfoTip>
          <Popover
            open={open}
            onOpenChange={(next) => {
              if (next) setDraft(event.headcount === null ? "" : String(event.headcount))
              setOpen(next)
            }}
          >
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="-my-1 ml-auto size-6" aria-label={event.headcount === null ? "Add headcount" : "Edit headcount"}>
                <PencilIcon className="size-3.5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64">
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (valid) void save(value)
                }}
              >
                <Label htmlFor="headcount">How many people turned up?</Label>
                <Input
                  id="headcount"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="e.g. 140"
                  aria-invalid={!valid}
                />
                <p className="text-xs text-muted-foreground">
                  Your best count of people in the room. {event.placeCount.toLocaleString()} had a place.
                </p>
                <div className="flex justify-end gap-2">
                  {event.headcount !== null && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => save(null)}>
                      Clear
                    </Button>
                  )}
                  <Button type="submit" size="sm" disabled={!valid}>
                    Save
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
        </dt>
        <dd className="text-2xl font-semibold tabular-nums">{came(event)?.n.toLocaleString() ?? "—"}</dd>
        <dd className="text-xs text-muted-foreground">
          {rate !== null
            ? `${percent(rate)} of ${event.placeCount.toLocaleString()} with a place`
            : came(event)
              ? "No guest list to compare with"
              : "Not counted yet"}
          {event.headcount !== null && event.checkedInCount > 0 && ` · ${event.checkedInCount.toLocaleString()} checked in`}
        </dd>
      </CardContent>
    </Card>
  )
}

export function Stat({
  label,
  value,
  note,
  icon: Icon,
}: {
  label: string
  value: number
  note?: string
  icon?: React.ComponentType<{ className?: string }>
}) {
  return (
    <Card size="sm">
      <CardContent>
        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {Icon && <Icon className="size-3.5" />}
          {label}
        </dt>
        <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</dd>
        {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
      </CardContent>
    </Card>
  )
}

const EMPTY: Speaker = { name: "", role: "", organisation: "", talk: "" }

/** Edit an event's speakers (one row per speaker; people sharing a talk repeat its title) and its Luma link. */
function SpeakersDialog({
  event,
  onClose,
  onSave,
}: {
  event: LeaderEvent
  onClose: () => void
  onSave: (speakers: Speaker[], lumaUrl: string) => Promise<void>
}) {
  const [rows, setRows] = useState<Speaker[]>(event.speakers.length ? event.speakers : [{ ...EMPTY }])
  const [lumaUrl, setLumaUrl] = useState(event.lumaUrl)
  const [saving, setSaving] = useState(false)
  const set = (i: number, field: keyof Speaker, value: string) =>
    setRows((r) => r.map((s, j) => (j === i ? { ...s, [field]: value } : s)))
  const filled = rows.filter((s) => s.name.trim() || s.talk.trim() || s.role.trim() || s.organisation.trim())
  const missingName = filled.some((s) => !s.name.trim())

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Speakers</DialogTitle>
          <DialogDescription>
            One row per speaker. People who gave a talk together share its title.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <Label htmlFor="luma-url">
            Luma page <span className="font-normal text-muted-foreground">Optional</span>
          </Label>
          <Input id="luma-url" value={lumaUrl} onChange={(e) => setLumaUrl(e.target.value)} placeholder="https://luma.com/abc123" />
        </div>

        <ol className="flex flex-col gap-3">
          {rows.map((s, i) => (
            <li key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Input aria-label={`Speaker ${i + 1} name`} placeholder="Name" value={s.name} onChange={(e) => set(i, "name", e.target.value)} className={cn(!s.name.trim() && filled.includes(s) && "border-destructive")} />
              <Input aria-label={`Speaker ${i + 1} role`} placeholder="Role, e.g. Founding Engineer" value={s.role} onChange={(e) => set(i, "role", e.target.value)} />
              <Input aria-label={`Speaker ${i + 1} organisation`} placeholder="Organisation" value={s.organisation} onChange={(e) => set(i, "organisation", e.target.value)} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="justify-self-end"
                aria-label={`Remove speaker ${i + 1}`}
                onClick={() => setRows((r) => r.filter((_, j) => j !== i))}
              >
                <Trash2Icon />
              </Button>
              <Input aria-label={`Speaker ${i + 1} talk`} placeholder="Talk title" value={s.talk} onChange={(e) => set(i, "talk", e.target.value)} className="sm:col-span-3" />
            </li>
          ))}
        </ol>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setRows((r) => [...r, { ...EMPTY }])}>
          <PlusIcon />
          Add speaker
        </Button>

        <DialogFooter>
          {missingName && <p className="mr-auto text-sm text-destructive">Every speaker needs a name.</p>}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={saving || missingName}
            onClick={async () => {
              setSaving(true)
              try {
                await onSave(
                  filled.map((s) => ({ name: s.name.trim(), role: s.role.trim(), organisation: s.organisation.trim(), talk: s.talk.trim() })),
                  lumaUrl.trim(),
                )
              } catch (err) {
                toast.error(`Couldn’t save the speakers: ${(err as Error).message}`)
                setSaving(false)
              }
            }}
          >
            {saving ? "Saving…" : "Save speakers"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
