import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { AlertCircleIcon, SparklesIcon, SquareIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import {
  announceEnrichment,
  dollars,
  ENRICHMENT_CHANGED,
  ENRICHMENT_STARTED,
  estimateMicro,
  OPT_OUT_TAG,
  type EnrichmentStatus,
} from "@/lib/enrichment"
import { href } from "@/lib/router"

const TRIAL = 40
const n = (x: number) => x.toLocaleString()

/**
 * The People page's "Enrich" button: look people up with treg (current job,
 * employer, seniority, location), try it on a few first, see the cost, move it
 * all to the recycle bin. Runs go on in the background: the sidebar shows progress
 * on every page (EnrichmentProgress), and the list reloads when one ends.
 */
export function EnrichDialog({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<EnrichmentStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmEmail, setConfirmEmail] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = () =>
    api<EnrichmentStatus>("GET", "/enrichment").then(
      (s) => {
        setStatus(s)
        setError(null)
      },
      (e: Error) => setError(e.message),
    )

  // Load on opening, and when a run ends while it's closed (so the button's label is right).
  useEffect(() => {
    void load()
    const reload = () => void load()
    window.addEventListener(ENRICHMENT_CHANGED, reload)
    window.addEventListener(ENRICHMENT_STARTED, reload)
    return () => {
      window.removeEventListener(ENRICHMENT_CHANGED, reload)
      window.removeEventListener(ENRICHMENT_STARTED, reload)
    }
  }, [open])

  // Follow a run closely while the dialog is open; the button label follows it more slowly.
  const running = !!status?.run?.running
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), open ? 1500 : 5000)
    return () => clearInterval(t)
  }, [running, open])

  async function start(body: Record<string, unknown>) {
    setConfirmEmail(false)
    try {
      await api("POST", "/enrichment/run", body)
      announceEnrichment(ENRICHMENT_STARTED)
      await load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  async function stop() {
    try {
      await api("POST", "/enrichment/stop")
      await load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  async function moveAllToBin() {
    setBusy(true)
    try {
      const { deleted } = await api<{ deleted: number }>("DELETE", "/enrichment")
      toast.success(
        <span>
          Moved enriched data for {n(deleted)} {deleted === 1 ? "lookup" : "lookups"} to the{" "}
          <a href={href("/recycle-bin")} className="underline">
            recycle bin
          </a>
          .
        </span>,
      )
      await load()
      announceEnrichment(ENRICHMENT_CHANGED)
    } catch (err) {
      toast.error(`Couldn’t move it: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const s = status
  const run = s?.run
  const estimate = s ? Math.max(10_000, estimateMicro(s)) : 0
  const measured = !!s && (s.avgCostMicroLinkedin !== null || s.avgCostMicroEmail !== null)
  const tried = !!s && (s.found + s.missing > 0 || s.avgCostMicroLinkedin !== null || s.avgCostMicroEmail !== null)
  const ceiling = s ? s.pending * s.maxCostPerPerson : 0
  const pct = (x: number | null) => (x === null ? null : `${Math.round(x * 100)}%`)
  const emailCost = s ? Math.max(10_000, estimateMicro(s) - estimateMicro(s, true)) : 0

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        setConfirmEmail(false)
      }}
    >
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground">
                {run.running ? `Looking up ${n(run.done)} of ${n(run.total)}: ` : `Last run: `}
                {n(run.found)} found, {n(run.missing)} not found{run.failed ? `, ${n(run.failed)} failed` : ""} · {dollars(run.spentMicro)}
              </p>
              {run.running && (
                <Button variant="outline" size="sm" onClick={() => void stop()}>
                  <SquareIcon />
                  Stop
                </Button>
              )}
            </div>
            {run.running && (
              <p className="text-xs text-muted-foreground">
                {run.resumedAt && "Carried on after Leader restarted. "}
                You can close this and keep using Leader: the lookups go on in the background, the sidebar shows how far they’ve got, and
                they carry on if Leader restarts.
              </p>
            )}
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
                  {s.pendingLinkedin > 0 && (
                    <Button variant={tried ? "default" : "outline"} onClick={() => void start({ only: "linkedin" })}>
                      Enrich {n(s.pendingLinkedin)} with LinkedIn · about {dollars(Math.round(Math.max(10_000, estimateMicro(s, true))))}
                    </Button>
                  )}
                  {s.pendingEmail > 0 && !confirmEmail && (
                    <Button variant="outline" onClick={() => (s.pendingLinkedin > 0 ? void start({}) : setConfirmEmail(true))}>
                      {s.pendingLinkedin > 0
                        ? `Enrich all ${n(s.pending)} people · about ${dollars(Math.round(estimate))}`
                        : `Enrich ${n(s.pendingEmail)} by email · about ${dollars(Math.round(emailCost))}`}
                    </Button>
                  )}
                </div>
                {confirmEmail && (
                  <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
                    <p>
                      These {n(s.pendingEmail)} people have no LinkedIn, so they’d be looked up by email: about{" "}
                      {dollars(Math.round(emailCost))} in all
                      {s.avgCostMicroEmail !== null && `, ${dollars(Math.round(s.avgCostMicroEmail))} a lookup`}
                      {pct(s.foundRateEmail) !== null && `, and so far only ${pct(s.foundRateEmail)} of email lookups found someone`}
                      {pct(s.foundRateLinkedin) !== null && ` (${pct(s.foundRateLinkedin)} by LinkedIn)`}. Misses are charged too.
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void start({})}>
                        Look them up
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmEmail(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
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

        {s && s.inRecycleBin > 0 && (
          <p className="text-xs text-muted-foreground">
            {n(s.inRecycleBin)} {s.inRecycleBin === 1 ? "person’s results are" : "people’s results are"} in the{" "}
            <a href={href("/recycle-bin")} className="underline" onClick={() => setOpen(false)}>
              recycle bin
            </a>
            . Runs skip them so you don’t pay twice; restore them from there, or delete them for good there to look them up again.
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Tag someone “{OPT_OUT_TAG}” to keep them out. Once someone is found, their current job title and employer are what Leader shows and groups by
          everywhere; what they typed at registration is kept in their profile.
        </p>

        {s && s.found + s.missing + s.errors > 0 && (
          <DialogFooter className="sm:justify-start">
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => void moveAllToBin()} disabled={running || busy}>
              <Trash2Icon />
              Move all enriched data to the recycle bin
            </Button>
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
