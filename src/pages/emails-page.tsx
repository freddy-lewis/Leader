import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "react-toastify"
import { CalendarIcon, CheckIcon, InboxIcon, MailIcon, SendIcon, UsersIcon, XIcon } from "lucide-react"

import { EmailView } from "@/components/email-view"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import {
  FIELDS,
  TEMPLATES,
  formatSentAt,
  type EmailGuest,
  type EmailMessage,
  type EmailOverview,
  type EmailSend,
  type SentMessage,
} from "@/lib/emails"
import { formatEventDate, todayISO, type LeaderEvent } from "@/lib/events"
import { emailsHref, eventHref, href } from "@/lib/router"
import { Stat } from "@/pages/event-detail-page"
import { PageHeader } from "@/pages/events-page"

type Kind = "invite" | "reminder"

/** The event to open when none is picked: the next upcoming one with guests to invite, else the latest with any. */
function defaultEvent(events: LeaderEvent[]) {
  const withGuests = events.filter((e) => e.inviteCount > 0)
  const today = todayISO()
  return withGuests.find((e) => e.date && e.date >= today) ?? withGuests.at(-1)
}

export function EmailsPage({ events, eventId, loading }: { events: LeaderEvent[]; eventId: string | null; loading: boolean }) {
  const event = eventId ? events.find((e) => e.id === eventId) : defaultEvent(events)

  const picker = (
    <Select value={event?.id ?? ""} onValueChange={(id) => (window.location.hash = emailsHref(id))}>
      <SelectTrigger className="w-80 max-w-full" aria-label="Event">
        <SelectValue placeholder="Choose an event" />
      </SelectTrigger>
      <SelectContent>
        {[...events].reverse().map((e) => (
          <SelectItem key={e.id} value={e.id}>
            {e.name} · {e.inviteCount.toLocaleString()} to invite
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Email guests" description="Invite the people picked for an event, send reminders and see who replied." action={picker} />
      <p className="flex items-center gap-2 rounded-lg border border-dashed px-4 py-2.5 text-sm text-muted-foreground">
        <InboxIcon className="size-4 shrink-0" />
        Demo mode: emails are kept in Leader’s outbox and never delivered. Open any email to try its RSVP buttons.
      </p>
      {loading ? null : !event ? (
        <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          No event has guests to invite yet. Open an event from <a className="underline" href={href("/events")}>All events</a> and
          use Add guests.
        </p>
      ) : (
        <EventEmails key={event.id} event={event} />
      )}
    </div>
  )
}

function EventEmails({ event }: { event: LeaderEvent }) {
  const [data, setData] = useState<EmailOverview | null>(null)
  const [kind, setKind] = useState<Kind>("invite")
  const [drafts, setDrafts] = useState(TEMPLATES)
  const [viewing, setViewing] = useState<string | null>(null) // message id
  const [openSend, setOpenSend] = useState<EmailSend | null>(null)
  const kindPicked = useRef(false)

  const load = useCallback(async () => {
    try {
      const d = await api<EmailOverview>("GET", `/events/${event.id}/emails`)
      setData(d)
      // Start on reminders once everyone has been invited.
      if (!kindPicked.current && d.counts.toInvite === 0 && d.counts.toRemind > 0) setKind("reminder")
    } catch (e) {
      toast.error(`Couldn’t load emails: ${(e as Error).message}`)
    }
  }, [event.id])

  useEffect(() => {
    void load()
    // Pick up RSVP answers given in another tab.
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [load])

  if (!data) return null
  const { counts } = data

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <a href={eventHref(event.id)} className="font-medium text-foreground hover:underline">
          {event.name}
        </a>
        <span className="flex items-center gap-1">
          <CalendarIcon className="size-3.5" />
          {formatEventDate(event)}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Guests to invite" value={counts.invited} icon={UsersIcon} note={counts.noEmail ? `${counts.noEmail} without an email` : undefined} />
        <Stat label="Emailed" value={counts.emailed} icon={MailIcon} note={`${counts.toInvite} not yet`} />
        <Stat label="Going" value={counts.yes} icon={CheckIcon} />
        <Stat label="Can’t go" value={counts.no} icon={XIcon} />
        <Stat
          label="Waiting on a reply"
          value={data.guests.filter((g) => g.emailsSent > 0 && !g.answer && !g.registered).length}
          icon={InboxIcon}
          note={counts.toRemind ? `${counts.toRemind} due a reminder` : "Reminders sent"}
        />
      </dl>

      <Compose
        event={event}
        kind={kind}
        onKind={(k) => {
          kindPicked.current = true
          setKind(k)
        }}
        draft={drafts[kind]}
        onDraft={(d) => setDrafts((all) => ({ ...all, [kind]: d }))}
        recipients={kind === "invite" ? counts.toInvite : counts.toRemind}
        onSent={(d) => setData(d)}
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <Outbox sends={data.sends} onOpen={setOpenSend} className="xl:col-span-2" />
        <Guests guests={data.guests} onView={setViewing} className="xl:col-span-3" />
      </div>

      {openSend && (
        <SendDialog eventId={event.id} send={openSend} onView={setViewing} onClose={() => setOpenSend(null)} />
      )}
      {viewing && <MessageDialog id={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

// ---------- Compose ----------

function Compose({
  event,
  kind,
  onKind,
  draft,
  onDraft,
  recipients,
  onSent,
}: {
  event: LeaderEvent
  kind: Kind
  onKind: (k: Kind) => void
  draft: { subject: string; body: string }
  onDraft: (d: { subject: string; body: string }) => void
  recipients: number
  onSent: (d: EmailOverview) => void
}) {
  const [preview, setPreview] = useState<{ to: { name: string; email: string }; subject: string; body: string } | null>(null)
  const [testTo, setTestTo] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const lastFocus = useRef<"subject" | "body">("body")

  // Preview with the first recipient's details, shortly after typing stops.
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setPreview(await api("POST", `/events/${event.id}/emails/preview`, { kind, ...draft }))
      } catch {
        // keep the last preview
      }
    }, 250)
    return () => clearTimeout(t)
  }, [event.id, kind, draft])

  function insertField(field: string) {
    const el = lastFocus.current === "subject" ? subjectRef.current : bodyRef.current
    const key = lastFocus.current
    const text = `{${field}}`
    const value = draft[key]
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    onDraft({ ...draft, [key]: value.slice(0, start) + text + value.slice(end) })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + text.length, start + text.length)
    })
  }

  async function send(test: boolean) {
    setBusy(true)
    try {
      const result = await api<EmailOverview & { sent: number }>("POST", `/events/${event.id}/emails`, {
        kind: test ? "test" : kind,
        ...draft,
        to: test ? testTo : undefined,
      })
      onSent(result)
      setConfirming(false)
      toast.success(
        test
          ? `Test saved to the outbox for ${testTo}`
          : `${kind === "invite" ? "Invite" : "Reminder"} sent to ${result.sent.toLocaleString()} ${result.sent === 1 ? "guest" : "guests"} (demo outbox)`,
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const noun = kind === "invite" ? "invite" : "reminder"

  return (
    <Card>
      <CardHeader>
        <CardTitle>Write an email</CardTitle>
        <CardDescription>
          {kind === "invite"
            ? "Goes to guests on the invite list who haven’t been emailed about this event yet."
            : "Goes once to each guest who was emailed but hasn’t replied or registered."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => v && onKind(v as Kind)} className="self-start">
            <ToggleGroupItem value="invite">Invite</ToggleGroupItem>
            <ToggleGroupItem value="reminder">Reminder</ToggleGroupItem>
          </ToggleGroup>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email-subject">Subject</Label>
            <Input
              id="email-subject"
              ref={subjectRef}
              value={draft.subject}
              onFocus={() => (lastFocus.current = "subject")}
              onChange={(e) => onDraft({ ...draft, subject: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email-body">Email</Label>
            <Textarea
              id="email-body"
              ref={bodyRef}
              value={draft.body}
              onFocus={() => (lastFocus.current = "body")}
              onChange={(e) => onDraft({ ...draft, body: e.target.value })}
              className="min-h-64"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Insert:</span>
              {FIELDS.map((f) => (
                <Button
                  key={f.field}
                  type="button"
                  variant="outline"
                  size="xs"
                  onMouseDown={(e) => e.preventDefault()} // keep the cursor where it is
                  onClick={() => insertField(f.field)}
                >
                  {f.label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Yes / No buttons are added under every email.</p>
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t pt-4">
            <div className="flex min-w-56 flex-1 flex-col gap-1.5">
              <Label htmlFor="test-to">Send a test to</Label>
              <Input id="test-to" type="email" placeholder="you@example.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            </div>
            <Button variant="outline" disabled={busy || !testTo.trim()} onClick={() => send(true)}>
              Send test
            </Button>
            <Button disabled={busy || recipients === 0} onClick={() => setConfirming(true)} className="ml-auto">
              <SendIcon />
              {recipients === 0 ? `No one to ${kind === "invite" ? "invite" : "remind"}` : `Send to ${recipients.toLocaleString()}`}
            </Button>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm font-medium">Preview</span>
          {preview ? (
            <EmailView to={preview.to} subject={preview.subject} body={preview.body} />
          ) : (
            <div className="h-64 rounded-xl border bg-muted/30" />
          )}
        </div>
      </CardContent>

      <Dialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Send this {noun} to {recipients.toLocaleString()} {recipients === 1 ? "guest" : "guests"}?
            </DialogTitle>
            <DialogDescription>
              In demo mode nothing is delivered: each email is saved to the outbox with its own RSVP link.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            <span className="text-muted-foreground">Subject: </span>
            {preview?.subject ?? draft.subject}
          </p>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => send(false)}>
              {busy ? "Sending…" : `Send ${noun}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ---------- Outbox and guests ----------

const KIND_LABEL = {
  invite: "Invite",
  reminder: "Reminder",
  test: "Test",
  "follow-up:hot": "Follow-up (Hot)",
  "follow-up:warm": "Follow-up (Warm)",
  "follow-up:nurture": "Follow-up (Nurture)",
} as const

function Outbox({ sends, onOpen, className }: { sends: EmailSend[]; onOpen: (s: EmailSend) => void; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Outbox</CardTitle>
        <CardDescription>Every send for this event, newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {sends.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {sends.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onOpen(s)}
                  className="flex w-full cursor-pointer items-start gap-3 py-3 text-left hover:bg-muted/40"
                >
                  <Badge variant={s.kind === "test" ? "outline" : "secondary"} className="mt-0.5 min-w-18 justify-center">
                    {KIND_LABEL[s.kind]}
                  </Badge>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{s.subject}</span>
                    <span className="text-xs text-muted-foreground">
                      {s.kind === "test" ? `To ${s.testTo}` : `${s.recipientCount.toLocaleString()} ${s.recipientCount === 1 ? "guest" : "guests"}`} ·{" "}
                      {formatSentAt(s.sentAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function guestState(g: EmailGuest) {
  if (g.answer === "yes") return { label: "Going", variant: "default" as const }
  if (g.answer === "no") return { label: "Can’t go", variant: "destructive" as const }
  if (g.registered) return { label: "Registered", variant: "secondary" as const }
  if (!g.email) return { label: "No email", variant: "outline" as const }
  if (g.emailsSent) return { label: g.emailsSent === 1 ? "Emailed" : `Emailed ×${g.emailsSent}`, variant: "secondary" as const }
  return { label: "Not emailed", variant: "outline" as const }
}

function Guests({ guests, onView, className }: { guests: EmailGuest[]; onView: (id: string) => void; className?: string }) {
  const sorted = useMemo(() => [...guests].sort((a, b) => a.name.localeCompare(b.name)), [guests])
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Guests</CardTitle>
        <CardDescription>Click a guest who was emailed to see the last email they got.</CardDescription>
      </CardHeader>
      <CardContent className="max-h-[32rem] overflow-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Last emailed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((g) => {
              const state = guestState(g)
              return (
                <TableRow
                  key={g.personId}
                  className={g.lastMessageId ? "cursor-pointer" : undefined}
                  onClick={() => g.lastMessageId && onView(g.lastMessageId)}
                >
                  <TableCell className="font-medium">{g.name}</TableCell>
                  <TableCell className="max-w-56 truncate text-muted-foreground">{g.email || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={state.variant}>{state.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">
                    {g.lastSentAt ? formatSentAt(g.lastSentAt) : "—"}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function SendDialog({
  eventId,
  send,
  onView,
  onClose,
}: {
  eventId: string
  send: EmailSend
  onView: (id: string) => void
  onClose: () => void
}) {
  const [messages, setMessages] = useState<SentMessage[] | null>(null)
  useEffect(() => {
    api<SentMessage[]>("GET", `/events/${eventId}/emails/${send.id}`).then(setMessages, (e) => toast.error((e as Error).message))
  }, [eventId, send.id])

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{KIND_LABEL[send.kind]} · {formatSentAt(send.sentAt)}</DialogTitle>
          <DialogDescription>{send.subject}</DialogDescription>
        </DialogHeader>
        <ul className="-mx-2 flex max-h-96 flex-col overflow-auto">
          {messages?.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onView(m.id)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{m.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{m.email}</span>
                </span>
                {m.answer && <Badge variant={m.answer === "yes" ? "default" : "destructive"}>{m.answer === "yes" ? "Going" : "Can’t go"}</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function MessageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [message, setMessage] = useState<EmailMessage | null>(null)
  useEffect(() => {
    const load = () => api<EmailMessage>("GET", `/emails/${id}`).then(setMessage, (e) => toast.error((e as Error).message))
    void load()
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [id])

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Email</DialogTitle>
          <DialogDescription>
            {message
              ? `Sent ${formatSentAt(message.sentAt)}${message.test ? " as a test" : ""}.${message.followUp ? "" : " The buttons open this guest’s RSVP page in a new tab."}`
              : " "}
          </DialogDescription>
        </DialogHeader>
        {message && (
          <EmailView
            to={message}
            subject={message.subject}
            body={message.body}
            messageId={message.id}
            answer={message.answer}
            rsvp={!message.followUp}
            className="max-h-[65vh] overflow-auto"
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
