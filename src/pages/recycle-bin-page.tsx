import { useEffect, useState } from "react"
import { LinkIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { parseDate } from "@/lib/events"
import { eventCount, type Person } from "@/lib/people"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

interface Removed {
  id: string
  removedAt: string
  person: Person
}

/** People removed from the master list. Nothing here is deleted; restoring puts them back. */
export function RecycleBinPage({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<Removed[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api<Removed[]>("GET", "/recycle-bin")
      .then((r) => !cancelled && setItems(r))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  async function restore(item: Removed) {
    setBusy(item.id)
    setError(null)
    try {
      await api("POST", `/recycle-bin/${item.id}/restore`)
      setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev)
      onRestored() // event registrant counts change
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Recycle bin"
        description="People you’ve removed from the master list. Their details and guest-list rows are kept, and restoring puts them back with their registrations."
      />

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {!items ? (
        !error && <p className="py-16 text-center text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-muted">
            <Trash2Icon className="size-5" />
          </div>
          <div>
            <p className="font-medium">The recycle bin is empty</p>
            <p className="text-sm text-muted-foreground">
              To remove someone, open them on the People list and choose “Move to recycle bin”.
            </p>
          </div>
          <Button variant="outline" asChild>
            <a href={href("/people")}>Go to People</a>
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Name</TableHead>
                <TableHead>Organisation · Role</TableHead>
                <TableHead>Events</TableHead>
                <TableHead>Removed</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const p = item.person
                const n = eventCount(p)
                return (
                  <TableRow key={item.id}>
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
                      {p.emails.map((e) => (
                        <div key={e} className="text-xs text-muted-foreground">
                          {e}
                        </div>
                      ))}
                    </TableCell>
                    <TableCell className="max-w-72 align-top whitespace-normal">
                      {[p.organisation, p.role].filter(Boolean).join(" · ") || <span className="text-muted-foreground/50">—</span>}
                    </TableCell>
                    <TableCell className="max-w-80 align-top whitespace-normal">
                      <Badge variant="secondary" className="mb-1 font-normal tabular-nums">
                        {n} {n === 1 ? "event" : "events"}
                      </Badge>
                      <div className="text-xs text-muted-foreground">
                        {p.registrations.map((r) => r.eventName ?? r.fileName).join(", ")}
                      </div>
                    </TableCell>
                    <TableCell className="align-top text-muted-foreground tabular-nums">
                      {parseDate(item.removedAt.slice(0, 10)).toLocaleDateString(undefined, { dateStyle: "medium" })}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      <Button variant="outline" size="sm" disabled={busy === item.id} onClick={() => restore(item)}>
                        <RotateCcwIcon />
                        {busy === item.id ? "Restoring…" : "Restore"}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
