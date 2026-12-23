import { useMemo, useState } from "react"
import { DownloadIcon, SearchIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { IcpDialog } from "@/components/icp-dialog"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import type { LeaderEvent } from "@/lib/events"
import { LEADS_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { orgHref } from "@/lib/router"
import { salesReady, scoreLeads, TIERS, useIcp, type Lead, type Tier } from "@/lib/scoring"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { cn } from "@/lib/utils"
import { AddToPipeline, FollowUp, StageBadge } from "@/components/pipeline-fields"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { dueOf, isOpenStage, stageLabel, STAGES } from "@/lib/pipeline"
import { PageHeader } from "@/pages/events-page"

const PAGE = 100

type EngagedFilter = "any" | "champions" | "brought" | "checkedIn" | "noShows" | "referred"
const ENGAGED: { value: EngagedFilter; label: string }[] = [
  { value: "any", label: "Engagement: any" },
  { value: "champions", label: "Champions" },
  { value: "brought", label: "Brought someone" },
  { value: "referred", label: "Came through an invite" },
  { value: "checkedIn", label: "Checked in at the door" },
  { value: "noShows", label: "No-shows" },
]
function matchesEngaged(l: Lead, f: EngagedFilter) {
  if (f === "champions") return l.champion
  if (f === "brought") return l.record.referrals.length > 0
  if (f === "referred") return !!l.record.referredById
  if (f === "checkedIn") return l.record.attended > 0
  if (f === "noShows") return l.record.noShows > 0
  return true
}

type StageFilter = "any" | "out" | "in" | "due" | (typeof STAGES)[number]["value"]
function matchesStage(p: Person, f: StageFilter) {
  const e = p.pipeline
  if (f === "any") return true
  if (f === "out") return !e
  if (f === "in") return !!e && isOpenStage(e.stage)
  if (f === "due") return !!e && isOpenStage(e.stage) && (dueOf(e.followUp) === "overdue" || dueOf(e.followUp) === "today")
  return e?.stage === f
}
const n = (x: number) => x.toLocaleString("en-GB")

const TIER_STYLE: Record<Tier, string> = {
  Hot: "bg-primary text-primary-foreground",
  Warm: "bg-primary/15 text-primary",
  Nurture: "bg-muted text-muted-foreground",
}

export function TierBadge({ tier }: { tier: Tier }) {
  return <Badge className={cn("font-normal", TIER_STYLE[tier])}>{tier}</Badge>
}

/** A score out of 100 as a number with a small bar: fit (dark) then engagement (light). */
export function ScoreBar({ fit, engagement, score }: { fit: number; engagement: number; score: number }) {
  return (
    <div className="flex items-center gap-2" title={`Fit ${fit} of 50 · Engagement ${engagement} of 50`}>
      <span className="w-7 text-right font-medium tabular-nums">{score}</span>
      <div className="flex h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full bg-primary" style={{ width: `${fit}%` }} />
        <div className="h-full bg-primary/40" style={{ width: `${engagement}%` }} />
      </div>
    </div>
  )
}

/**
 * Leads: everyone scored against the organiser's ideal customer (fit) and how
 * much they come to events (engagement). Computed in the browser.
 */
export function LeadsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { icp, saved, save } = useIcp()
  const [tier, setTier] = useState<Tier | "all" | "sales">("sales")
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<Person | null>(null)
  const [stage, setStage] = useState<StageFilter>("any")
  const [engaged, setEngaged] = useState<EngagedFilter>("any")

  const leads = useMemo(
    () => (all && icp ? scoreLeads(all, events, icp).sort((a, b) => b.score - a.score || b.fit - a.fit || b.came - a.came || a.person.name.localeCompare(b.person.name)) : null),
    [all, events, icp],
  )
  const engines = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of all ?? []) for (const e of p.engines) counts.set(e, (counts.get(e) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e)
  }, [all])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: leads?.length ?? 0, sales: 0, Hot: 0, Warm: 0, Nurture: 0 }
    for (const l of leads ?? []) {
      c[l.tier]++
      if (salesReady(l)) c.sales++
    }
    return c
  }, [leads])
  const index = useMemo(
    () => new Map((all ?? []).map((p) => [p.id, buildIndex([p.name, ...p.emails, p.organisation, p.role, p.registeredOrganisation, p.registeredRole, ...p.tags])])),
    [all],
  )
  const shown = useMemo(() => {
    const terms = parseQuery(query)
    return (leads ?? []).filter(
      (l) =>
        (tier === "all" || (tier === "sales" ? salesReady(l) : l.tier === tier)) &&
        matchesStage(l.person, stage) &&
        matchesEngaged(l, engaged) &&
        (!terms || matches(index.get(l.person.id)!, terms)),
    )
  }, [leads, tier, stage, engaged, query, index])

  async function reload() {
    setPeopleState(await api<Person[]>("GET", "/people"))
  }

  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected(p)
  }

  function exportCsv() {
    downloadCsv(
      "leader-leads.csv",
      toCSV(
        ["name", "email", "linkedin", "job_title", "organisation", "seniority", "role", "organisation_type", "uses", "score", "tier", "fit", "engagement", "events_came", "checked_in_events", "no_shows", "brought", "champion", "found_via", "invited_by", "last_registered", "why", "tags", "stage", "owner", "follow_up"],
        shown.map((l) => {
          const p = l.person
          return [
            p.name,
            p.email,
            p.linkedin,
            p.role,
            p.organisation,
            p.seniority ?? "",
            p.roleGroup ?? "",
            p.orgType ?? "",
            p.engines.join("; "),
            String(l.score),
            l.tier,
            String(l.fit),
            String(l.engagement),
            String(l.came),
            String(l.record.attended),
            String(l.record.noShows),
            String(l.record.referrals.length),
            l.champion ? "yes" : "",
            l.record.sources.join("; "),
            p.registrations.find((r) => r.referredByName)?.referredByName ?? "",
            l.lastSeen ?? "",
            l.reasons.join("; "),
            p.tags.join("; "),
            p.pipeline ? stageLabel(p.pipeline.stage) : "",
            p.pipeline?.owner ?? "",
            p.pipeline?.followUp ?? "",
          ]
        }),
      ),
    )
  }

  const header = (
    <PageHeader
      title="Leads"
      info={LEADS_INFO}
      description="Everyone scored on how well they fit your ideal customer and how engaged they are with your events."
      action={icp && <IcpDialog icp={icp} saved={saved} engines={engines} onSave={save} />}
    />
  )
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!leads)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading people…</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-4">
      {header}
      <PersonSheet
        person={selected}
        events={events}
        people={all}
        onOpenChange={(open) => !open && setSelected(null)}
        onSetSeniority={async (p, seniority) => update(await api<Person>("PATCH", `/people/${p.id}`, { seniority }))}
        onSetRoleGroup={async (p, roleGroup) => update(await api<Person>("PATCH", `/people/${p.id}`, { roleGroup }))}
        onUpdated={update}
        tagSuggestions={allTags(all ?? [])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name, job title, organisation, tag…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE)
            }}
            className="pl-8"
          />
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>
          <DownloadIcon />
          Export
        </Button>
      </div>

      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={tier}
        onValueChange={(v) => {
          if (v) setTier(v as typeof tier)
          setLimit(PAGE)
        }}
        className="flex-wrap"
      >
        <ToggleGroupItem value="sales" title="Hot, or Warm with a fit of 40 or more out of 50">
          Sales-ready · {n(counts.sales)}
        </ToggleGroupItem>
        {TIERS.map((t) => (
          <ToggleGroupItem key={t} value={t}>
            {t} · {n(counts[t])}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="all">Everyone · {n(counts.all)}</ToggleGroupItem>
      </ToggleGroup>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Select
            value={stage}
            onValueChange={(v) => {
              setStage(v as StageFilter)
              setLimit(PAGE)
            }}
          >
            <SelectTrigger size="sm" className="w-48" aria-label="Pipeline">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Pipeline: any</SelectItem>
              <SelectItem value="out">Not in pipeline yet</SelectItem>
              <SelectItem value="in">In pipeline (open)</SelectItem>
              <SelectItem value="due">Follow-up due</SelectItem>
              {STAGES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={engaged}
            onValueChange={(v) => {
              setEngaged(v as EngagedFilter)
              setLimit(PAGE)
            }}
          >
            <SelectTrigger size="sm" className="w-48" aria-label="Engagement">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENGAGED.map((e) => (
                <SelectItem key={e.value} value={e.value}>
                  {e.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground" role="status">
            {n(shown.length)} {shown.length === 1 ? "person" : "people"}
          </p>
        </div>
        <AddToPipeline ids={shown.filter((l) => !l.person.pipeline || l.person.pipeline.stage === "toContact").map((l) => l.person.id)} onDone={reload} />
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="min-w-[900px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Job</TableHead>
              <TableHead>Score</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>Pipeline</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.slice(0, limit).map((l) => {
              const p = l.person
              return (
                <TableRow key={p.id} className="cursor-pointer" onClick={() => setSelected(p)}>
                  <TableCell className="align-top">
                    <div className="flex items-center gap-1.5 font-medium">
                      {p.name || <span className="text-muted-foreground italic">No name</span>}
                      {l.champion && (
                        <Badge variant="outline" className="border-emerald-600/40 font-normal text-emerald-700 dark:text-emerald-400" title="Brings colleagues along, or keeps coming and shows up">
                          Champion
                        </Badge>
                      )}
                    </div>
                    {p.tags.length > 0 && <div className="text-xs text-muted-foreground">{p.tags.join(" · ")}</div>}
                  </TableCell>
                  <TableCell className="max-w-80 align-top whitespace-normal">
                    <div>{p.role || <span className="text-muted-foreground">No job title</span>}</div>
                    {p.organisation && (
                      <a href={orgHref(p.company || p.organisation)} onClick={(e) => e.stopPropagation()} className="text-xs text-muted-foreground hover:text-primary hover:underline">
                        {p.organisation}
                      </a>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex flex-col items-start gap-1">
                      <ScoreBar fit={l.fit} engagement={l.engagement} score={l.score} />
                      <TierBadge tier={l.tier} />
                    </div>
                  </TableCell>
                  <TableCell className="max-w-96 align-top text-xs whitespace-normal text-muted-foreground">{l.reasons.join(" · ") || "—"}</TableCell>
                  <TableCell className="align-top">
                    {p.pipeline ? (
                      <div className="flex flex-col items-start gap-0.5">
                        <StageBadge stage={p.pipeline.stage} />
                        {p.pipeline.owner && <span className="text-xs">{p.pipeline.owner}</span>}
                        {isOpenStage(p.pipeline.stage) && <FollowUp date={p.pipeline.followUp} />}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {shown.length > limit && (
        <Button variant="outline" className="self-center" onClick={() => setLimit(limit + PAGE)}>
          Show more ({n(shown.length - limit)} left)
        </Button>
      )}
    </div>
  )
}
