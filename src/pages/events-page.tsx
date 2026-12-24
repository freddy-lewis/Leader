import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { ArrowLeftIcon, CalendarPlusIcon, DownloadIcon, HandshakeIcon, MailPlusIcon, MapPinIcon, MoreHorizontalIcon, TagsIcon, Trash2Icon, TriangleAlertIcon, UserCheckIcon, UserPlusIcon, UsersIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { TopicPicker } from "@/components/topic-picker"
import { GuestPicker } from "@/components/guest-picker"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { usePeople } from "@/lib/people"
import { formatEventDate, parseDate, todayISO, type LeaderEvent, type NewEvent } from "@/lib/events"
import { allTopics } from "@/lib/topics"
import { eventHref, href } from "@/lib/router"
import { InfoTip } from "@/components/info-tip"
import type { FeatureInfo } from "@/lib/feature-info"
import { cn } from "@/lib/utils"

type Filter = "upcoming" | "past" | "all"

export function EventsPage({
  events,
  loading,
  error,
  onRetry,
  onUpdate,
  onDelete,
  onGuestsSaved,
}: {
  events: LeaderEvent[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onUpdate: (id: string, e: NewEvent) => Promise<unknown>
  onDelete: (id: string) => Promise<void>
  /** Called after an event's invite list is saved, to refresh counts. */
  onGuestsSaved: () => void
}) {
  // Until you pick one: upcoming events, or past ones when nothing is coming up.
  const [chosen, setFilter] = useState<Filter | null>(null)
  const [editing, setEditing] = useState<LeaderEvent | null>(null)
  const [guestsFor, setGuestsFor] = useState<LeaderEvent | null>(null)
  const today = todayISO()

  // Undated events (e.g. "Miscellaneous events") sort as the oldest past events.
  const key = (e: LeaderEvent) => (e.date ?? "0000-00-00") + e.startTime
  const byDate = (a: LeaderEvent, b: LeaderEvent) => key(a).localeCompare(key(b))
  const isPast = (e: LeaderEvent) => !e.date || e.date < today
  const upcoming = events.filter((e) => !isPast(e)).sort(byDate)
  const past = events.filter(isPast).sort((a, b) => byDate(b, a))
  const filter: Filter = chosen ?? (upcoming.length ? "upcoming" : "past")
  const shown = filter === "upcoming" ? upcoming : filter === "past" ? past : [...upcoming, ...past]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="All events"
        description="Everything you’re hosting, upcoming first."
        action={
          <Button asChild>
            <a href={href("/events/new")}>
              <CalendarPlusIcon />
              Create event
            </a>
          </Button>
        }
      />

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading events…</p>
      ) : events.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={filter}
            onValueChange={(v) => v && setFilter(v as Filter)}
            className="self-start"
          >
            <ToggleGroupItem value="upcoming">Upcoming · {upcoming.length}</ToggleGroupItem>
            <ToggleGroupItem value="past">Past · {past.length}</ToggleGroupItem>
            <ToggleGroupItem value="all">All · {events.length}</ToggleGroupItem>
          </ToggleGroup>

          {filter !== "upcoming" && (() => {
            // Past dated events with no guest list quietly undercount every report (reach, regulars, impact).
            const missing = past.filter((e) => e.date && !e.listCount)
            return missing.length ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <p>
                  {missing.length === 1 ? "1 past event has" : `${missing.length} past events have`} no guest list:{" "}
                  {missing.map((e, i) => (
                    <span key={e.id}>
                      {i > 0 && ", "}
                      <a href={eventHref(e.id)} className="font-medium hover:underline">
                        {e.name}
                      </a>
                    </span>
                  ))}
                  . Reports count nobody from {missing.length === 1 ? "it" : "them"}, so attendance, regulars and event impact read low. Upload
                  the list on the Guest list page.
                </p>
              </div>
            ) : null
          })()}

          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No {filter} events.
            </p>
          ) : (
            <div className="grid gap-3">
              {shown.map((e) => (
                <EventRow key={e.id} event={e} isPast={isPast(e)} onEditTopics={setEditing} onEditGuests={setGuestsFor} onDelete={onDelete} />
              ))}
            </div>
          )}
        </>
      )}

      {guestsFor && (
        <GuestsDialog
          event={guestsFor}
          events={events}
          onClose={() => setGuestsFor(null)}
          onSaved={() => {
            setGuestsFor(null)
            onGuestsSaved()
          }}
        />
      )}

      <TopicsDialog
        event={editing}
        options={allTopics(events)}
        onClose={() => setEditing(null)}
        onSave={async (e, topics) => {
          const { id: _id, createdAt: _c, listCount: _l, registrantCount: _r, ...rest } = e
          await onUpdate(e.id, { ...rest, topics })
          toast.success(`Topics updated for ${e.name}`)
        }}
      />
    </div>
  )
}

export function TopicsDialog({
  event,
  options,
  onClose,
  onSave,
}: {
  event: LeaderEvent | null
  options: string[]
  onClose: () => void
  onSave: (e: LeaderEvent, topics: string[]) => Promise<void>
}) {
  const [topics, setTopics] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [openFor, setOpenFor] = useState<string | null>(null)

  // Reset the draft whenever a different event is opened.
  if (event && openFor !== event.id) {
    setOpenFor(event.id)
    setTopics(event.topics)
  }

  return (
    <Dialog open={!!event} onOpenChange={(o) => !o && (setOpenFor(null), onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Topics</DialogTitle>
          <DialogDescription>
            What {event?.name ?? "this event"} covered. Everyone who registered picks these up as interests.
          </DialogDescription>
        </DialogHeader>
        <TopicPicker value={topics} options={options} onChange={setTopics} />
        <DialogFooter>
          <Button variant="outline" onClick={() => (setOpenFor(null), onClose())}>
            Cancel
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              if (!event) return
              setSaving(true)
              try {
                await onSave(event, topics)
                setOpenFor(null)
                onClose()
              } catch (err) {
                toast.error(`Couldn’t save the topics: ${(err as Error).message}`)
              } finally {
                setSaving(false)
              }
            }}
          >
            {saving ? "Saving…" : "Save topics"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Pick the people to invite to an existing event, and export them as a CSV. */
export function GuestsDialog({
  event,
  events,
  onClose,
  onSaved,
}: {
  event: LeaderEvent
  events: LeaderEvent[]
  onClose: () => void
  onSaved: () => void
}) {
  const { people, error: peopleError } = usePeople()
  const [guests, setGuests] = useState<Set<string> | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<string[]>("GET", `/events/${event.id}/guests`)
      .then((ids) => !cancelled && setGuests(new Set(ids)))
      .catch((e: Error) => !cancelled && setLoadError(e.message))
    return () => {
      cancelled = true
    }
  }, [event.id])

  const error = peopleError ?? loadError
  const ready = people && guests

  function exportCsv() {
    if (!people || !guests) return
    const rows = people
      .filter((p) => guests.has(p.id))
      .map((p) => [p.name, p.email, p.organisation, p.role, p.roleGroup ?? "", p.seniority ?? "", p.linkedin])
    downloadCsv(`${event.name} - guests.csv`, toCSV(["name", "email", "organisation", "role", "role_group", "seniority", "linkedin"], rows))
    toast.info(`Exported ${rows.length.toLocaleString()} ${rows.length === 1 ? "guest" : "guests"}`)
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Guests to invite</DialogTitle>
          <DialogDescription>
            People from your master list to invite to {event.name}. Export them as a CSV to import into Luma.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">{error}</p>
        ) : ready ? (
          <GuestPicker people={people} events={events} eventTopics={event.topics} value={guests} onChange={setGuests} />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading people…</p>
        )}
        <DialogFooter>
          <Button variant="ghost" className="sm:mr-auto" disabled={!guests?.size} onClick={exportCsv}>
            <DownloadIcon />
            Export CSV
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!ready || saving}
            onClick={async () => {
              if (!guests) return
              setSaving(true)
              try {
                const updated = await api<LeaderEvent>("PUT", `/events/${event.id}/guests`, { guestIds: [...guests] })
                toast.success(`Guests saved for ${event.name}: ${updated.inviteCount.toLocaleString()} to invite`)
                onSaved()
              } catch (err) {
                toast.error(`Couldn’t save the guests: ${(err as Error).message}`)
                setSaving(false)
              }
            }}
          >
            {saving ? "Saving…" : "Save guests"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EventRow({
  event,
  isPast,
  onEditTopics,
  onEditGuests,
  onDelete,
}: {
  event: LeaderEvent
  isPast: boolean
  onEditTopics: (e: LeaderEvent) => void
  onEditGuests: (e: LeaderEvent) => void
  onDelete: (id: string) => Promise<void>
}) {
  const date = event.date ? parseDate(event.date) : null

  return (
    <Card size="sm" className={cn("relative transition-colors hover:bg-muted/40", isPast && "opacity-70")}>
      <CardContent className="flex items-start gap-4">
        <div className="flex w-14 shrink-0 flex-col items-center rounded-lg border bg-muted/50 py-1.5">
          {date ? (
            <>
              <span className="text-[11px] font-medium text-muted-foreground uppercase">
                {date.toLocaleDateString(undefined, { month: "short" })}
              </span>
              <span className="text-xl leading-tight font-semibold tabular-nums">{date.getDate()}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums">{date.getFullYear()}</span>
            </>
          ) : (
            <span className="py-2 text-xl leading-tight font-semibold text-muted-foreground">—</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-medium">
              {/* The link covers the whole card; the actions menu sits above it. */}
              <a href={eventHref(event.id)} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                {event.name}
              </a>
            </h3>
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
            {event.registrantCount > 0 && (
              <span className="flex items-center gap-1">
                <UserCheckIcon className="size-3.5" />
                {event.registrantCount.toLocaleString()} registered
              </span>
            )}
            {event.inviteCount > 0 && (
              <span className="flex items-center gap-1">
                <MailPlusIcon className="size-3.5" />
                {event.inviteCount.toLocaleString()} to invite
              </span>
            )}
            {event.partners.length > 0 && (
              <span className="flex items-center gap-1">
                <HandshakeIcon className="size-3.5" />
                {event.partners.join(", ")}
              </span>
            )}
            {event.capacity !== null && (
              <span className="flex items-center gap-1">
                <UsersIcon className="size-3.5" />
                {event.capacity.toLocaleString()} capacity
              </span>
            )}
          </div>
          {event.topics.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {event.topics.map((t) => (
                <Badge key={t} variant="outline" className="font-normal">
                  {t}
                </Badge>
              ))}
            </div>
          )}
          {event.description && (
            <p className="mt-2 line-clamp-2 text-sm">{event.description}</p>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for ${event.name}`}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onEditGuests(event)}>
              <UserPlusIcon />
              {event.inviteCount > 0 ? "Edit guests" : "Add guests"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onEditTopics(event)}>
              <TagsIcon />
              Edit topics
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                if (!confirm(`Delete “${event.name}”? This can’t be undone.`)) return
                onDelete(event.id).then(
                  () => toast.success(`Event deleted: ${event.name}`),
                  (err: Error) => toast.error(`Couldn’t delete the event: ${err.message}`),
                )
              }}
            >
              <Trash2Icon />
              Delete event
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CardContent>
    </Card>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted">
        <CalendarPlusIcon className="size-5" />
      </div>
      <div>
        <p className="font-medium">No events yet</p>
        <p className="text-sm text-muted-foreground">Create your first event to get started.</p>
      </div>
      <Button asChild>
        <a href={href("/events/new")}>Create event</a>
      </Button>
    </div>
  )
}

export function PageHeader({
  title,
  description,
  action,
  back,
  info,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  /** An "i" button beside the title explaining the page. */
  info?: FeatureInfo
  /** A back button shown top left, above the title. */
  back?: BackTo
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      {back && <BackButton {...back} />}
      <div className="flex w-full flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="font-heading text-3xl font-normal tracking-[-0.02em]">{title}</h1>
            {info && <InfoTip title={info.title}>{info.body}</InfoTip>}
          </div>
          {description && <p className="mt-1.5 max-w-2xl text-[15px] text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
    </div>
  )
}

export type BackTo = { label: string } & ({ href: string } | { onClick: () => void })

/** The back button every sub-page uses, top left above its title. */
export function BackButton(back: BackTo) {
  const content = (
    <>
      <ArrowLeftIcon />
      {back.label}
    </>
  )
  return "href" in back ? (
    <Button variant="outline" size="sm" asChild>
      <a href={back.href}>{content}</a>
    </Button>
  ) : (
    <Button variant="outline" size="sm" onClick={back.onClick}>
      {content}
    </Button>
  )
}
