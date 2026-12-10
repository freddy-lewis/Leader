import { useEffect, useRef, useState } from "react"
import { toast } from "react-toastify"
import { AlertCircleIcon, SparklesIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { dollars, estimateMicro, OPT_OUT_TAG, type EnrichmentStatus } from "@/lib/enrichment"

const TRIAL = 40
const n = (x: number) => x.toLocaleString()

/**
 * The People page's "Enrich" button: look people up with treg (current job,
 * employer, seniority, location), try it on a few first, see the cost, delete it all.
 */
export function EnrichDialog({ onChanged, className }: { onChanged: () => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<EnrichmentStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const wasRunning = useRef(false)

  const load = () =>
    api<EnrichmentStatus>("GET", "/enrichment").then(
      (s) => {
        setStatus(s)
        setError(null)
        // A run just finished: refresh the people list so the new answers show.
        if (wasRunning.current && !s.run?.running) onChanged()
        wasRunning.current = !!s.run?.running
      },
      (e: Error) => setError(e.message),
    )

  useEffect(() => {
    if (!open) return
    void load()
    setConfirmDelete(false)
  }, [open])

  // Poll while a run is going, even with the dialog closed, so the list refreshes at the end.
  const running = !!status?.run?.running
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), 1500)
    return () => clearInterval(t)
  }, [running])

  async function start(body: Record<string, unknown>) {
    try {
      await api("POST", "/enrichment/run", body)
      wasRunning.current = true
      await load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  async function deleteAll() {
    try {
      const { deleted } = await api<{ deleted: number }>("DELETE", "/enrichment")
      toast.success(`Deleted enriched data for ${n(deleted)} ${deleted === 1 ? "lookup" : "lookups"}`)
      setConfirmDelete(false)
      await load()
      onChanged()
    } catch (err) {
      toast.error(`Couldn’t delete: ${(err as Error).message}`)
    }
  }

  const s = status
  const run = s?.run
  const estimate = s ? Math.max(10_000, estimateMicro(s)) : 0
  const measured = !!s && (s.avgCostMicroLinkedin !== null || s.avgCostMicroEmail !== null)
  const tried = !!s && s.found + s.missing > 0
  const ceiling = s ? s.pending * s.maxCostPerPerson : 0

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          <SparklesIcon className={running ? "animate-pulse" : undefined} />
          {running && run ? `Enriching ${n(run.done)}/${n(run.total)}` : "Enrich"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enrich people</DialogTitle>
          <DialogDescription>
            Look up each person’s current job title, employer, seniority and location from public profile data, through treg. Only their
            LinkedIn profile is sent, or one email if they have no LinkedIn. Nothing else from your guest lists leaves this computer.
          </DialogDescription>
        </DialogHeader>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!s && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

        {s && !s.configured && (
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="font-medium">Enrichment isn’t set up yet.</p>
            <p className="text-muted-foreground">
              Add your treg API key to the <code>.env</code> file as <code>TREG_TOKEN=…</code> and restart Leader. A personal sign-in token
              also needs <code>TREG_ORG=</code> your team’s name on treg.
            </p>
          </div>
        )}

        {s && (
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <Count label="Found" value={s.found} />
            <Count label="Not found" value={s.missing} />
            <Count label="Not looked up" value={s.pending} />
            <Count label={`Tagged “${OPT_OUT_TAG}”`} value={s.optedOut} muted />
            <Count label="No email or LinkedIn" value={s.noIdentity} muted />
            <Count label="Spent so far" text={dollars(s.spentMicro)} muted />
          </dl>
        )}

        {run && (run.running || run.finishedAt) && (
          <div className="flex flex-col gap-1.5 text-sm" role="status">
            {run.running && (
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={run.done} aria-valuemax={run.total} aria-label="Enrichment progress">
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
              </div>
            )}
            <p className="text-muted-foreground">
              {run.running ? `Looking up ${n(run.done)} of ${n(run.total)}: ` : `Last run: `}
              {n(run.found)} found, {n(run.missing)} not found{run.failed ? `, ${n(run.failed)} failed` : ""} · {dollars(run.spentMicro)}
            </p>
            {run.stopped && (
              <p className="flex items-start gap-1.5 text-destructive">
                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                Stopped: {run.stopped}
              </p>
            )}
            {!run.stopped && run.failed > 0 && run.lastError && <p className="text-xs text-muted-foreground">Last error: {run.lastError}. Failed lookups are tried again next time.</p>}
          </div>
        )}

        {s?.configured && !running && (
          <div className="flex flex-col gap-2">
            {s.pending > 0 && (
              <>
                <div className="flex flex-wrap gap-2">
                  {!tried && (
                    <Button onClick={() => void start({ sample: TRIAL })}>
                      <SparklesIcon />
                      Try {n(Math.min(TRIAL, s.pending))} people first
                    </Button>
                  )}
                  {s.pendingLinkedin > 0 && s.pendingEmail > 0 && (
                    <Button variant={tried ? "default" : "outline"} onClick={() => void start({ only: "linkedin" })}>
                      Enrich {n(s.pendingLinkedin)} with LinkedIn · about {dollars(Math.round(Math.max(10_000, estimateMicro(s, true))))}
                    </Button>
                  )}
                  <Button variant={tried && s.pendingEmail === 0 ? "default" : "outline"} onClick={() => void start({})}>
                    Enrich {s.pendingLinkedin > 0 && s.pendingEmail > 0 ? "all " : ""}
                    {n(s.pending)} {s.pending === 1 ? "person" : "people"} · about {dollars(Math.round(estimate))}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {n(s.pendingLinkedin)} can be looked up by LinkedIn and {n(s.pendingEmail)} only by email. Estimates use{" "}
                  {measured ? "what lookups have cost so far" : "a rough guess until you’ve run a trial"}: email lookups cost about ten times more
                  than LinkedIn ones and find fewer people, and a miss can still cost something. No single lookup may cost more than $
                  {s.maxCostPerPerson} (at most {dollars(Math.round(ceiling * 1e6))} for everyone). If your treg balance runs out, the run stops;
                  what’s found is kept and the next run carries on.
                </p>
              </>
            )}
            {s.pending === 0 && s.found + s.missing > 0 && <p className="text-sm text-muted-foreground">Everyone who can be looked up has been.</p>}
            {s.missing > 0 && (
              <Button variant="ghost" size="sm" className="self-start" onClick={() => void start({ retry: true })}>
                Look again for the {n(s.missing)} not found
              </Button>
            )}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Tag someone “{OPT_OUT_TAG}” to keep them out. Results never replace what people typed at registration; they show as “Current job” in
          their profile.
        </p>

        {s && s.found + s.missing + s.errors > 0 && (
          <DialogFooter className="sm:justify-start">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">Delete every enriched profile? This can’t be undone.</span>
                <Button variant="destructive" size="sm" onClick={() => void deleteAll()} disabled={running}>
                  Delete all
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmDelete(true)} disabled={running}>
                <Trash2Icon />
                Delete all enriched data
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Count({ label, value, text, muted }: { label: string; value?: number; text?: string; muted?: boolean }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={muted ? "font-medium tabular-nums text-muted-foreground" : "text-lg font-semibold tabular-nums"}>{text ?? n(value ?? 0)}</dd>
    </div>
  )
}
