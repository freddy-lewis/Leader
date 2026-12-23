import { useEffect, useMemo, useState } from "react"
import { toast } from "react-toastify"
import { CircleCheckIcon, DownloadIcon, ExternalLinkIcon, MailIcon, ScanLineIcon, UserCheckIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { PersonSheet } from "@/components/person-sheet"
import { AddToPipeline, StageBadge } from "@/components/pipeline-fields"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { formatEventDate, parseDate, todayISO, type LeaderEvent } from "@/lib/events"
import { PLAYBOOK_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { useAccountPipeline, useTeam } from "@/lib/pipeline"
import {
  attendeesByTier,
  briefing,
  FOLLOW_TEMPLATES,
  FOLLOW_TIERS,
  isWaitlisted,
  priorities,
  registrants,
  type FollowTier,
  type Registrant,
} from "@/lib/playbook"
import { approvalsHref, checkinHref, emailsHref, eventHref, orgHref, playbookHref } from "@/lib/router"
import { DECISION_MAKERS, scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { PageHeader } from "@/pages/events-page"
import { TierBadge } from "@/pages/leads-page"

type Phase = "before" | "during" | "after"
const NONE = "__none__"
const n = (x: number) => x.toLocaleString("en-GB")
const monthYear = (date: string) => parseDate(date).toLocaleDateString(undefined, { month: "short", year: "numeric" })

/** Dated events with a guest list, or today's and upcoming ones: upcoming first (soonest first), then past (newest first). */
function choosable(events: LeaderEvent[]) {
  const today = todayISO()
  const dated = events.filter((e) => e.date && (e.registrantCount > 0 || e.date >= today))
  return [
    ...dated.filter((e) => e.date! >= today).sort((a, b) => a.date!.localeCompare(b.date!)),
    ...dated.filter((e) => e.date! < today).sort((a, b) => b.date!.localeCompare(a.date!)),
  ]
}

const phaseOf = (e: LeaderEvent): Phase => {
  const today = todayISO()
  return !e.date || e.date > today ? "before" : e.date === today ? "during" : "after"
}

/**
 * The event playbook: before (a briefing for sales on who's coming), during (who to meet,
 * as they check in) and after (follow-ups by tier, and Hot attendees into the pipeline).
 */
export function PlaybookPage({ events, eventId, loading }: { events: LeaderEvent[]; eventId: string | null; loading: boolean }) {
  const options = useMemo(() => choosable(events), [events])
  const event = eventId ? events.find((e) => e.id === eventId) : options[0]
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { icp } = useIcp()
  const { accounts: pipeline, update: updateAccount } = useAccountPipeline()
  const { team } = useTeam()
  const [picked, setPhase] = useState<Phase | null>(null)
  const phase = picked ?? (event ? phaseOf(event) : "before")
  const [selected, setSelected] = useState<Person | null>(null)

  const scored = useMemo(() => {
    if (!all || !icp) return null
    const leads = scoreLeads(all, events, icp)
    return { leads, accounts: scoreAccounts(leads) }
  }, [all, events, icp])
  const regs = useMemo(() => (scored && event ? registrants(scored.leads, event.id) : null), [scored, event])
  const matters = useMemo(() => (scored && pipeline ? priorities(scored.leads, scored.accounts, pipeline) : null), [scored, pipeline])

  async function reload() {
    setPeopleState(await api<Person[]>("GET", "/people"))
  }
  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected((cur) => (cur ? p : cur))
  }

  const picker = options.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={event?.id} onValueChange={(id) => (window.location.hash = playbookHref(id))}>
        <SelectTrigger className="w-80 max-w-full" aria-label="Event">
          <SelectValue placeholder="Choose an event" />
        </SelectTrigger>
        <SelectContent>
          {options.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              <span className="truncate">{e.name}</span>
              <span className="text-muted-foreground">{monthYear(e.date!)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {event && (
        <Button variant="ghost" size="sm" asChild>
          <a href={eventHref(event.id)}>
            <ExternalLinkIcon />
            Event page
          </a>
        </Button>
      )}
    </div>
  )
  const description = "What sales needs before, during and after an event: who’s coming, who to meet, and how to follow up."

  if (!event)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Event playbook" info={PLAYBOOK_INFO} description={description} action={picker} />
        <p className="text-sm text-muted-foreground">{loading ? "Loading…" : eventId ? "Event not found." : "No dated event yet."}</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Event playbook" info={PLAYBOOK_INFO} description={`${description} ${formatEventDate(event)}.`} action={picker} />
      <PersonSheet
        person={selected}
        events={events}
        people={all}
        onOpenChange={(o) => !o && setSelected(null)}
        onSetSeniority={async (p, seniority) => update(await api<Person>("PATCH", `/people/${p.id}`, { seniority }))}
        onSetRoleGroup={async (p, roleGroup) => update(await api<Person>("PATCH", `/people/${p.id}`, { roleGroup }))}
        onUpdated={update}
        tagSuggestions={allTags(all ?? [])}
      />

      <ToggleGroup type="single" variant="outline" size="sm" value={phase} onValueChange={(v) => v && setPhase(v as Phase)} className="self-start">
        <ToggleGroupItem value="before">Before: briefing</ToggleGroupItem>
        <ToggleGroupItem value="during">During: who to meet</ToggleGroupItem>
        <ToggleGroupItem value="after">After: follow-ups</ToggleGroupItem>
      </ToggleGroup>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : !regs || !scored || !pipeline || !matters ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !regs.length ? (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          Nobody is registered for this event in Leader yet. Upload its guest list on the Guest list page, and the playbook fills in.
        </p>
      ) : phase === "before" ? (
        <Before
          event={event}
          regs={regs}
          accounts={scored.accounts}
          pipeline={pipeline}
          team={team}
          onOwner={(company, owner) => updateAccount(company, pipeline.get(company.toLowerCase()) ? { owner } : { stage: "toContact", owner })}
          onOpen={setSelected}
        />
      ) : phase === "during" ? (
        <During event={event} regs={regs} matters={matters} onOpen={setSelected} />
      ) : (
        <After event={event} regs={regs} onOpen={setSelected} onChanged={reload} />
      )}
    </div>
  )
}

function PersonLine({ r, onOpen, extra, tier = true }: { r: Registrant; onOpen: (p: Person) => void; extra?: React.ReactNode; tier?: boolean }) {
  const p = r.lead.person
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <button type="button" className="font-medium hover:text-primary" onClick={() => onOpen(p)}>
        {p.name || "No name"}
      </button>
      <span className="text-xs text-muted-foreground">{[p.role, p.seniority].filter(Boolean).join(" · ")}</span>
      {tier && <TierBadge tier={r.lead.tier} />}
      {isWaitlisted(r.status) && (
        <Badge variant="outline" className="font-normal text-amber-700 dark:text-amber-400">
          Waitlisted
        </Badge>
      )}
      {r.checkedIn && (
        <Badge variant="outline" className="font-normal text-emerald-700 dark:text-emerald-400">
          Here
        </Badge>
      )}
      {p.pipeline && <StageBadge stage={p.pipeline.stage} />}
      {extra}
    </li>
  )
}

// ---------- Before ----------

function Before({
  event,
  regs,
  accounts,
  pipeline,
  team,
  onOwner,
  onOpen,
}: {
  event: LeaderEvent
  regs: Registrant[]
  accounts: ReturnType<typeof scoreAccounts>
  pipeline: Map<string, import("@/lib/pipeline").AccountEntry>
  team: string[]
  onOwner: (company: string, owner: string) => Promise<void>
  onOpen: (p: Person) => void
}) {
  const brief = useMemo(() => briefing(regs, accounts, pipeline), [regs, accounts, pipeline])
  const waitlisted = regs.filter((r) => isWaitlisted(r.status))
  const hot = regs.filter((r) => r.lead.tier === "Hot")
  const hotWaitlisted = hot.filter((r) => isWaitlisted(r.status))
  const dms = regs.filter((r) => r.lead.person.seniority && DECISION_MAKERS.has(r.lead.person.seniority))
  const upcoming = !!event.date && event.date >= todayISO()

  function exportCsv() {
    downloadCsv(
      "leader-event-briefing.csv",
      toCSV(
        ["company", "account_tier", "owner", "name", "job_title", "seniority", "lead_tier", "score", "status", "uses", "linkedin", "pipeline_stage"],
        brief.flatMap((b) =>
          b.people.map((r) => {
            const p = r.lead.person
            return [
              b.company,
              b.account?.tier ?? "",
              b.pipeline?.owner ?? "",
              p.name,
              p.role,
              p.seniority ?? "",
              r.lead.tier,
              String(r.lead.score),
              isWaitlisted(r.status) ? "waitlisted" : r.status,
              p.engines.join("; "),
              p.linkedin,
              p.pipeline?.stage ?? "",
            ]
          }),
        ),
      ),
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" role="status">
          {n(regs.length)} registered{waitlisted.length ? ` (${n(waitlisted.length)} waitlisted)` : ""} · {n(hot.length)} Hot leads · {n(dms.length)}{" "}
          decision-makers · {n(brief.length)} {brief.length === 1 ? "company" : "companies"} worth a briefing
        </p>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!brief.length}>
          <DownloadIcon />
          Export briefing
        </Button>
      </div>

      {upcoming && hotWaitlisted.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">
              {n(hotWaitlisted.length)} Hot {hotWaitlisted.length === 1 ? "lead is" : "leads are"} waitlisted: approve them first
            </h2>
            <Button variant="outline" size="sm" asChild>
              <a href={approvalsHref(event.id)}>
                <UserCheckIcon />
                Smart approvals
              </a>
            </Button>
          </div>
          <ul className="flex flex-col gap-1">
            {hotWaitlisted.map((r) => (
              <PersonLine key={r.lead.person.id} r={r} onOpen={onOpen} extra={<span className="text-xs text-muted-foreground">{r.lead.person.organisation}</span>} />
            ))}
          </ul>
        </div>
      )}

      {brief.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Company</TableHead>
                <TableHead>Who’s coming</TableHead>
                <TableHead className="w-48">Who meets them</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {brief.map((b) => {
                const stack = [...new Set(b.people.flatMap((r) => r.lead.person.engines))].sort()
                return (
                  <TableRow key={b.company} className="hover:bg-transparent">
                    <TableCell className="max-w-56 align-top whitespace-normal">
                      <a href={orgHref(b.company)} className="font-medium hover:text-primary hover:underline">
                        {b.company}
                      </a>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {b.account && <TierBadge tier={b.account.tier} />}
                        {b.pipeline && <StageBadge stage={b.pipeline.stage} />}
                      </div>
                      {stack.length > 0 && <div className="mt-1 text-xs text-muted-foreground">Uses {stack.join(", ")}</div>}
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <ul className="flex flex-col gap-1 text-sm">
                        {b.people.map((r) => (
                          <PersonLine key={r.lead.person.id} r={r} onOpen={onOpen} />
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell className="align-top">
                      <Select
                        value={b.pipeline?.owner || NONE}
                        onValueChange={(v) => void onOwner(b.company, v === NONE ? "" : v).catch((err: Error) => toast.error(`Couldn’t save: ${err.message}`))}
                      >
                        <SelectTrigger size="sm" className="w-44" aria-label={`Who meets ${b.company}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Nobody yet</SelectItem>
                          {[...new Set([...team, ...(b.pipeline?.owner ? [b.pipeline.owner] : [])])].map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {!team.length && <p className="mt-1 text-xs text-muted-foreground">Add your team on Follow-ups.</p>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">No Hot or Warm accounts, Hot leads or pipeline companies are registered yet.</p>
      )}
    </div>
  )
}

// ---------- During ----------

function During({
  event,
  regs,
  matters,
  onOpen,
}: {
  event: LeaderEvent
  regs: Registrant[]
  matters: Map<string, import("@/lib/playbook").Priority>
  onOpen: (p: Person) => void
}) {
  const toMeet = regs.filter((r) => matters.has(r.lead.person.id) && (!isWaitlisted(r.status) || r.checkedIn))
  const here = toMeet.filter((r) => r.checkedIn)
  const ordered = [...here, ...toMeet.filter((r) => !r.checkedIn)]
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" role="status">
          {n(toMeet.length)} {toMeet.length === 1 ? "person" : "people"} to meet · {n(here.length)} here so far
        </p>
        <Button variant="outline" size="sm" asChild>
          <a href={checkinHref(event.id)}>
            <ScanLineIcon />
            Check-in
          </a>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Hot leads, people from Hot accounts, and anyone in the pipeline. The Check-in page flags them as they arrive, with who should say hello.
      </p>
      {ordered.length ? (
        <ul className="flex flex-col rounded-xl border bg-card">
          {ordered.map((r) => {
            const m = matters.get(r.lead.person.id)!
            return (
              <li key={r.lead.person.id} className="flex flex-wrap items-start justify-between gap-3 border-b px-3 py-2.5 text-sm last:border-b-0">
                <div className="min-w-0">
                  <ul>
                    <PersonLine r={r} onOpen={onOpen} extra={<span className="text-xs text-muted-foreground">{r.lead.person.organisation}</span>} />
                  </ul>
                  <p className="text-xs text-muted-foreground">{m.reasons.join(" · ")}</p>
                </div>
                <span className="shrink-0 text-xs">{m.owner ? `${m.owner} says hello` : <span className="text-muted-foreground">No owner</span>}</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nobody registered is a Hot lead, from a Hot account or in the pipeline.</p>
      )}
    </div>
  )
}

// ---------- After ----------

interface FollowStatus {
  sent: Record<FollowTier, number>
  people: string[]
}

function After({ event, regs, onOpen, onChanged }: { event: LeaderEvent; regs: Registrant[]; onOpen: (p: Person) => void; onChanged: () => Promise<void> }) {
  const groups = useMemo(() => attendeesByTier(regs), [regs])
  const [status, setStatus] = useState<FollowStatus | null>(null)
  const [drafts, setDrafts] = useState(FOLLOW_TEMPLATES)
  const [busy, setBusy] = useState<FollowTier | null>(null)
  const past = !!event.date && event.date <= todayISO()

  useEffect(() => {
    let cancelled = false
    api<FollowStatus>("GET", `/events/${event.id}/follow-ups`)
      .then((s) => !cancelled && setStatus(s))
      .catch(() => !cancelled && setStatus({ sent: { hot: 0, warm: 0, nurture: 0 }, people: [] }))
    return () => {
      cancelled = true
    }
  }, [event.id])

  const done = new Set(status?.people ?? [])
  const came = Object.values(groups).reduce((s, g) => s + g.length, 0)

  async function send(tier: FollowTier, ids: string[]) {
    setBusy(tier)
    try {
      const r = await api<FollowStatus & { recipients: number }>("POST", `/events/${event.id}/follow-ups`, { tier, ids, ...drafts[tier] })
      setStatus(r)
      toast.success(`Follow-up saved for ${n(r.recipients)} ${r.recipients === 1 ? "person" : "people"} (demo outbox)`)
    } catch (err) {
      toast.error(`Couldn’t send: ${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" role="status">
        {n(came)} had a place: {FOLLOW_TIERS.map((t) => `${n(groups[t.value].length)} ${t.label}`).join(" · ")}.{" "}
        <span className="text-muted-foreground">
          Emails go to the{" "}
          <a href={emailsHref(event.id)} className="text-primary hover:underline">
            demo outbox
          </a>{" "}
          and are never delivered. People marked Do not contact are left out.
        </span>
      </p>
      {!past && <p className="text-sm text-amber-700 dark:text-amber-400">This event hasn’t happened yet. Follow-ups are for after it.</p>}
      <div className="grid gap-4 xl:grid-cols-3">
        {FOLLOW_TIERS.map((t) => {
          const group = groups[t.value]
          const todo = group.filter((r) => r.lead.person.email && !done.has(r.lead.person.id))
          const noEmail = group.filter((r) => !r.lead.person.email).length
          const notInPipeline = group.filter((r) => !r.lead.person.pipeline).map((r) => r.lead.person.id)
          return (
            <section key={t.value} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div>
                <h2 className="flex items-center gap-2 font-medium">
                  <TierBadge tier={t.tier} /> {n(group.length)} {group.length === 1 ? "person" : "people"}
                </h2>
                <p className="text-xs text-muted-foreground">{t.hint}</p>
              </div>
              {group.length > 0 && (
                <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
                  {group.slice(0, 50).map((r) => (
                    <PersonLine
                      key={r.lead.person.id}
                      r={r}
                      onOpen={onOpen}
                      tier={false}
                      extra={done.has(r.lead.person.id) ? <CircleCheckIcon className="size-3.5 text-emerald-600" aria-label="Followed up" /> : null}
                    />
                  ))}
                  {group.length > 50 && <li className="text-xs text-muted-foreground">and {n(group.length - 50)} more</li>}
                </ul>
              )}
              {t.value === "hot" && group.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <AddToPipeline ids={notInPipeline} onDone={onChanged} />
                  {notInPipeline.length < group.length && <span>{n(group.length - notInPipeline.length)} already in it</span>}
                </div>
              )}
              <Input
                aria-label={`${t.label} subject`}
                value={drafts[t.value].subject}
                onChange={(e) => setDrafts({ ...drafts, [t.value]: { ...drafts[t.value], subject: e.target.value } })}
              />
              <Textarea
                aria-label={`${t.label} email`}
                rows={7}
                value={drafts[t.value].body}
                onChange={(e) => setDrafts({ ...drafts, [t.value]: { ...drafts[t.value], body: e.target.value } })}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {status?.sent[t.value] ? `${n(status.sent[t.value])} sent` : "None sent"}
                  {noEmail > 0 && ` · ${n(noEmail)} without an email`}
                </span>
                <Button size="sm" disabled={!todo.length || busy !== null || !past} onClick={() => void send(t.value, todo.map((r) => r.lead.person.id))}>
                  <MailIcon />
                  {busy === t.value ? "Sending…" : todo.length ? `Send to ${n(todo.length)}` : "Everyone followed up"}
                </Button>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
