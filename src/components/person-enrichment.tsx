import { useState } from "react"
import { toast } from "react-toastify"
import { BriefcaseBusinessIcon, MapPinIcon, RefreshCwIcon, SparklesIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import type { EnrichmentStatus } from "@/lib/enrichment"
import { OPT_OUT_TAG } from "@/lib/enrichment"
import type { Person } from "@/lib/people"

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
const differs = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() !== b.trim().toLowerCase()

/** Wait for the enrichment run to finish (one person takes a second or two). */
async function waitForRun() {
  for (let i = 0; i < 60; i++) {
    const s = await api<EnrichmentStatus>("GET", "/enrichment")
    if (!s.run?.running) return s
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error("The lookup is taking too long. Check back in a minute.")
}

/**
 * "Current job" in the person sheet: what a people-data lookup says they do now,
 * kept apart from what they typed at registration, with Look up / Refresh / Remove.
 */
export function PersonEnrichment({ person, onUpdated }: { person: Person; onUpdated?: (p: Person) => void }) {
  const [busy, setBusy] = useState<"lookup" | "remove" | null>(null)
  const e = person.enrichment
  const optedOut = person.tags.some((t) => t.toLowerCase() === OPT_OUT_TAG)

  async function lookUp() {
    setBusy("lookup")
    try {
      await api("POST", "/enrichment/run", { ids: [person.id] })
      const s = await waitForRun()
      if (s.run?.stopped) throw new Error(s.run.stopped)
      const updated = await api<Person>("GET", `/people/${person.id}`)
      onUpdated?.(updated)
      const r = updated.enrichment
      if (r?.state === "found") toast.success("Current job found")
      else if (r?.state === "missing") toast.info("No profile found for them")
      else toast.error(`Lookup failed${s.run?.lastError ? `: ${s.run.lastError}` : ""}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    setBusy("remove")
    try {
      await api("DELETE", `/enrichment/${person.id}`)
      onUpdated?.(await api<Person>("GET", `/people/${person.id}`))
      toast.success("Moved their current job to the recycle bin")
    } catch (err) {
      toast.error(`Couldn’t remove it: ${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  const lookUpButton = (label: string) => (
    <Button variant="outline" size="sm" disabled={busy !== null || optedOut} onClick={() => void lookUp()}>
      {e ? <RefreshCwIcon className={busy === "lookup" ? "animate-spin" : undefined} /> : <SparklesIcon />}
      {busy === "lookup" ? "Looking up…" : label}
    </Button>
  )

  return (
    <section className="flex flex-col gap-2" aria-label="Current job">
      <h3 className="text-sm font-medium">Current job</h3>
      {e?.state === "found" ? (
        <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3 text-sm">
          {(e.title || e.company) && (
            <p className="flex items-start gap-1.5 font-medium">
              <BriefcaseBusinessIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span>{[e.title, e.company].filter(Boolean).join(" at ")}</span>
            </p>
          )}
          {e.location && (
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <MapPinIcon className="size-3.5" />
              {e.location}
            </p>
          )}
          {e.seniority && <p className="text-muted-foreground">Seniority: {e.seniority}</p>}
          {(differs(e.company, person.registeredOrganisation) || differs(e.title, person.registeredRole)) && (
            <p className="text-xs text-muted-foreground">
              At registration: {[person.registeredRole, person.registeredOrganisation].filter(Boolean).join(" at ") || "not given"}
            </p>
          )}
          {optedOut && (
            <p className="text-xs text-muted-foreground">
              They’re tagged “{OPT_OUT_TAG}”, so they won’t be looked up again. Remove moves what was found to the recycle bin.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Looked up {day(e.enrichedAt)}
            {e.provider ? ` (${e.provider})` : ""}. From public profile data, not their registration.
          </p>
          <div className="flex gap-2 pt-1">
            {lookUpButton("Refresh")}
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => void remove()}>
              <Trash2Icon />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {optedOut
              ? `Not looked up: they’re tagged “${OPT_OUT_TAG}”.`
              : e?.state === "missing"
                ? `No profile found (${day(e.enrichedAt)}).`
                : e?.state === "error"
                  ? `The lookup failed (${day(e.enrichedAt)}).`
                  : "Not looked up yet."}
          </span>
          {!optedOut && lookUpButton(e ? "Try again" : "Look up")}
        </div>
      )}
    </section>
  )
}
