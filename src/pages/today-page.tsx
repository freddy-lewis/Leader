import { useEffect, useMemo, useState } from "react"
import { toast } from "react-toastify"
import { BellRingIcon, CalendarClockIcon, CalendarIcon, FlameIcon, HourglassIcon, MailIcon, RadarIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PersonSheet } from "@/components/person-sheet"
import { PipelineFields, StageBadge } from "@/components/pipeline-fields"
import { api } from "@/lib/api"
import { getViewingAs, useViewingAs, withDefaultOwner } from "@/lib/team"
import { todayISO, type LeaderEvent } from "@/lib/events"
import { TODAY_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { useAccountPipeline, useTeam } from "@/lib/pipeline"
import { checkinHref, href, orgHref, playbookHref } from "@/lib/router"
import { scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { buildSignals, type JobChange, type RegistrationMove } from "@/lib/signals"
import { buildToday, FOLLOW_UP_DAYS, TODAY_KINDS, type TodayItem, type TodayKind } from "@/lib/today"
import { PageHeader } from "@/pages/events-page"
import { cn } from "@/lib/utils"

const ALL = "__all"
const UNASSIGNED = "__unassigned"
const ICONS: Record<TodayKind, typeof BellRingIcon> = {
  due: BellRingIcon,
  eventToday: CalendarIcon,
  eventSoon: CalendarClockIcon,
  followUpsToSend: MailIcon,
  signal: RadarIcon,
  hotLead: FlameIcon,
  quiet: HourglassIcon,
}
/** Today's list in sections; a section with more than one kind labels each row. */
const SECTIONS: { title: string; kinds: TodayKind[] }[] = [
  { title: "Needs you now", kinds: ["due", "eventToday", "followUpsToSend"] },
  { title: "Coming up this week", kinds: ["eventSoon"] },
  { title: "Fresh signals", kinds: ["signal"] },
  { title: "Hot leads to pick up", kinds: ["hotLead"] },
  { title: "Gone quiet", kinds: ["quiet"] },
]
/** The icon's colour says what kind of thing it is. */
function toneOf(i: TodayItem) {
  if (i.kind === "due" || i.kind === "hotLead") return "bg-hot-bg text-hot"
  if (i.kind === "signal") return i.signal?.type === "championMoved" ? "bg-champion-bg text-champion" : "bg-secondary text-secondary-foreground"
  if (i.kind === "quiet") return "bg-muted text-muted-foreground"
  return "bg-secondary text-secondary-foreground"
}
const kindLabel = (k: TodayKind) => TODAY_KINDS.find((x) => x.value === k)?.label ?? k

/**
 * Today: one ranked list of what to do now: follow-ups due, events this week, follow-ups to
 * send after an event, fresh signals nobody has picked up, the best Hot leads not in the
 * pipeline, and pipeline entries gone quiet. Computed in the browser.
 */
export function TodayPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { icp } = useIcp()
  const { team } = useTeam()
  const { accounts, update: updateAccount } = useAccountPipeline()
  const [changes, setChanges] = useState<JobChange[] | null>(null)
  const [moves, setMoves] = useState<RegistrationMove[] | null>(null)
  const [sent, setSent] = useState<Map<string, Set<string>> | null>(null)
  const [viewingAs] = useViewingAs()
  const [owner, setOwner] = useState(() => getViewingAs() || ALL)
  // Switching "Viewing as" in the sidebar switches the list.
  const [lastViewing, setLastViewing] = useState(viewingAs)
  if (viewingAs !== lastViewing) {
    setLastViewing(viewingAs)
    setOwner(viewingAs || ALL)
  }
  const [selected, setSelected] = useState<Person | null>(null)
  const [openAccount, setOpenAccount] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api<JobChange[]>("GET", "/signals/job-changes")
      .then((c) => !cancelled && setChanges(c))
      .catch(() => !cancelled && setChanges([]))
    api<RegistrationMove[]>("GET", "/signals/registration-moves")
      .then((m) => !cancelled && setMoves(m))
      .catch(() => !cancelled && setMoves([]))
    return () => {
      cancelled = true
    }
  }, [])

  // Follow-ups already sent, for events in the last week only.
  const recent = useMemo(() => {
    const today = todayISO()
    const from = new Date(Date.parse(today) - FOLLOW_UP_DAYS * 86_400_000).toISOString().slice(0, 10)
    return events.filter((e) => e.date && e.date < today && e.date >= from).map((e) => e.id)
  }, [events])
  useEffect(() => {
    let cancelled = false
    Promise.all(
      recent.map((id) =>
        api<{ people: string[] }>("GET", `/events/${id}/follow-ups`)
          .then((r) => [id, new Set(r.people)] as const)
          .catch(() => [id, new Set<string>()] as const),
      ),
    ).then((pairs) => !cancelled && setSent(new Map(pairs)))
    return () => {
      cancelled = true
    }
  }, [recent])

  const items = useMemo(() => {
    if (!all || !icp || !accounts || !changes || !moves || !sent) return null
    const leads = scoreLeads(all, events, icp)
    const hot = new Set(scoreAccounts(leads).filter((a) => a.tier === "Hot").map((a) => a.company))
    const signals = buildSignals(all, events, changes, hot, accounts, moves)
    return buildToday({ people: all, events, leads, accounts, signals, followUpsSent: sent })
  }, [all, events, icp, accounts, changes, moves, sent])

  const shown = (items?.items ?? []).filter((i) => owner === ALL || (owner === UNASSIGNED ? !i.owner : i.owner === owner))
  const owners = [...new Set([...(team ?? []), ...(items?.items ?? []).map((i) => i.owner).filter(Boolean)])].sort()

  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected((cur) => (cur ? p : cur))
  }

  async function addPerson(p: Person) {
    try {
      update(await api<Person>("PUT", `/pipeline/people/${p.id}`, withDefaultOwner({})))
      toast.success(`${p.name} added to the pipeline`)
    } catch (err) {
      toast.error(`Couldn’t add them: ${(err as Error).message}`)
    }
  }
  async function addAccount(company: string) {
    try {
      await updateAccount(company, { stage: "toContact" })
      toast.success(`${company} added to the pipeline`)
    } catch (err) {
      toast.error(`Couldn’t add it: ${(err as Error).message}`)
    }
  }

  const header = <PageHeader title="Today" info={TODAY_INFO} description="What to do now: follow-ups due, this week’s events, fresh signals and Hot leads, most urgent first." />
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!items)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const actions = (i: TodayItem) => {
    const p = i.person
    if (i.kind === "eventToday" && i.event)
      return (
        <>
          <Button size="sm" asChild>
            <a href={checkinHref(i.event.id)}>Check-in</a>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a href={playbookHref(i.event.id)}>Who to meet</a>
          </Button>
        </>
      )
    if ((i.kind === "eventSoon" || i.kind === "followUpsToSend") && i.event)
      return (
        <Button size="sm" variant="outline" asChild>
          <a href={playbookHref(i.event.id)}>{i.kind === "eventSoon" ? "Open the briefing" : "Write follow-ups"}</a>
        </Button>
      )
    if (i.account)
      return (
        <Button size="sm" variant="outline" onClick={() => setOpenAccount(openAccount === i.key ? null : i.key)} aria-expanded={openAccount === i.key}>
          {openAccount === i.key ? "Close" : "Update"}
        </Button>
      )
    if (p)
      return (
        <>
          {!p.pipeline && (
            <Button size="sm" variant="outline" onClick={() => void addPerson(p)}>
              Add to pipeline
            </Button>
          )}
          <Button size="sm" variant={p.pipeline ? "outline" : "ghost"} onClick={() => setSelected(p)}>
            {p.pipeline ? "Update" : "Open"}
          </Button>
        </>
      )
    if (i.company)
      return accounts?.get(i.company.toLowerCase()) ? (
        <StageBadge stage={accounts.get(i.company.toLowerCase())!.stage} />
      ) : (
        <Button size="sm" variant="outline" onClick={() => void addAccount(i.company)}>
          Add company to pipeline
        </Button>
      )
    return null
  }

  const count = (...kinds: TodayKind[]) => shown.filter((i) => kinds.includes(i.kind)).length
  const overdue = shown.filter((i) => i.kind === "due" && i.priority > 1000).length
  const nextEvent = shown.find((i) => i.kind === "eventToday") ?? shown.find((i) => i.kind === "eventSoon")
  const champions = shown.filter((i) => i.signal?.type === "championMoved").length
  const tiles = [
    { label: "Due now", value: count("due"), note: overdue ? `${overdue} overdue` : "Nothing overdue", urgent: overdue > 0 },
    { label: "Events this week", value: count("eventToday", "eventSoon"), note: nextEvent ? `Next: ${nextEvent.event?.name ?? nextEvent.title}` : "None coming up", urgent: false },
    { label: "Fresh signals", value: count("signal"), note: champions ? `${champions} ${champions === 1 ? "champion" : "champions"} moved` : "From the last 2 weeks", urgent: false },
    { label: "Hot leads to pick up", value: count("hotLead"), note: "Not in the pipeline yet", urgent: false },
  ]

  return (
    <div className="flex flex-col gap-6">
      {header}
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

      <div className="flex flex-wrap items-center gap-2">
        <Select value={owner} onValueChange={setOwner}>
          <SelectTrigger size="sm" className="w-48" aria-label="Owner">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Everyone</SelectItem>
            <SelectItem value={UNASSIGNED}>No owner</SelectItem>
            {owners.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground" role="status">
          {shown.length ? `${shown.length} ${shown.length === 1 ? "thing" : "things"} to do` : ""}
          {shown.length
            ? ` · ${TODAY_KINDS.map((k) => [k, shown.filter((i) => i.kind === k.value).length] as const)
                .filter(([, n]) => n)
                .map(([k, n]) => `${n} ${n === 1 ? k.label.toLowerCase().replace("hot", "Hot") : k.many}`)
                .join(", ")}`
            : ""}
        </p>
      </div>

      {shown.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-2xl border bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">{t.label}</dt>
              <dd className="mt-0.5 text-2xl font-normal tracking-tight tabular-nums">{t.value}</dd>
              <dd className={cn("truncate text-xs", t.urgent ? "text-hot" : "text-muted-foreground")}>{t.note}</dd>
            </div>
          ))}
        </dl>
      )}

      {SECTIONS.map((sec) => {
        const list = shown.filter((i) => sec.kinds.includes(i.kind))
        if (!list.length) return null
        return (
          <section key={sec.title} aria-labelledby={`today-${sec.kinds[0]}`} className="flex flex-col gap-2">
            <h2 id={`today-${sec.kinds[0]}`} className="text-sm font-medium">
              {sec.title} <span className="font-normal text-muted-foreground">· {list.length}</span>
            </h2>
            <ol className="rounded-2xl border bg-card">
              {list.map((i) => {
                const Icon = ICONS[i.kind]
                return (
                  <li key={i.key} className="border-b px-4 py-3.5 last:border-b-0">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", toneOf(i))} aria-hidden>
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {sec.kinds.length > 1 && (
                              <Badge variant="outline" className="font-normal text-muted-foreground">
                                {kindLabel(i.kind)}
                              </Badge>
                            )}
                            <span className="font-medium">{i.title}</span>
                            {i.owner && <span className="text-xs text-muted-foreground">· {i.owner}</span>}
                          </div>
                          <p className="mt-0.5 text-sm text-muted-foreground">{i.detail}</p>
                          {i.account && (
                            <a href={orgHref(i.account.company)} className="text-xs text-primary hover:underline">
                              Open {i.account.company}
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions(i)}</div>
                    </div>
                    {i.account && openAccount === i.key && (
                      <div className="mt-3 ml-11 max-w-xl rounded-xl border p-3">
                        <PipelineFields entry={i.account} history={i.account.history} onChange={(c) => updateAccount(i.account!.company, c)} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </section>
        )
      })}
      {items.moreSignals > 0 && (
        <p className="text-sm text-muted-foreground">
          {items.moreSignals} more {items.moreSignals === 1 ? "signal" : "signals"} on the{" "}
          <a href={href("/signals")} className="text-primary hover:underline">
            Signals
          </a>{" "}
          page.
        </p>
      )}
      {shown.length ? null : (
        <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          <p>Nothing to do right now{owner !== ALL ? " for this owner" : ""}.</p>
          <p className="mt-1">
            Follow-ups appear when they’re due, events in the week before them, and signals and Hot leads as they come in. See{" "}
            <a href={href("/follow-ups")} className="text-primary hover:underline">
              Follow-ups
            </a>{" "}
            for everything booked later.
          </p>
        </div>
      )}
    </div>
  )
}
