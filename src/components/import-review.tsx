import { ArrowRightIcon, LinkIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"

export interface ReviewCandidate {
  id: string
  name: string
  emails: string[]
  linkedin: string
  organisation: string
  role: string
  events: number
  lastEvent: string | null
}

export interface ImportPreview {
  rows: number
  people: number
  matched: number
  /** People in this file who join records that were separate until now. */
  merging: number
  new: number
  /** Rows for people in the recycle bin (skipped). */
  removed: number
  possible: {
    key: string
    incoming: { name: string; email: string; linkedin: string; organisation: string; role: string }
    candidates: ReviewCandidate[]
  }[]
  changes: { personId: string; name: string; field: "organisation" | "role"; current: string; incoming: string }[]
}

/** Decisions made in the review, sent with the import. */
export interface ReviewDecisions {
  /** Possible duplicate key → id of the person they are, or absent for "different people". */
  merges: Map<string, string>
  /** `${personId}:${field}` of changes to ignore (keep the current value). */
  keep: Set<string>
}

export const changeId = (c: ImportPreview["changes"][number]) => `${c.personId}:${c.field}`

/** Request body for the decisions: merges, kept details, and accepted ones (which clear an earlier keep). */
export function reviewBody(preview: ImportPreview, d: ReviewDecisions) {
  return {
    merges: [...d.merges].map(([key, personId]) => ({ key, personId })),
    keep: preview.changes.filter((c) => d.keep.has(changeId(c))).map((c) => ({ personId: c.personId, field: c.field })),
    accept: preview.changes.filter((c) => !d.keep.has(changeId(c))).map((c) => ({ personId: c.personId, field: c.field })),
  }
}

const FIELD_LABEL = { organisation: "Organisation", role: "Job title" }

/**
 * Before a guest list is saved: how it matches the master list, possible
 * duplicates to confirm, and changed organisations / job titles to verify.
 */
export function ImportReview({
  preview,
  decisions,
  onChange,
}: {
  preview: ImportPreview
  decisions: ReviewDecisions
  onChange: (next: ReviewDecisions) => void
}) {
  const { possible, changes } = preview
  const setMerge = (key: string, personId: string | null) => {
    const merges = new Map(decisions.merges)
    if (personId) merges.set(key, personId)
    else merges.delete(key)
    onChange({ ...decisions, merges })
  }
  const setKeep = (ids: string[], keep: boolean) => {
    const next = new Set(decisions.keep)
    for (const id of ids) {
      if (keep) next.add(id)
      else next.delete(id)
    }
    onChange({ ...decisions, keep: next })
  }

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="People in this file" value={preview.people} />
        <Stat label="Already on your list" value={preview.matched} />
        <Stat label="New" value={preview.new} />
        <Stat label="To check" value={possible.length + changes.length} highlight={possible.length + changes.length > 0} />
      </dl>
      {(preview.merging > 0 || preview.removed > 0 || preview.people < preview.rows) && (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {preview.people < preview.rows && (
            <li>
              {preview.rows.toLocaleString()} rows make {preview.people.toLocaleString()} people: extra passes, repeated rows and
              invited or declined guests aren’t counted as separate people.
            </li>
          )}
          {preview.merging > 0 && (
            <li>
              {preview.merging} {preview.merging === 1 ? "person links records" : "people link records"} that were separate (e.g. a
              work and a personal email), so they’ll be merged.
            </li>
          )}
          {preview.removed > 0 && (
            <li>
              {preview.removed} {preview.removed === 1 ? "row is" : "rows are"} for people in the recycle bin, and will stay out of
              People.
            </li>
          )}
        </ul>
      )}

      {possible.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="review-possible">
          <div>
            <h3 id="review-possible" className="font-medium">
              Possible duplicates <Badge variant="secondary">{possible.length}</Badge>
            </h3>
            <p className="text-sm text-muted-foreground">
              Same name as someone on your list, but a different email or LinkedIn. Choose <em>Same person</em> to merge them, so
              their events count together.
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {possible.map((d) => {
              const chosen = decisions.merges.get(d.key) ?? null
              return (
                <li key={d.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-muted-foreground">In this file</div>
                    <PersonLines
                      name={d.incoming.name}
                      emails={[d.incoming.email].filter(Boolean)}
                      linkedin={d.incoming.linkedin}
                      detail={[d.incoming.role, d.incoming.organisation].filter(Boolean).join(" · ")}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="text-xs font-medium text-muted-foreground">On your list</div>
                    {d.candidates.map((c) => (
                      <div
                        key={c.id}
                        className={cn("flex items-start gap-2 rounded-md p-1.5", chosen === c.id && "bg-primary/8 ring-1 ring-primary/30")}
                      >
                        <div className="min-w-0 flex-1">
                          <PersonLines
                            name={c.name}
                            emails={c.emails}
                            linkedin={c.linkedin}
                            detail={[c.role, c.organisation].filter(Boolean).join(" · ")}
                          />
                          <div className="text-xs text-muted-foreground">
                            {c.events} {c.events === 1 ? "event" : "events"}
                            {c.lastEvent ? `, last: ${c.lastEvent}` : ""}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={chosen === c.id ? "default" : "outline"}
                          aria-pressed={chosen === c.id}
                          onClick={() => setMerge(d.key, chosen === c.id ? null : c.id)}
                        >
                          Same person
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant={chosen === null ? "secondary" : "ghost"}
                      aria-pressed={chosen === null}
                      className="self-end"
                      onClick={() => setMerge(d.key, null)}
                    >
                      {d.candidates.length === 1 ? "Different people" : "None of these"}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {changes.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="review-changes">
          <div className="flex flex-wrap items-end gap-2">
            <div className="mr-auto">
              <h3 id="review-changes" className="font-medium">
                Changed details <Badge variant="secondary">{changes.length}</Badge>
              </h3>
              <p className="text-sm text-muted-foreground">
                New answers from this event replace what’s on your list. Keep the current value if the new one looks wrong.
              </p>
            </div>
            {changes.length > 1 && (
              <div className="flex gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => setKeep(changes.map(changeId), false)}>
                  Use all new
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setKeep(changes.map(changeId), true)}>
                  Keep all current
                </Button>
              </div>
            )}
          </div>
          <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border">
            {changes.map((c) => {
              const keep = decisions.keep.has(changeId(c))
              return (
                <li key={changeId(c)} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-60">
                    <div className="truncate font-medium">
                      {c.name} <span className="font-normal text-muted-foreground">· {FIELD_LABEL[c.field]}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className={cn(!keep && "text-muted-foreground line-through")}>{c.current}</span>
                      <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className={cn(keep ? "text-muted-foreground line-through" : "font-medium")}>{c.incoming}</span>
                    </div>
                  </div>
                  <ToggleGroup
                    type="single"
                    size="sm"
                    variant="outline"
                    value={keep ? "keep" : "new"}
                    onValueChange={(v) => v && setKeep([changeId(c)], v === "keep")}
                    aria-label={`${FIELD_LABEL[c.field]} for ${c.name}`}
                  >
                    <ToggleGroupItem value="new">Use new</ToggleGroupItem>
                    <ToggleGroupItem value="keep">Keep current</ToggleGroupItem>
                  </ToggleGroup>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {possible.length === 0 && changes.length === 0 && (
        <p className="text-sm text-muted-foreground">Nothing to check: no possible duplicates, and nobody’s details change.</p>
      )}
    </div>
  )
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2", highlight && "border-amber-500/40 bg-amber-500/5")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value.toLocaleString()}</dd>
    </div>
  )
}

function PersonLines({ name, emails, linkedin, detail }: { name: string; emails: string[]; linkedin: string; detail: string }) {
  return (
    <div className="min-w-0 text-sm">
      <div className="truncate font-medium">{name || <span className="text-muted-foreground italic">No name</span>}</div>
      {detail && <div className="truncate text-muted-foreground">{detail}</div>}
      {emails.map((e) => (
        <div key={e} className="truncate text-xs text-muted-foreground">
          {e}
        </div>
      ))}
      {linkedin && (
        <a
          href={linkedin}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          <LinkIcon className="size-3" />
          LinkedIn
        </a>
      )}
    </div>
  )
}
