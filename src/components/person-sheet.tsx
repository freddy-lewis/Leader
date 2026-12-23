import { useState } from "react"
import { toast } from "react-toastify"
import { BriefcaseIcon, Building2Icon, CalendarCheckIcon, DatabaseIcon, LinkIcon, MailIcon, TicketIcon, Trash2Icon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent } from "@/components/ui/card"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { capitalize, cn } from "@/lib/utils"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { ROLE_GROUP_ORDER, SENIORITY_ORDER, eventCount, type Person, type Registration } from "@/lib/people"
import { InfoTip } from "@/components/info-tip"
import { PersonEngagement } from "@/components/person-engagement"
import { PersonIntros } from "@/components/warm-intros"
import { PersonPrivacy } from "@/components/person-privacy"
import { PersonLabels } from "@/components/person-labels"
import { PersonEnrichment } from "@/components/person-enrichment"
import { PersonPipeline } from "@/components/pipeline-fields"
import { ROLE_INFO, SENIORITY_INFO, type FeatureInfo } from "@/lib/feature-info"
import { personTopics } from "@/lib/topics"

const fmt = (date: string) =>
  parseDate(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })

export function PersonSheet({
  person,
  events,
  people,
  onOpenChange,
  onRemove,
  onSetSeniority,
  onSetRoleGroup,
  onUpdated,
  onForgotten,
  tagSuggestions,
}: {
  person: Person | null
  events: LeaderEvent[]
  /** Everyone, for "Who can introduce you". The section is hidden when omitted. */
  people?: Person[] | null
  onOpenChange: (open: boolean) => void
  /** Move the person to the recycle bin. The button is hidden when this is omitted. */
  onRemove?: (p: Person) => Promise<void>
  /** Set this person's seniority by hand (null = back to automatic). Read-only when omitted. */
  onSetSeniority?: (p: Person, seniority: string | null) => Promise<void>
  /** Set this person's role by hand (null = back to automatic). Read-only when omitted. */
  onSetRoleGroup?: (p: Person, roleGroup: string | null) => Promise<void>
  /** Called with the saved person after their tags or note change. */
  onUpdated?: (p: Person) => void
  /** Called after the person is forgotten for good; without it the page reloads. */
  onForgotten?: (p: Person) => void
  /** Tags already in use, offered while typing. */
  tagSuggestions?: string[]
}) {
  return (
    // A side panel, not a pop-up: the page behind stays visible and usable, clicking
    // another row switches person, and it closes with its X or Escape.
    <Sheet open={!!person} onOpenChange={onOpenChange} modal={false}>
      <SheetContent showOverlay={false} onInteractOutside={(e) => e.preventDefault()} className="w-full overflow-y-auto shadow-2xl data-[side=right]:sm:max-w-[34rem]">
        {person && (
          <PersonDetail key={person.id} person={person} events={events} people={people} onRemove={onRemove} onSetSeniority={onSetSeniority} onSetRoleGroup={onSetRoleGroup} onUpdated={onUpdated} onForgotten={onForgotten} tagSuggestions={tagSuggestions} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PersonDetail({
  person: p,
  events,
  people,
  onRemove,
  onSetSeniority,
  onSetRoleGroup,
  onUpdated,
  onForgotten,
  tagSuggestions,
}: {
  person: Person
  events: LeaderEvent[]
  people?: Person[] | null
  onRemove?: (p: Person) => Promise<void>
  onSetSeniority?: (p: Person, seniority: string | null) => Promise<void>
  onSetRoleGroup?: (p: Person, roleGroup: string | null) => Promise<void>
  onUpdated?: (p: Person) => void
  onForgotten?: (p: Person) => void
  tagSuggestions?: string[]
}) {
  const [removing, setRemoving] = useState(false)
  const dated = p.registrations.filter((r) => r.eventDate)
  const total = eventCount(p)
  const passes = p.registrations.reduce((n, r) => n + r.passes, 0)
  const topics = personTopics(p, new Map(events.map((e) => [e.id, e])))

  return (
    <>
      <SheetHeader className="pb-0">
        <SheetTitle className="pr-8 text-lg">{p.name || "No name"}</SheetTitle>
        <SheetDescription className="flex flex-col gap-1">
          {(p.role || p.organisation) && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {!onSetRoleGroup && p.roleGroup && p.roleGroup !== "Unclear" && (
                <Badge
                  variant="secondary"
                  className="font-normal"
                  title={p.roleGroupFromEnrichment ? "Grouped from their current job title" : "Grouped from their job title"}
                >
                  {p.roleGroup}
                </Badge>
              )}
              {!onSetSeniority && p.seniority && p.seniority !== "Unclear" && (
                <Badge
                  variant="secondary"
                  className="font-normal"
                  title={p.seniorityFromEnrichment ? "Grouped from their current job title" : "Grouped from their registration answers"}
                >
                  {p.seniority}
                </Badge>
              )}
              {p.role && (
                <span className="flex items-center gap-1">
                  <BriefcaseIcon className="size-3.5" />
                  {p.role}
                </span>
              )}
              {p.organisation && (
                <span className="flex items-center gap-1">
                  <Building2Icon className="size-3.5" />
                  {p.organisation}
                </span>
              )}
            </span>
          )}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-5 px-4 pb-6">
        <div className="flex flex-col gap-1.5 text-sm">
          {p.emails.map((e) => (
            <a key={e} href={`mailto:${e}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
              <MailIcon className="size-3.5 shrink-0" />
              <span className="truncate">{e}</span>
            </a>
          ))}
          {p.linkedin && (
            <a
              href={p.linkedin}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-primary hover:underline"
            >
              <LinkIcon className="size-3.5 shrink-0" />
              <span className="truncate">{p.linkedin.replace(/^https?:\/\/(www\.)?/, "")}</span>
            </a>
          )}
        </div>

        {(onSetRoleGroup || onSetSeniority) && (
          <div className="flex flex-col gap-2">
            {onSetRoleGroup && (
              <GroupField
                label="Role"
                info={ROLE_INFO}
                value={p.roleGroup}
                manual={p.roleGroupManual}
                fromCurrentJob={p.roleGroupFromEnrichment}
                options={ROLE_GROUP_ORDER}
                onSet={(v) => onSetRoleGroup(p, v)}
              />
            )}
            {onSetSeniority && (
              <GroupField
                label="Seniority"
                info={SENIORITY_INFO}
                value={p.seniority}
                manual={p.seniorityManual}
                fromCurrentJob={p.seniorityFromEnrichment}
                options={SENIORITY_ORDER}
                onSet={(v) => onSetSeniority(p, v)}
              />
            )}
          </div>
        )}

        <PersonLabels person={p} suggestions={tagSuggestions} onUpdated={onUpdated} />

        <PersonPipeline key={`pipeline-${p.id}`} person={p} onUpdated={onUpdated} />

        {people && <PersonIntros person={p} people={people} events={events} />}

        <PersonEnrichment person={p} onUpdated={onUpdated} />

        <div className="grid grid-cols-3 gap-2">
          <Stat icon={CalendarCheckIcon} label={total === 1 ? "Event" : "Events"} value={total} />
          <Stat icon={TicketIcon} label={passes === 1 ? "Pass" : "Passes"} value={passes} />
          <Stat
            label="First event"
            text={dated[0]?.eventDate ? parseDate(dated[0].eventDate).getFullYear().toString() : "—"}
          />
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Interests</h3>
          {topics.length ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Topics of the events they registered for">
              {topics.map((t) => (
                <li key={t.topic}>
                  <Badge variant="outline" className="gap-1.5 font-normal">
                    {t.topic}
                    <span className="text-muted-foreground tabular-nums" title={`${t.events} of their events covered this`}>
                      {t.events}
                    </span>
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None of their events have topics yet.</p>
          )}
          {p.engines.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <DatabaseIcon className="size-3.5" />
              Works with {p.engines.join(", ")}
            </p>
          )}
        </section>

        <PersonEngagement person={p} events={events} />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Event timeline</h3>
          <Timeline person={p} events={events} />
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Registrations</h3>
          <ol className="flex flex-col divide-y rounded-lg border">
            {[...p.registrations].reverse().map((r) => (
              <li key={r.listId} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{r.eventName ?? r.fileName}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.eventDate ? fmt(r.eventDate) : r.eventId ? "No date" : "Not linked to an event"}
                    {r.source && ` · via ${r.source}`}
                    {r.referredByName && ` · invited by ${r.referredByName}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {r.passes > 1 && (
                    <Badge variant="outline" className="font-normal">
                      {r.passes} passes
                    </Badge>
                  )}
                  <StatusBadge status={r.status} />
                </div>
              </li>
            ))}
          </ol>
        </section>

        <PersonPrivacy person={p} onUpdated={onUpdated} onForgotten={onForgotten} />

        {onRemove && (
          <section className="flex flex-col gap-2 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Removed people go to the recycle bin with all their details, and can be restored.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                disabled={removing}
                onClick={async () => {
                  setRemoving(true)
                  try {
                    await onRemove(p)
                  } catch (err) {
                    toast.error(`Couldn’t move ${p.name || "this person"} to the recycle bin: ${(err as Error).message}`)
                    setRemoving(false)
                  }
                }}
              >
                <Trash2Icon />
                {removing ? "Moving…" : "Move to recycle bin"}
              </Button>
            </div>
          </section>
        )}
      </div>
    </>
  )
}

function StatusBadge({ status }: { status: string }) {
  const waitlisted = status.startsWith("waitlist")
  return (
    <Badge
      variant="secondary"
      className={cn("font-normal", waitlisted && "bg-amber-500/15 text-amber-700 dark:text-amber-400")}
    >
      {capitalize(status)}
    </Badge>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
  text,
}: {
  icon?: React.ComponentType<{ className?: string }>
  label: string
  value?: number
  text?: string
}) {
  return (
    <Card size="sm" className="gap-0 py-2.5">
      <CardContent className="px-3">
        <div className="text-xl font-semibold tabular-nums">{text ?? value?.toLocaleString()}</div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          {Icon && <Icon className="size-3" />}
          {label}
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Every dated event on one time axis. Events this person registered for are
 * filled; the rest are hollow, so gaps and streaks are visible at a glance.
 * Undated registrations (e.g. "Miscellaneous events") sit in a slot on the left.
 */
function Timeline({ person, events }: { person: Person; events: LeaderEvent[] }) {
  const [hover, setHover] = useState<{ x: number; event: LeaderEvent | null; reg: Registration | null } | null>(null)

  const dated = events.filter((e) => e.date).sort((a, b) => a.date!.localeCompare(b.date!))
  const regByEvent = new Map(person.registrations.filter((r) => r.eventId).map((r) => [r.eventId!, r]))
  const undatedRegs = person.registrations.filter((r) => !r.eventDate)

  if (!dated.length) return <p className="text-sm text-muted-foreground">No dated events yet.</p>

  const t0 = parseDate(dated[0].date!).getTime()
  const t1 = parseDate(dated[dated.length - 1].date!).getTime()
  // Leave room on the left for the undated slot.
  const left = undatedRegs.length ? 14 : 3
  const xOf = (date: string) => left + (t1 === t0 ? 50 : ((parseDate(date).getTime() - t0) / (t1 - t0)) * (97 - left))

  // Year labels at Jan 1 (the first year at the axis start); skip any that would collide.
  const years: { y: number; x: number }[] = []
  for (let y = new Date(t0).getFullYear(); y <= new Date(t1).getFullYear(); y++) {
    const jan1 = `${y}-01-01`
    const x = jan1 < dated[0].date! ? left : xOf(jan1)
    const prev = years[years.length - 1]
    if (prev && x - prev.x < 8) years[years.length - 1] = { y, x } // keep the later, more useful label
    else years.push({ y, x })
  }

  return (
    <div className="rounded-lg border p-3">
      <div className="relative h-16" onMouseLeave={() => setHover(null)}>
        {/* axis */}
        <div className="absolute top-7 right-[3%] h-px bg-border" style={{ left: `${left}%` }} />

        {undatedRegs.length > 0 && (
          <button
            type="button"
            className="absolute top-7 size-3 -translate-x-1/2 -translate-y-1/2 cursor-default rounded-full bg-chart-1 ring-2 ring-card"
            style={{ left: "5%" }}
            onMouseEnter={() => setHover({ x: 5, event: null, reg: undatedRegs[0] })}
            onFocus={() => setHover({ x: 5, event: null, reg: undatedRegs[0] })}
            aria-label={`${undatedRegs[0].eventName ?? undatedRegs[0].fileName}, undated, registered`}
          />
        )}

        {dated.map((e) => {
          const reg = regByEvent.get(e.id)
          const x = xOf(e.date!)
          return (
            <button
              key={e.id}
              type="button"
              className={cn(
                "absolute top-7 -translate-x-1/2 -translate-y-1/2 cursor-default rounded-full ring-2 ring-card",
                reg ? "z-10 size-3 bg-chart-1" : "size-2 border border-muted-foreground/50 bg-card",
              )}
              style={{ left: `${x}%` }}
              onMouseEnter={() => setHover({ x, event: e, reg: reg ?? null })}
              onFocus={() => setHover({ x, event: e, reg: reg ?? null })}
              aria-label={`${e.name}, ${fmt(e.date!)}, ${reg ? reg.status : "not registered"}`}
            />
          )
        })}

        {/* year labels */}
        {years.map(({ y, x }) => (
          <span key={y} className="absolute top-11 -translate-x-1/2 text-[11px] text-muted-foreground tabular-nums" style={{ left: `${x}%` }}>
            {y}
          </span>
        ))}
        {undatedRegs.length > 0 && (
          <span className="absolute top-11 -translate-x-1/2 text-[11px] text-muted-foreground" style={{ left: "5%" }}>
            Undated
          </span>
        )}

        {hover && (
          <div
            role="tooltip"
            className="pointer-events-none absolute bottom-11 z-20 w-max max-w-60 -translate-x-1/2 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: `${Math.min(Math.max(hover.x, 18), 82)}%` }}
          >
            <div className="font-medium">{hover.event?.name ?? hover.reg?.eventName ?? hover.reg?.fileName}</div>
            <div className="text-muted-foreground">
              {hover.event?.date ? fmt(hover.event.date) : "No date"} ·{" "}
              {hover.reg ? `${capitalize(hover.reg.status)}${hover.reg.passes > 1 ? `, ${hover.reg.passes} passes` : ""}` : "Not registered"}
            </div>
          </div>
        )}
      </div>
      <div className="mt-1 flex items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-chart-1" /> Registered
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full border border-muted-foreground/50" /> Other events
        </span>
      </div>
    </div>
  )
}

const AUTO = "__auto"

/** A Jev group (role or seniority) with a dropdown to set it by hand for this person only. */
function GroupField({
  label,
  info,
  value,
  manual,
  fromCurrentJob,
  options,
  onSet,
}: {
  label: string
  info: FeatureInfo
  value: string | null
  manual: boolean
  fromCurrentJob?: boolean
  options: string[]
  onSet: (v: string | null) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="flex w-20 items-center gap-1 text-muted-foreground">
        {label}
        <InfoTip title={info.title}>{info.body}</InfoTip>
      </span>
      <Select
        value={manual ? (value ?? AUTO) : AUTO}
        disabled={saving}
        onValueChange={async (v) => {
          setSaving(true)
          try {
            await onSet(v === AUTO ? null : v)
          } catch (err) {
            toast.error(`Couldn’t change the ${label.toLowerCase()}: ${(err as Error).message}`)
          } finally {
            setSaving(false)
          }
        }}
      >
        <SelectTrigger size="sm" className="min-w-52" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>{manual ? "Automatic" : `${value ?? "Not specified"} (automatic)`}</SelectItem>
          {options.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {manual && <span className="text-xs text-muted-foreground">Set by hand for this person</span>}
      {!manual && fromCurrentJob && <span className="text-xs text-muted-foreground">From their current job title</span>}
    </div>
  )
}
