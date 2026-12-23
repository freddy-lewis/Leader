import { useEffect, useMemo, useState } from "react"
import { ChevronDownIcon, ChevronRightIcon, DownloadIcon, SearchIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ChampionBadge } from "@/components/champion-badge"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { AccountTimeline } from "@/components/account-timeline"
import { CompanyIntros } from "@/components/warm-intros"
import { IcpDialog } from "@/components/icp-dialog"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { parseDate, type LeaderEvent } from "@/lib/events"
import { ACCOUNTS_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { orgHref } from "@/lib/router"
import { DECISION_MAKERS, scoreAccounts, scoreLeads, TIERS, useIcp, type Tier } from "@/lib/scoring"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { PageHeader } from "@/pages/events-page"
import { FollowUp, PipelineFields, StageBadge } from "@/components/pipeline-fields"
import { isOpenStage, stageLabel, useAccountPipeline, type HistoryItem } from "@/lib/pipeline"
import type { PipelineHistory } from "@/lib/impact"
import type { JobChange } from "@/lib/signals"
import { ScoreBar, TierBadge } from "@/pages/leads-page"

const PAGE = 100
const n = (x: number) => x.toLocaleString("en-GB")
const month = (d: string | null) => (d ? (parseDate(d)?.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) ?? d) : "—")

/**
 * Accounts: companies ranked by how many of their people fit the ideal
 * customer, how senior they are and how engaged. Computed in the browser.
 */
export function AccountsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { icp, saved, save } = useIcp()
  const { accounts: pipeline, update: updatePipeline } = useAccountPipeline()
  const [tier, setTier] = useState<Tier | "all">("Hot")
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Person | null>(null)
  // For the company timeline: job changes from repeat lookups and every person's pipeline steps.
  const [changes, setChanges] = useState<JobChange[] | null>(null)
  const [personHistory, setPersonHistory] = useState<Map<string, HistoryItem[]> | null>(null)
  const anyOpen = open.size > 0
  useEffect(() => {
    if (!anyOpen) return
    let cancelled = false
    api<JobChange[]>("GET", "/signals/job-changes")
      .then((c) => !cancelled && setChanges(c))
      .catch(() => !cancelled && setChanges([]))
    api<PipelineHistory>("GET", "/pipeline/history")
      .then((h) => !cancelled && setPersonHistory(new Map(h.people.map((x) => [x.personId, x.history]))))
      .catch(() => !cancelled && setPersonHistory(new Map()))
    return () => {
      cancelled = true
    }
    // Refetched each time a row is opened after all were closed, so pipeline edits show.
  }, [anyOpen])

  const accounts = useMemo(() => (all && icp ? scoreAccounts(scoreLeads(all, events, icp)) : null), [all, events, icp])
  const engines = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of all ?? []) for (const e of p.engines) counts.set(e, (counts.get(e) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e)
  }, [all])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: accounts?.length ?? 0, Hot: 0, Warm: 0, Nurture: 0 }
    for (const a of accounts ?? []) c[a.tier]++
    return c
  }, [accounts])
  const shown = useMemo(() => {
    const terms = parseQuery(query)
    return (accounts ?? []).filter(
      (a) =>
        (tier === "all" || a.tier === tier) &&
        (!terms || matches(buildIndex([a.company, ...a.people.flatMap((l) => [l.person.organisation, l.person.name, l.person.role])]), terms)),
    )
  }, [accounts, tier, query])

  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected(p)
  }

  function toggle(company: string) {
    const next = new Set(open)
    if (next.has(company)) next.delete(company)
    else next.add(company)
    setOpen(next)
  }

  function exportCsv() {
    downloadCsv(
      "leader-accounts.csv",
      toCSV(
        ["company", "organisation_type", "score", "tier", "people", "people_who_fit", "decision_makers", "champions", "events", "last_registered", "upcoming", "uses", "best_contact", "best_contact_title", "best_contact_email", "best_contact_linkedin", "why", "stage", "owner", "follow_up"],
        shown.map((a) => [
          a.company,
          a.orgType ?? "",
          String(a.score),
          a.tier,
          String(a.people.length),
          String(a.fitPeople),
          String(a.decisionMakers),
          a.champions.map((l) => l.person.name).join("; "),
          String(a.events),
          a.lastSeen ?? "",
          a.upcoming ? "yes" : "",
          a.stack.join("; "),
          a.best.person.name,
          a.best.person.role,
          a.best.person.email,
          a.best.person.linkedin,
          a.reasons.join("; "),
          (() => {
            const e = pipeline?.get(a.company.toLowerCase())
            return e ? stageLabel(e.stage) : ""
          })(),
          pipeline?.get(a.company.toLowerCase())?.owner ?? "",
          pipeline?.get(a.company.toLowerCase())?.followUp ?? "",
        ]),
      ),
    )
  }

  const header = (
    <PageHeader
      title="Accounts"
      info={ACCOUNTS_INFO}
      description="Companies ranked by how many of their people fit your ideal customer, how senior they are and how often they come."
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
  if (!accounts)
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
        onOpenChange={(o) => !o && setSelected(null)}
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
            placeholder="Search company, or someone who works there…"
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
        {TIERS.map((t) => (
          <ToggleGroupItem key={t} value={t}>
            {t} · {n(counts[t])}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="all">All companies · {n(counts.all)}</ToggleGroupItem>
      </ToggleGroup>

      <p className="text-sm text-muted-foreground" role="status">
        {n(shown.length)} {shown.length === 1 ? "company" : "companies"}
      </p>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="min-w-[960px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Company</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead className="text-right">Fit</TableHead>
              <TableHead className="text-right" title="Manager or Executive/Founder">
                Decision-makers
              </TableHead>
              <TableHead className="text-right">Events</TableHead>
              <TableHead>Last registered</TableHead>
              <TableHead>Score</TableHead>
              <TableHead>Best contact</TableHead>
              <TableHead>Pipeline</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.slice(0, limit).flatMap((a) => {
              const isOpen = open.has(a.company)
              const entry = pipeline?.get(a.company.toLowerCase())
              const rows = [
                <TableRow key={a.company} className="cursor-pointer" onClick={() => toggle(a.company)} aria-expanded={isOpen}>
                  <TableCell className="max-w-72 align-top whitespace-normal">
                    <div className="flex min-w-0 items-start gap-1.5">
                      {isOpen ? <ChevronDownIcon className="mt-0.5 size-4 shrink-0" /> : <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      <div className="min-w-0">
                        <a href={orgHref(a.company)} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">
                          {a.company}
                        </a>
                        <div className="truncate text-xs text-muted-foreground" title={a.stack.length ? `Uses ${a.stack.join(", ")}` : undefined}>
                          {[a.orgType, a.stack.length ? `Uses ${a.stack.slice(0, 2).join(", ")}${a.stack.length > 2 ? ` +${a.stack.length - 2}` : ""}` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{a.people.length}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{a.fitPeople || "—"}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{a.decisionMakers || "—"}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{a.events || "—"}</TableCell>
                  <TableCell className="align-top whitespace-nowrap">
                    {month(a.lastSeen)}
                    {a.upcoming && <div className="text-xs text-primary">Coming up</div>}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex flex-col items-start gap-1" title={a.reasons.join(" · ")}>
                      <span className="font-medium tabular-nums">{a.score}</span>
                      <TierBadge tier={a.tier} />
                    </div>
                  </TableCell>
                  <TableCell className="max-w-64 align-top whitespace-normal">
                    <button
                      type="button"
                      className="text-left hover:text-primary"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelected(a.best.person)
                      }}
                    >
                      <div className="font-medium">{a.best.person.name}</div>
                      <div className="text-xs text-muted-foreground">{a.best.person.role}</div>
                    </button>
                  </TableCell>
                  <TableCell className="align-top">
                    {entry ? (
                      <div className="flex flex-col items-start gap-0.5">
                        <StageBadge stage={entry.stage} />
                        {entry.owner && <span className="text-xs">{entry.owner}</span>}
                        {isOpenStage(entry.stage) && <FollowUp date={entry.followUp} />}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>,
              ]
              if (isOpen)
                rows.push(
                  <TableRow key={`${a.company}-people`} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={9} className="px-4 py-3">
                      <div className="mb-3 grid items-start gap-3 lg:grid-cols-2">
                        <div className="rounded-lg border bg-card p-3">
                          <h3 className="mb-2 text-sm font-medium">Account pipeline</h3>
                          <PipelineFields entry={entry ?? null} history={entry?.history ?? []} onChange={(c) => updatePipeline(a.company, c)} />
                        </div>
                        <div className="rounded-lg border bg-card p-3 whitespace-normal">
                          <h3 className="mb-2 text-sm font-medium">How you know them</h3>
                          <AccountTimeline
                            company={a.company}
                            people={all ?? []}
                            events={events}
                            changes={changes}
                            accountHistory={entry?.history ?? []}
                            personHistory={personHistory}
                            onSelect={setSelected}
                          />
                        </div>
                      </div>
                      <div className="mb-3 rounded-lg border bg-card p-3 whitespace-normal">
                        <h3 className="mb-2 text-sm font-medium">Who can introduce you</h3>
                        <CompanyIntros company={a.company} people={all ?? []} events={events} onSelect={setSelected} />
                      </div>
                      <p className="mb-2 text-xs text-muted-foreground">{a.reasons.join(" · ")}</p>
                      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                        {[...a.people].sort((x, y) => Number(y.champion) - Number(x.champion)).map((l) => (
                          <li key={l.person.id}>
                            <button type="button" className="flex w-full items-start justify-between gap-3 text-left hover:text-primary" onClick={() => setSelected(l.person)}>
                              <span className="min-w-0">
                                <span className="font-medium">{l.person.name}</span>
                                {l.person.seniority && DECISION_MAKERS.has(l.person.seniority) && <span className="ml-1.5 text-xs text-primary">{l.person.seniority}</span>}
                                {l.champion && (
                                  <ChampionBadge plain record={l.record} className="ml-1.5" />
                                )}
                                <span className="block truncate text-xs text-muted-foreground">{l.person.role || "No job title"}</span>
                              </span>
                              <ScoreBar fit={l.fit} engagement={l.engagement} score={l.score} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                  </TableRow>,
                )
              return rows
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
