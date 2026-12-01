import { useState } from "react"
import { toast } from "react-toastify"
import { CalendarPlusIcon, HandshakeIcon, MapPinIcon, MoreHorizontalIcon, TagsIcon, Trash2Icon, UserCheckIcon, UsersIcon } from "lucide-react"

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
import { formatEventDate, parseDate, todayISO, type LeaderEvent, type NewEvent } from "@/lib/events"
import { allTopics } from "@/lib/topics"
import { href } from "@/lib/router"

type Filter = "upcoming" | "past" | "all"

export function EventsPage({
  events,
  loading,
  error,
  onRetry,
  onUpdate,
  onDelete,
}: {
  events: LeaderEvent[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onUpdate: (id: string, e: NewEvent) => Promise<unknown>
  onDelete: (id: string) => Promise<void>
}) {
  const [filter, setFilter] = useState<Filter>("upcoming")
  const [editing, setEditing] = useState<LeaderEvent | null>(null)
  const today = todayISO()

  // Undated events (e.g. "Miscellaneous events") sort as the oldest past events.
  const key = (e: LeaderEvent) => (e.date ?? "0000-00-00") + e.startTime
  const byDate = (a: LeaderEvent, b: LeaderEvent) => key(a).localeCompare(key(b))
  const isPast = (e: LeaderEvent) => !e.date || e.date < today
  const upcoming = events.filter((e) => !isPast(e)).sort(byDate)
  const past = events.filter(isPast).sort((a, b) => byDate(b, a))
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

          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No {filter} events.
            </p>
          ) : (
            <div className="grid gap-3">
              {shown.map((e) => (
                <EventRow key={e.id} event={e} isPast={isPast(e)} onEditTopics={setEditing} onDelete={onDelete} />
              ))}
            </div>
          )}
        </>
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

function TopicsDialog({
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

function EventRow({
  event,
  isPast,
  onEditTopics,
  onDelete,
}: {
  event: LeaderEvent
  isPast: boolean
  onEditTopics: (e: LeaderEvent) => void
  onDelete: (id: string) => Promise<void>
}) {
  const date = event.date ? parseDate(event.date) : null

  return (
    <Card size="sm" className={isPast ? "opacity-70" : undefined}>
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
            <h3 className="truncate font-medium">{event.name}</h3>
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
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${event.name}`}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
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
}: {
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}
