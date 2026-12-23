import { useEffect, useMemo, useState } from "react"
import { toast } from "react-toastify"
import { ArrowUpRightIcon, Building2Icon, HeartHandshakeIcon, FlameIcon, LogOutIcon, MoveRightIcon, PenLineIcon, UserPlusIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { PersonSheet } from "@/components/person-sheet"
import { StageBadge } from "@/components/pipeline-fields"
import { api } from "@/lib/api"
import { withDefaultOwner } from "@/lib/team"
import type { LeaderEvent } from "@/lib/events"
import { SIGNALS_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { useAccountPipeline } from "@/lib/pipeline"
import { eventHref, href, orgHref } from "@/lib/router"
import { scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { buildSignals, SIGNAL_TYPES, signalLabel, type JobChange, type RegistrationMove, type Signal, type SignalType } from "@/lib/signals"
import { PageHeader } from "@/pages/events-page"

const ICONS: Record<SignalType, typeof FlameIcon> = {
  championMoved: HeartHandshakeIcon,
  joinedHot: ArrowUpRightIcon,
  promoted: ArrowUpRightIcon,
  heat: FlameIcon,
  newDecisionMaker: UserPlusIcon,
  leftAccount: LogOutIcon,
  moved: MoveRightIcon,
  newTitle: PenLineIcon,
}
const WINDOWS = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "all", label: "All time" },
]
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const day = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

/**
 * Signals: job changes Leader noticed on repeat lookups, and companies and decision-makers
 * showing up for upcoming events. Perishable, so newest and most useful first.
 */
export function SignalsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { icp } = useIcp()
  const { accounts: pipeline, update: updateAccount } = useAccountPipeline()
  const [changes, setChanges] = useState<JobChange[] | null>(null)
  const [moves, setMoves] = useState<RegistrationMove[] | null>(null)
  const [type, setType] = useState<SignalType | "all">("all")
  const [windowDays, setWindowDays] = useState("90")
  const [selected, setSelected] = useState<Person | null>(null)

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

  const signals = useMemo(() => {
    if (!all || !icp || !changes || !moves || !pipeline) return null
    const hot = new Set(scoreAccounts(scoreLeads(all, events, icp)).filter((a) => a.tier === "Hot").map((a) => a.company))
    const cutoff = windowDays === "all" ? "" : daysAgo(Number(windowDays))
    return buildSignals(all, events, changes, hot, pipeline, moves).filter((s) => s.event || s.date >= cutoff)
  }, [all, events, icp, changes, moves, pipeline, windowDays])

  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const s of signals ?? []) c.set(s.type, (c.get(s.type) ?? 0) + 1)
    return c
  }, [signals])
  const shown = (signals ?? []).filter((s) => type === "all" || s.type === type)

  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected((cur) => (cur ? p : cur))
  }

  async function addPerson(p: Person) {
    try {
      update(await api<Person>("PUT", `/pipeline/people/${p.id}`, withDefaultOwner({})))
      setSelected(null)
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

  const header = <PageHeader title="Signals" info={SIGNALS_INFO} description="Champions who moved, job changes, promotions and companies showing up for your next event: worth acting on while they’re fresh." />
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!signals)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const row = (s: Signal, i: number) => {
    const Icon = ICONS[s.type]
    const p = s.person
    const account = s.company ? pipeline?.get(s.company.toLowerCase()) : undefined
    return (
      <li key={i} className="flex flex-wrap items-start justify-between gap-3 border-b px-3 py-3 last:border-b-0">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge variant="secondary" className="font-normal">
                {signalLabel(s.type)}
              </Badge>
              {p ? (
                <button type="button" className="font-medium hover:text-primary" onClick={() => setSelected(p)}>
                  {p.name}
                </button>
              ) : (
                <a href={orgHref(s.company)} className="flex items-center gap-1 font-medium hover:text-primary">
                  <Building2Icon className="size-3.5 text-muted-foreground" />
                  {s.company}
                </a>
              )}
              <span className="text-xs text-muted-foreground">{s.event ? `Event on ${day(s.date)}` : `Noticed ${day(s.date)}`}</span>
            </div>
            <p className="mt-0.5 text-sm">{s.text}</p>
            {s.type === "heat" && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {s.people.map((x, k) => (
                  <span key={x.id}>
                    {k > 0 && ", "}
                    <button type="button" className="hover:text-primary" onClick={() => setSelected(x)}>
                      {x.name}
                    </button>
                  </span>
                ))}
              </p>
            )}
            {s.event && (
              <a href={eventHref(s.event.id)} className="text-xs text-primary hover:underline">
                Open the event
              </a>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {s.type === "championMoved" && s.company && (
            account ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Company <StageBadge stage={account.stage} />
              </span>
            ) : (
              <Button size="sm" variant="outline" title={`Add ${s.company} to the pipeline at To contact`} onClick={() => void addAccount(s.company)}>
                Add company to pipeline
              </Button>
            )
          )}
          {p ? (
            p.pipeline ? (
              <StageBadge stage={p.pipeline.stage} />
            ) : (
              <Button size="sm" variant="outline" onClick={() => void addPerson(p)}>
                Add to pipeline
              </Button>
            )
          ) : account ? (
            <StageBadge stage={account.stage} />
          ) : (
            <Button size="sm" variant="outline" onClick={() => void addAccount(s.company)}>
              Add account to pipeline
            </Button>
          )}
        </div>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-4">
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
        <ToggleGroup type="single" variant="outline" size="sm" value={type} onValueChange={(v) => v && setType(v as typeof type)} className="flex-wrap">
          <ToggleGroupItem value="all">All · {signals.length}</ToggleGroupItem>
          {SIGNAL_TYPES.filter((t) => counts.get(t.value)).map((t) => (
            <ToggleGroupItem key={t.value} value={t.value} title={t.hint}>
              {t.label} · {counts.get(t.value)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Select value={windowDays} onValueChange={setWindowDays}>
          <SelectTrigger size="sm" className="w-40" aria-label="Job changes noticed">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WINDOWS.map((w) => (
              <SelectItem key={w.value} value={w.value}>
                {w.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {shown.length ? (
        <ul className="rounded-xl border bg-card">{shown.map(row)}</ul>
      ) : (
        <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          <p>No signals {windowDays === "all" ? "yet" : "in this window"}.</p>
          <p className="mt-1">
            Job changes appear after people are looked up again: Leader offers a refresh once lookups are 30 days old, or use “Refresh” on
            someone’s profile. Company and decision-maker signals appear once an upcoming event has registrations. Meanwhile,{" "}
            <a href={href("/career-moves")} className="text-primary hover:underline">
              Career moves
            </a>{" "}
            shows who has changed jobs since they registered (without dates).
          </p>
        </div>
      )}
    </div>
  )
}
