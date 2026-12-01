import { useCallback, useEffect, useState } from "react"
import { ArrowLeftIcon, FileSpreadsheetIcon, Trash2Icon } from "lucide-react"
import { toast } from "react-toastify"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { DataTable } from "@/components/data-table"
import { UploadZone } from "@/components/upload-zone"
import { api } from "@/lib/api"
import type { Dataset } from "@/lib/csv"
import { formatEventDate, type LeaderEvent } from "@/lib/events"
import { PageHeader } from "@/pages/events-page"

interface GuestListSummary {
  id: string
  fileName: string
  rowCount: number
  createdAt: string
  eventId: string | null
  eventName: string | null
  eventDate: string | null
  registrantCount: number
}

type GuestList = GuestListSummary & Pick<Dataset, "header" | "rows">

const NO_EVENT = "__none"
const NEW_EVENT = "__new"

const eventLabel = (e: Pick<LeaderEvent, "name" | "date">) =>
  e.date ? `${e.name} · ${formatEventDate({ date: e.date, startTime: "", endTime: "" })}` : e.name

export function GuestsPage({
  openId,
  onOpen,
  events,
  onEventsChanged,
}: {
  openId: string | null
  onOpen: (id: string | null) => void
  events: LeaderEvent[]
  onEventsChanged: () => void
}) {
  return openId ? (
    <OpenList id={openId} onClose={() => onOpen(null)} />
  ) : (
    <ListIndex onOpen={onOpen} events={events} onEventsChanged={onEventsChanged} />
  )
}

/** Saved guest lists plus an upload area to import a new one. */
function ListIndex({
  onOpen,
  events,
  onEventsChanged,
}: {
  onOpen: (id: string) => void
  events: LeaderEvent[]
  onEventsChanged: () => void
}) {
  const [lists, setLists] = useState<GuestListSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Dataset | null>(null)

  const load = useCallback(async () => {
    try {
      setLists(await api<GuestListSummary[]>("GET", "/guest-lists"))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function linkEvent(list: GuestListSummary, eventId: string) {
    try {
      const updated = await api<GuestListSummary>("PATCH", `/guest-lists/${list.id}`, {
        eventId: eventId === NO_EVENT ? null : eventId,
      })
      setLists((prev) => prev?.map((l) => (l.id === list.id ? updated : l)) ?? null)
      onEventsChanged()
      const ev = events.find((e) => e.id === updated.eventId)
      toast.success(ev ? `${list.fileName} is now linked to ${ev.name}` : `${list.fileName} is no longer linked to an event`)
    } catch (e) {
      toast.error(`Couldn’t change the event: ${(e as Error).message}`)
    }
  }

  async function remove(list: GuestListSummary) {
    if (!confirm(`Delete “${list.fileName}” and its ${list.rowCount.toLocaleString()} rows? This can’t be undone.`)) return
    try {
      await api("DELETE", `/guest-lists/${list.id}`)
      setLists((prev) => prev?.filter((l) => l.id !== list.id) ?? null)
      onEventsChanged()
      toast.success(`Guest list deleted: ${list.fileName}`)
    } catch (e) {
      toast.error(`Couldn’t delete the guest list: ${(e as Error).message}`)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Guest list" description="Import guest exports (CSV) and link each one to its event." />

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {pending ? (
        <ImportStep
          data={pending}
          events={events}
          onCancel={() => setPending(null)}
          onDone={(id) => {
            setPending(null)
            onEventsChanged()
            onOpen(id)
          }}
        />
      ) : (
        <UploadZone onLoad={setPending} className={lists && lists.length > 0 ? "mt-0" : undefined} />
      )}

      {lists && lists.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Saved guest lists</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>File</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead className="text-right">Registrants</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lists.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="max-w-80">
                      <button
                        type="button"
                        onClick={() => onOpen(l.id)}
                        title={l.fileName}
                        className="flex w-full cursor-pointer items-center gap-2 text-left font-medium hover:underline"
                      >
                        <FileSpreadsheetIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{l.fileName}</span>
                      </button>
                    </TableCell>
                    <TableCell>
                      <Select value={l.eventId ?? NO_EVENT} onValueChange={(v) => linkEvent(l, v)}>
                        <SelectTrigger size="sm" className="w-72 max-w-full" aria-label={`Event for ${l.fileName}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_EVENT}>
                            <span className="text-muted-foreground">No event</span>
                          </SelectItem>
                          {events.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {eventLabel(e)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{l.rowCount.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.registrantCount.toLocaleString()}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" onClick={() => onOpen(l.id)}>
                          Open
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${l.fileName}`} onClick={() => remove(l)}>
                          <Trash2Icon />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-3 text-xs text-muted-foreground">
              Registrants counts each person once, however many passes they bought, and leaves out rows marked invited or declined.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

/** After choosing a file: pick or create the event it belongs to, then save. */
function ImportStep({
  data,
  events,
  onCancel,
  onDone,
}: {
  data: Dataset
  events: LeaderEvent[]
  onCancel: () => void
  onDone: (listId: string) => void
}) {
  const meta = data.meta
  const match = meta && events.find((e) => e.name === meta.title && e.date === meta.date)
  const [choice, setChoice] = useState<string>(match ? match.id : meta?.title ? NEW_EVENT : NO_EVENT)
  const [name, setName] = useState(meta?.title ?? "")
  const [date, setDate] = useState(meta?.date ?? "")
  const [venue, setVenue] = useState(meta?.venue ?? "")
  const [partners, setPartners] = useState(meta?.partners.join(", ") ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setError(null)
    if (choice === NEW_EVENT && !name.trim()) {
      setError("Give the new event a name.")
      return
    }
    setSaving(true)
    try {
      let eventId: string | null = choice === NO_EVENT ? null : choice
      if (choice === NEW_EVENT) {
        const created = await api<LeaderEvent>("POST", "/events", {
          name,
          date: date || null,
          location: venue,
          partners: partners.split(",").map((p) => p.trim()).filter(Boolean),
        })
        eventId = created.id
        toast.success(`Event created: ${created.name}`)
      }
      const saved = await api<GuestListSummary>("POST", "/guest-lists", {
        fileName: data.fileName,
        header: data.header,
        rows: data.rows,
        eventId,
      })
      toast.success(`Guest list saved: ${saved.rowCount.toLocaleString()} rows from ${data.fileName}. People list updated.`)
      onDone(saved.id)
    } catch (e) {
      toast.error(`Couldn’t save the guest list: ${(e as Error).message}`)
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSpreadsheetIcon className="size-4 text-muted-foreground" />
          <span className="truncate">{data.fileName}</span>
        </CardTitle>
        <CardDescription>
          {data.rows.length.toLocaleString()} rows, {data.header.length} columns.{" "}
          {meta ? "Event details were found at the top of the file." : "Which event is this list from?"}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="event-choice">Event</Label>
          <Select value={choice} onValueChange={setChoice}>
            <SelectTrigger id="event-choice" className="w-full sm:w-96">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NEW_EVENT}>Create a new event…</SelectItem>
              <SelectItem value={NO_EVENT}>
                <span className="text-muted-foreground">Don’t link to an event</span>
              </SelectItem>
              {events.length > 0 && <SelectSeparator />}
              {events.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {eventLabel(e)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {choice === NEW_EVENT && (
          <div className="grid gap-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2">
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="new-name">Event name</Label>
              <Input id="new-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new-date">
                Date <span className="font-normal text-muted-foreground">Leave empty if unknown</span>
              </Label>
              <Input id="new-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new-venue">Venue</Label>
              <Input id="new-venue" value={venue} onChange={(e) => setVenue(e.target.value)} />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="new-partners">
                Partners <span className="font-normal text-muted-foreground">Comma-separated</span>
              </Label>
              <Input id="new-partners" value={partners} onChange={(e) => setPartners(e.target.value)} />
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save guest list"}
        </Button>
      </CardFooter>
    </Card>
  )
}

/** One saved guest list, loaded from the database into the table view. */
function OpenList({ id, onClose }: { id: string; onClose: () => void }) {
  const [list, setList] = useState<GuestList | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api<GuestList>("GET", `/guest-lists/${id}`)
      .then((l) => !cancelled && setList(l))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [id])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={list?.eventName ?? "Guest list"}
        description={list ? `${list.fileName} · ${list.rowCount.toLocaleString()} rows · ${list.registrantCount.toLocaleString()} registrants` : undefined}
        action={
          <Button variant="outline" size="sm" onClick={onClose}>
            <ArrowLeftIcon />
            All guest lists
          </Button>
        }
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      ) : list ? (
        <DataTable key={list.id} data={list} />
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">Loading guests…</p>
      )}
    </div>
  )
}
