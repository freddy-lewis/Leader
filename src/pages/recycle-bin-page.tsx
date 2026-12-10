import { useEffect, useState } from "react"
import { LinkIcon, RotateCcwIcon, SparklesIcon, Trash2Icon, XCircleIcon } from "lucide-react"
import { toast } from "react-toastify"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { announceEnrichment, dollars, ENRICHMENT_CHANGED } from "@/lib/enrichment"
import { parseDate } from "@/lib/events"
import { eventCount, type Person } from "@/lib/people"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

/** A batch of enriched data moved to the recycle bin: everyone's, or one person's. */
interface RemovedEnrichment {
  id: string
  label: string
  removedAt: string
  lookups: number
  found: number
  costMicro: number
}

interface Removed {
  id: string
  removedAt: string
  person: Person
}

/** People removed from the master list, and enriched data moved here. Nothing here is deleted; restoring puts it back. */
export function RecycleBinPage({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<Removed[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Removed | null>(null)
  const [enrichments, setEnrichments] = useState<RemovedEnrichment[]>([])
  const [confirmingEnrichment, setConfirmingEnrichment] = useState<RemovedEnrichment | null>(null)

  useEffect(() => {
    let cancelled = false
    api<Removed[]>("GET", "/recycle-bin")
      .then((r) => !cancelled && setItems(r))
      .catch((e: Error) => !cancelled && setError(e.message))
    api<RemovedEnrichment[]>("GET", "/recycle-bin/enrichment")
      .then((r) => !cancelled && setEnrichments(r))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  async function purge(item: Removed) {
    setBusy(item.id)
    try {
      const r = await api<{ name: string; rowsDeleted: number; lists: number }>("DELETE", `/recycle-bin/${item.id}`)
      setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev)
      toast.success(
        `${r.name || "That person"} was permanently deleted, including ${r.rowsDeleted} ${r.rowsDeleted === 1 ? "row" : "rows"} in ${r.lists} ${r.lists === 1 ? "guest list" : "guest lists"}.`,
      )
      setConfirming(null)
    } catch (e) {
      toast.error(`Couldn’t delete ${item.person.name || "that person"}: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  async function restore(item: Removed) {
    setBusy(item.id)
    try {
      await api("POST", `/recycle-bin/${item.id}/restore`)
      setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev)
      onRestored() // event registrant counts change
      toast.success(`${item.person.name || "That person"} restored to People`)
    } catch (e) {
      toast.error(`Couldn’t restore ${item.person.name || "that person"}: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  async function restoreEnrichment(item: RemovedEnrichment) {
    setBusy(item.id)
    try {
      const r = await api<{ restored: number; kept: number }>("POST", `/recycle-bin/enrichment/${item.id}/restore`)
      setEnrichments((prev) => prev.filter((i) => i.id !== item.id))
      announceEnrichment(ENRICHMENT_CHANGED)
      toast.success(
        `Restored enriched data for ${r.restored.toLocaleString()} ${r.restored === 1 ? "lookup" : "lookups"}` +
          (r.kept ? ` (${r.kept.toLocaleString()} looked up again since kept their newer answer)` : ""),
      )
    } catch (e) {
      toast.error(`Couldn’t restore it: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  async function purgeEnrichment(item: RemovedEnrichment) {
    setBusy(item.id)
    try {
      await api("DELETE", `/recycle-bin/enrichment/${item.id}`)
      setEnrichments((prev) => prev.filter((i) => i.id !== item.id))
      announceEnrichment(ENRICHMENT_CHANGED) // they can be looked up again now
      toast.success(`Permanently deleted ${item.label === "All enriched data" ? "the enriched data" : `${item.label}’s enriched data`}`)
      setConfirmingEnrichment(null)
    } catch (e) {
      toast.error(`Couldn’t delete it: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Recycle bin"
        description="People you’ve removed from the master list, and enriched data you’ve removed. Everything is kept until you delete it permanently. Restoring people puts them back with their registrations."
      />

      {enrichments.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="bin-enrichment">
          <h2 id="bin-enrichment" className="text-sm font-medium">
            Enriched data
          </h2>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>What</TableHead>
                  <TableHead>Lookups</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Removed</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {enrichments.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-1.5">
                        <SparklesIcon className="size-3.5 text-muted-foreground" />
                        {item.label === "All enriched data" ? item.label : `${item.label}’s current job`}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {item.lookups.toLocaleString()} ({item.found.toLocaleString()} found)
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{dollars(item.costMicro)}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {parseDate(item.removedAt.slice(0, 10)).toLocaleDateString(undefined, { dateStyle: "medium" })}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" disabled={busy === item.id} onClick={() => void restoreEnrichment(item)}>
                          <RotateCcwIcon />
                          Restore
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          disabled={busy === item.id}
                          onClick={() => setConfirmingEnrichment(item)}
                        >
                          <XCircleIcon />
                          Delete permanently
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {!items ? (
        !error && <p className="py-16 text-center text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        enrichments.length > 0 ? null : (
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
        )
      ) : (
        <section className="flex flex-col gap-2" aria-labelledby="bin-people">
          {enrichments.length > 0 && (
            <h2 id="bin-people" className="text-sm font-medium">
              People
            </h2>
          )}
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
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" disabled={busy === item.id} onClick={() => restore(item)}>
                            <RotateCcwIcon />
                            Restore
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            disabled={busy === item.id}
                            onClick={() => setConfirming(item)}
                          >
                            <XCircleIcon />
                            Delete permanently
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      <Dialog open={!!confirmingEnrichment} onOpenChange={(o) => !o && busy === null && setConfirmingEnrichment(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently delete this enriched data?</DialogTitle>
            <DialogDescription>
              {confirmingEnrichment?.lookups.toLocaleString()} lookups ({confirmingEnrichment?.found.toLocaleString()} found) that cost{" "}
              {confirmingEnrichment && dollars(confirmingEnrichment.costMicro)}. It can’t be undone, and looking these people up again would
              be charged again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy !== null} onClick={() => setConfirmingEnrichment(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() => confirmingEnrichment && void purgeEnrichment(confirmingEnrichment)}
            >
              {busy ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirming} onOpenChange={(o) => !o && busy === null && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently delete {confirming?.person.name || "this person"}?</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-col gap-2">
                <p>
                  This deletes their saved details and every row for them in your stored guest lists, including rows that didn’t count as a
                  registration. It can’t be undone.
                </p>
                <p>If you import a guest list that includes them again, they’ll come back as a new person.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy !== null} onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy !== null} onClick={() => confirming && purge(confirming)}>
              {busy ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
