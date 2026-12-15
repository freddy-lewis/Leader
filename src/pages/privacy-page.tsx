import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { EraserIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { PRIVACY_INFO } from "@/lib/feature-info"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

interface UnusedColumn {
  column: string
  lists: number
  values: number
}
interface LogItem {
  id: number
  kind: "export" | "forget" | "purge" | "strip" | "access"
  detail: string
  count: number
  at: string
}
interface Overview {
  people: number
  withLinkedin: number
  guestRows: number
  lists: number
  lookedUp: number
  inBin: number
  forgotten: number
  doNotContact: { id: string; name: string }[]
  unusedColumns: UnusedColumn[]
  log: LogItem[]
}

const n = (x: number) => x.toLocaleString("en-GB")
const when = (at: string) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
const KIND: Record<LogItem["kind"], (i: LogItem) => string> = {
  export: (i) => `Exported ${i.detail} (${n(i.count)} ${i.count === 1 ? "row" : "rows"})`,
  access: () => "Downloaded everything held about one person",
  forget: (i) => `Forgot a person for good: ${i.detail}`,
  purge: () => "Deleted a person from the recycle bin forever",
  strip: (i) => `Removed ${n(i.count)} stored values from: ${i.detail}`,
}

/** What Leader holds about people, where it goes, unused sensitive columns, and a log of exports and deletions. */
export function PrivacyPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function load() {
    try {
      const o = await api<Overview>("GET", "/privacy")
      setData(o)
      setPicked((cur) => cur ?? new Set(o.unusedColumns.filter((c) => c.values).map((c) => c.column)))
    } catch (err) {
      setError((err as Error).message)
    }
  }
  useEffect(() => {
    let cancelled = false
    api<Overview>("GET", "/privacy")
      .then((o) => {
        if (cancelled) return
        setData(o)
        setPicked(new Set(o.unusedColumns.filter((c) => c.values).map((c) => c.column)))
      })
      .catch((err: Error) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [])

  const header = <PageHeader title="Privacy" info={PRIVACY_INFO} description="What Leader holds about people, where it goes, and a record of every export and deletion." />
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!data || !picked)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const chosen = data.unusedColumns.filter((c) => picked.has(c.column) && c.values)
  const chosenValues = chosen.reduce((s, c) => s + c.values, 0)
  const withValues = data.unusedColumns.filter((c) => c.values)

  async function strip() {
    setBusy(true)
    try {
      const r = await api<{ removed: number }>("POST", "/privacy/strip", { columns: chosen.map((c) => c.column) })
      toast.success(`Removed ${n(r.removed)} stored values`)
      setConfirming(false)
      setPicked(null)
      await load()
    } catch (err) {
      toast.error(`Couldn’t remove them: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-4 text-sm">
          <h2 className="mb-2 font-medium">What Leader holds</h2>
          <ul className="flex flex-col gap-1 text-muted-foreground">
            <li>
              <span className="text-foreground">{n(data.people)} people</span> from {n(data.guestRows)} rows in {n(data.lists)} uploaded guest lists
              (every column of each list is stored).
            </li>
            <li>
              {n(data.withLinkedin)} with a LinkedIn profile; {n(data.lookedUp)} looked up for their current job.
            </li>
            <li>
              {n(data.inBin)} in the{" "}
              <a href={href("/recycle-bin")} className="text-primary hover:underline">
                recycle bin
              </a>{" "}
              (details kept until deleted forever); {n(data.forgotten)} forgotten for good (only a one-way fingerprint kept).
            </li>
            <li>Everything is on this computer, in Leader’s database. Nothing is hosted.</li>
          </ul>
        </div>
        <div className="rounded-xl border bg-card p-4 text-sm">
          <h2 className="mb-2 font-medium">Where it goes</h2>
          <ul className="flex flex-col gap-1 text-muted-foreground">
            <li>
              <span className="text-foreground">Lookups (treg):</span> one identifier per person, their LinkedIn URL or one email, and only when you
              start a run. Never anyone tagged no-enrich or marked Do not contact.
            </li>
            <li>
              <span className="text-foreground">Automatic grouping:</span> job titles, organisations, years in data and role areas, to group seniority,
              roles and organisation types. Never names, emails or LinkedIn profiles.
            </li>
            <li>
              <span className="text-foreground">Emails:</span> never sent. Email guests is a demo outbox.
            </li>
            <li>
              <span className="text-foreground">Your exports:</span> CSV files you download leave Leader. Each one is logged below.
            </li>
          </ul>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-medium">Stored but never used</h2>
          <p className="text-sm text-muted-foreground">
            Columns in your uploaded lists that hold personal or payment details Leader doesn’t use. Removing them blanks the values in Leader’s
            stored copy; your original CSV files aren’t touched.
          </p>
        </div>
        {withValues.length ? (
          <>
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-10" />
                    <TableHead>Column</TableHead>
                    <TableHead className="text-right">Lists</TableHead>
                    <TableHead className="text-right">Values stored</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {withValues.map((c) => (
                    <TableRow key={c.column}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Remove ${c.column}`}
                          className="size-4 accent-primary"
                          checked={picked.has(c.column)}
                          onChange={(e) => {
                            const next = new Set(picked)
                            if (e.target.checked) next.add(c.column)
                            else next.delete(c.column)
                            setPicked(next)
                          }}
                        />
                      </TableCell>
                      <TableCell className="max-w-md whitespace-normal">{c.column}</TableCell>
                      <TableCell className="text-right tabular-nums">{n(c.lists)}</TableCell>
                      <TableCell className="text-right tabular-nums">{n(c.values)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Button variant="outline" className="self-start text-destructive hover:text-destructive" disabled={!chosen.length} onClick={() => setConfirming(true)}>
              <EraserIcon />
              Remove {n(chosenValues)} stored values…
            </Button>
          </>
        ) : (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nothing: no unused personal or payment details are stored.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Do not contact · {n(data.doNotContact.length)}</h2>
        {data.doNotContact.length ? (
          <p className="text-sm">{data.doNotContact.map((p) => p.name || "No name").join(", ")}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Nobody yet. Mark someone in their profile’s Privacy section when they ask you to stop.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Log</h2>
        <p className="text-sm text-muted-foreground">Every export and deletion, newest first. It never records who.</p>
        {data.log.length ? (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-48">When</TableHead>
                  <TableHead>What</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.log.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="tabular-nums text-muted-foreground">{when(i.at)}</TableCell>
                    <TableCell className="whitespace-normal">{KIND[i.kind]?.(i) ?? i.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing yet.</p>
        )}
      </section>

      <Dialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {n(chosenValues)} stored values?</DialogTitle>
            <DialogDescription>
              {chosen.map((c) => c.column).join(", ")} will be blanked in every stored guest list. Nothing in Leader uses them, so no page changes.
              This can’t be undone; to get them back you’d upload the original files again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void strip()} disabled={busy}>
              {busy ? "Removing…" : "Remove them"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
