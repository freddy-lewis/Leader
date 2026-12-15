import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { UsersRoundIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api } from "@/lib/api"
import { parseDate } from "@/lib/events"
import type { Person } from "@/lib/people"
import { dueOf, money, STAGES, stageLabel, useCurrency, useTeam, type HistoryItem, type PipelineChange, type Stage } from "@/lib/pipeline"
import { cn } from "@/lib/utils"

const NONE = "__none"
const day = (d: string) => parseDate(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

/** A stage as a small badge: open stages in the accent colour, closed ones muted. */
export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const tone =
    stage === "won"
      ? "bg-primary text-primary-foreground"
      : stage === "lost" || stage === "notNow"
        ? "bg-muted text-muted-foreground"
        : "bg-primary/15 text-primary"
  return <Badge className={cn("font-normal", tone, className)}>{stageLabel(stage)}</Badge>
}

/** "Follow up 17 Dec", flagged when it's due or overdue. */
export function FollowUp({ date }: { date: string | null }) {
  const due = dueOf(date)
  if (!date) return null
  return (
    <span className={cn("text-xs", due === "overdue" ? "font-medium text-destructive" : due === "today" ? "font-medium text-primary" : "text-muted-foreground")}>
      {due === "overdue" ? "Overdue: " : due === "today" ? "Due today: " : "Follow up "}
      {day(date)}
    </span>
  )
}

/**
 * Stage, owner, follow-up date and a note for one person or account, with its history.
 * Each change saves straight away.
 */
export function PipelineFields({
  entry,
  history,
  onChange,
}: {
  entry: { stage: Stage; owner: string; followUp: string | null; value: number | null } | null
  history: HistoryItem[] | null
  onChange: (change: PipelineChange) => Promise<void>
}) {
  const { team } = useTeam()
  const { currency } = useCurrency()
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)

  async function change(c: PipelineChange) {
    setBusy(true)
    try {
      await onChange(c)
      if (c.note) setNote("")
    } catch (err) {
      toast.error(`Couldn’t save: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const owners = entry?.owner && !team.includes(entry.owner) ? [...team, entry.owner] : team

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Stage
          <Select value={entry?.stage ?? NONE} disabled={busy} onValueChange={(v) => void change({ stage: v === NONE ? null : (v as Stage) })}>
            <SelectTrigger size="sm" className="w-full text-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not in pipeline</SelectItem>
              {STAGES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Owner
          <Select value={entry?.owner || NONE} disabled={busy} onValueChange={(v) => void change({ owner: v === NONE ? "" : v })}>
            <SelectTrigger size="sm" className="w-full text-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No owner</SelectItem>
              {owners.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {!team.length && <p className="text-xs text-muted-foreground">Add your team on the Follow-ups page to give leads an owner.</p>}
      {entry && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Next follow-up
          <div className="flex items-center gap-2">
            <Input
              type="date"
              className="h-8 w-40 text-foreground"
              value={entry.followUp ?? ""}
              disabled={busy}
              onChange={(e) => void change({ followUp: e.target.value || null })}
            />
            <FollowUp date={entry.followUp} />
          </div>
        </label>
      )}
      {entry && (entry.stage === "opportunity" || entry.stage === "won" || entry.value !== null) && (
        <DealValue key={String(entry.value)} value={entry.value} disabled={busy} onSave={(v) => change({ value: v })} />
      )}
      {entry && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (note.trim()) void change({ note: note.trim() })
          }}
        >
          <Input placeholder="Log a note, e.g. “Emailed, waiting to hear back”" value={note} onChange={(e) => setNote(e.target.value)} className="h-8" maxLength={500} />
          <Button type="submit" size="sm" variant="outline" disabled={busy || !note.trim()}>
            Log
          </Button>
        </form>
      )}
      {history && history.length > 0 && (
        <ol className="flex flex-col gap-1.5 border-l pl-3 text-xs">
          {history.slice(0, 8).map((h, i) => (
            <li key={i}>
              <span className="text-muted-foreground">{when(h.at)} · </span>
              {h.stage ? stageLabel(h.stage) : "Taken out of the pipeline"}
              {h.owner && <span className="text-muted-foreground"> · {h.owner}</span>}
              {h.value !== null && h.value !== undefined && <span className="text-muted-foreground"> · {money(h.value, currency)}</span>}
              {h.note && <div className="text-muted-foreground italic">“{h.note}”</div>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** What the deal is worth, saved when the field loses focus or on Enter. */
function DealValue({ value, disabled, onSave }: { value: number | null; disabled: boolean; onSave: (v: number | null) => Promise<void> }) {
  const { currency } = useCurrency()
  const [draft, setDraft] = useState(value === null ? "" : String(value))
  const commit = () => {
    const clean = draft.replace(/[^\d.]/g, "")
    const v = clean ? Number(clean) : null
    if (v !== value && (v === null || Number.isFinite(v))) void onSave(v)
  }
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      Deal value ({currency})
      <div className="flex items-center gap-2">
        <Input
          inputMode="decimal"
          className="h-8 w-40 text-foreground tabular-nums"
          placeholder="e.g. 1200000"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
        />
        {value !== null && <span>{money(value, currency)}</span>}
      </div>
    </label>
  )
}

/** The pipeline section of the person sheet: loads their history and saves changes. */
export function PersonPipeline({ person, onUpdated }: { person: Person; onUpdated?: (p: Person) => void }) {
  const [history, setHistory] = useState<HistoryItem[] | null>(null)
  const [entry, setEntry] = useState(person.pipeline)
  useEffect(() => {
    let cancelled = false
    api<HistoryItem[]>("GET", `/pipeline/people/${person.id}/history`)
      .then((h) => !cancelled && setHistory(h))
      .catch(() => !cancelled && setHistory([]))
    return () => {
      cancelled = true
    }
  }, [person.id])

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Pipeline</h3>
      <PipelineFields
        entry={entry}
        history={history}
        onChange={async (c) => {
          const updated = await api<Person>("PUT", `/pipeline/people/${person.id}`, c)
          setEntry(updated.pipeline)
          setHistory(await api<HistoryItem[]>("GET", `/pipeline/people/${person.id}/history`))
          onUpdated?.(updated)
        }}
      />
    </section>
  )
}

/** Edit the team: the people who can own leads and accounts. */
export function TeamDialog() {
  const { team, save } = useTeam()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [name, setName] = useState("")

  function add() {
    const n = name.replace(/\s+/g, " ").trim()
    setName("")
    if (n && !draft.some((d) => d.toLowerCase() === n.toLowerCase())) setDraft([...draft, n])
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setDraft(team)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <UsersRoundIcon />
          Team{team.length ? ` · ${team.length}` : ""}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Team</DialogTitle>
          <DialogDescription>The people who follow up leads and accounts. They’re offered as owners; renaming someone here doesn’t change leads they already own.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {draft.map((m) => (
            <Badge key={m} variant="secondary" className="gap-1 pr-1 font-normal">
              {m}
              <button type="button" aria-label={`Remove ${m}`} className="rounded-sm p-0.5 hover:bg-background" onClick={() => setDraft(draft.filter((d) => d !== m))}>
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {!draft.length && <p className="text-sm text-muted-foreground">No one yet.</p>}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <Input placeholder="Name, e.g. Priya (sales)" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <Button type="submit" variant="outline" disabled={!name.trim()}>
            Add
          </Button>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={async () => {
              try {
                await save(name.trim() ? [...draft, name] : draft)
                setName("")
                setOpen(false)
                toast.success("Team saved")
              } catch (err) {
                toast.error(`Couldn’t save the team: ${(err as Error).message}`)
              }
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** "Add N to pipeline": puts everyone shown in To contact (people already in it keep their stage), with an optional owner. */
export function AddToPipeline({ ids, onDone }: { ids: string[]; onDone: () => Promise<void> | void }) {
  const { team } = useTeam()
  const [open, setOpen] = useState(false)
  const [owner, setOwner] = useState(NONE)
  const [busy, setBusy] = useState(false)
  const n = ids.length
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={!n}>
          Add {n.toLocaleString("en-GB")} to pipeline
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Add {n.toLocaleString("en-GB")} {n === 1 ? "person" : "people"} to the pipeline
          </DialogTitle>
          <DialogDescription>
            New ones start at “To contact” with a follow-up in 2 days. Anyone already in the pipeline keeps their stage; choosing an owner
            gives them all that owner.
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1 text-sm">
          Owner
          <Select value={owner} onValueChange={setOwner}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Leave as is</SelectItem>
              {team.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await api<{ changed: number }>("POST", "/pipeline/people", { ids, ...(owner === NONE ? {} : { owner }) })
                toast.success(r.changed ? `${r.changed.toLocaleString("en-GB")} added or updated` : "They were all in the pipeline already")
                await onDone()
                setOpen(false)
              } catch (err) {
                toast.error(`Couldn’t add them: ${(err as Error).message}`)
              } finally {
                setBusy(false)
              }
            }}
          >
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
