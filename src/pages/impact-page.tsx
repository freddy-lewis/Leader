import { useEffect, useMemo, useState } from "react"
import { ChevronDownIcon, ChevronRightIcon, DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { downloadCsv, toCSV } from "@/lib/csv"
import { formatEventDate, type LeaderEvent } from "@/lib/events"
import { IMPACT_INFO } from "@/lib/feature-info"
import { eventImpact, MODELS, totals, weightOf, type Model, type PipelineHistory, type Tally } from "@/lib/impact"
import { usePeople } from "@/lib/people"
import { CURRENCIES, money, useCurrency, type Currency } from "@/lib/pipeline"
import { eventHref, orgHref } from "@/lib/router"
import { scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { PageHeader } from "@/pages/events-page"

const WINDOWS = [90, 180, 365]
const MILESTONE_LABEL = { meeting: "Meeting", opportunity: "Opportunity", won: "Won" } as const
const n = (x: number) => x.toLocaleString("en-GB")

const SUMMARY: Record<Model, string> = {
  influenced: "influenced",
  first: "sourced (first touch)",
  last: "last touched",
  even: "credited (even split)",
}

/**
 * Event impact: for each past event, who it reached and the meetings, opportunities and
 * won deals it sourced or influenced. Computed in the browser.
 */
export function ImpactPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const { icp } = useIcp()
  const { currency, save: saveCurrency } = useCurrency()
  const [history, setHistory] = useState<PipelineHistory | null>(null)
  const [windowDays, setWindowDays] = useState(180)
  const [model, setModel] = useState<Model>("influenced")
  const [open, setOpen] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    api<PipelineHistory>("GET", "/pipeline/history")
      .then((h) => !cancelled && setHistory(h))
      .catch(() => !cancelled && setHistory({ people: [], accounts: [] }))
    return () => {
      cancelled = true
    }
  }, [])

  const impacts = useMemo(() => {
    if (!people || !icp || !history) return null
    const leads = scoreLeads(people, events, icp)
    const hot = new Set(scoreAccounts(leads).filter((a) => a.tier === "Hot").map((a) => a.company))
    return eventImpact(people, events, leads, history, hot, windowDays)
  }, [people, events, icp, history, windowDays])

  const sourcedOnly = model === "first"
  const total = impacts ? totals(impacts, model) : null
  /** Even split gives shares: one decimal when it isn't a whole number. */
  const count = (x: number) => (Number.isInteger(x) ? n(x) : x.toFixed(1))
  const fmt = (v: number) => (v ? money(v, currency, true) : "")
  const cell = (t: Tally, m: "meeting" | "opportunity" | "won") => {
    const c = t[m]
    const value = m === "opportunity" ? t.opportunityValue : m === "won" ? t.wonValue : 0
    if (!c) return <span className="text-muted-foreground">—</span>
    return (
      <span>
        <span className="font-medium tabular-nums">{count(c)}</span>
        {value > 0 && <span className="block text-xs text-muted-foreground tabular-nums">{fmt(value)}</span>}
      </span>
    )
  }

  function exportCsv() {
    if (!impacts) return
    downloadCsv(
      "leader-event-impact.csv",
      toCSV(
        [
          "event",
          "date",
          "came",
          "new_people",
          "hot_leads",
          "decision_makers",
          "companies",
          "new_companies",
          "hot_companies",
          "via_guest_invite",
          "found_via",
          ...MODELS.flatMap((m) => [`${m.value}_meetings`, `${m.value}_opportunities`, `${m.value}_opportunity_value`, `${m.value}_won`, `${m.value}_won_value`]),
          "currency",
        ],
        impacts.map((i) => [
          i.event.name,
          i.event.date ?? "",
          String(i.came),
          String(i.newPeople),
          String(i.hotLeads),
          String(i.decisionMakers),
          String(i.companies),
          String(i.newCompanies),
          i.hotCompanies.join("; "),
          String(i.viaInvite),
          i.channels.map((c) => `${c.source} ${c.people}`).join("; "),
          ...MODELS.map((m) => i.byModel[m.value]).flatMap((t) => [t.meeting, t.opportunity, t.opportunityValue, t.won, t.wonValue].map((x) => String(Math.round(x * 100) / 100))),
          currency,
        ]),
      ),
    )
  }

  const header = (
    <PageHeader
      title="Event impact"
      info={IMPACT_INFO}
      description="What each event did for sales: who it reached, and the meetings, opportunities and deals that followed."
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
  if (!impacts || !total)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const anyPipeline = total.meeting + total.opportunity + total.won > 0

  return (
    <div className="flex flex-col gap-4">
      {header}

      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={model} onValueChange={(v) => v && setModel(v as Model)} aria-label="Credit model">
          {MODELS.map((m) => (
            <ToggleGroupItem key={m.value} value={m.value} title={m.hint}>
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Select value={String(windowDays)} onValueChange={(v) => setWindowDays(Number(v))} disabled={sourcedOnly}>
          <SelectTrigger size="sm" className="w-44" aria-label="Window">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WINDOWS.map((w) => (
              <SelectItem key={w} value={String(w)}>
                Within {w} days before
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={currency} onValueChange={(v) => void saveCurrency(v as Currency)}>
          <SelectTrigger size="sm" className="w-44" aria-label="Currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CURRENCIES.map((c) => (
              <SelectItem key={c.code} value={c.code}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv}>
          <DownloadIcon />
          Export
        </Button>
      </div>

      <p className="text-sm" role="status">
        {anyPipeline ? (
          <>
            Across {n(impacts.length)} past events, {SUMMARY[model]}: <strong>{n(total.meeting)}</strong>{" "}
            {total.meeting === 1 ? "meeting" : "meetings"}, <strong>{n(total.opportunity)}</strong>{" "}
            {total.opportunity === 1 ? "opportunity" : "opportunities"}
            {total.opportunityValue > 0 && ` worth ${money(total.opportunityValue, currency)}`} and <strong>{n(total.won)}</strong> won
            {total.wonValue > 0 && ` worth ${money(total.wonValue, currency)}`}. Each deal counts once in this line
            {model === "influenced" ? ", though several events can share the credit below." : model === "even" ? "; events below get equal shares of each, so they add up to it." : "; one event below gets each."}
          </>
        ) : (
          <span className="text-muted-foreground">
            No meetings or deals yet. Move people and companies along the pipeline (their profile, Accounts or Follow-ups) and this fills in
            by itself. Reach is below already.
          </span>
        )}
      </p>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="min-w-[1000px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Event</TableHead>
              <TableHead className="text-right">Came</TableHead>
              <TableHead className="text-right" title="Their first event">
                New
              </TableHead>
              <TableHead className="text-right">Hot leads</TableHead>
              <TableHead className="text-right" title="Manager or Executive/Founder">
                Decision-makers
              </TableHead>
              <TableHead className="text-right" title="Companies (first time any of their people came)">
                Companies (new)
              </TableHead>
              <TableHead className="text-right">Meetings</TableHead>
              <TableHead className="text-right">Opportunities</TableHead>
              <TableHead className="text-right">Won</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {impacts.flatMap((i) => {
              const t = i.byModel[model]
              const isOpen = open.has(i.event.id)
              // One line per deal, at the furthest step it reached (credits come furthest first).
              const furthest = new Map<string, (typeof i.credits)[number]>()
              for (const c of i.credits) if (weightOf(c, model) && !furthest.has(`${c.kind}|${c.key}`)) furthest.set(`${c.kind}|${c.key}`, c)
              const credits = [...furthest.values()]
              const rows = [
                <TableRow
                  key={i.event.id}
                  className="cursor-pointer"
                  aria-expanded={isOpen}
                  onClick={() => {
                    const next = new Set(open)
                    if (isOpen) next.delete(i.event.id)
                    else next.add(i.event.id)
                    setOpen(next)
                  }}
                >
                  <TableCell className="max-w-80 align-top whitespace-normal">
                    <div className="flex items-start gap-1.5">
                      {isOpen ? <ChevronDownIcon className="mt-0.5 size-4 shrink-0" /> : <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      <div>
                        <a href={eventHref(i.event.id)} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">
                          {i.event.name}
                        </a>
                        <div className="text-xs text-muted-foreground">{formatEventDate(i.event)}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{n(i.came)}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{n(i.newPeople)}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{i.hotLeads || "—"}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{i.decisionMakers || "—"}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {n(i.companies)} <span className="text-muted-foreground">({n(i.newCompanies)})</span>
                  </TableCell>
                  <TableCell className="text-right align-top">{cell(t, "meeting")}</TableCell>
                  <TableCell className="text-right align-top">{cell(t, "opportunity")}</TableCell>
                  <TableCell className="text-right align-top">{cell(t, "won")}</TableCell>
                </TableRow>,
              ]
              if (isOpen)
                rows.push(
                  <TableRow key={`${i.event.id}-detail`} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={9} className="px-4 py-3 whitespace-normal">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div>
                          <h3 className="mb-1.5 text-sm font-medium">Deals credited</h3>
                          {credits.length ? (
                            <ul className="flex flex-col gap-1 text-sm">
                              {credits.map((c, k) => (
                                <li key={k}>
                                  <span className="font-medium">{MILESTONE_LABEL[c.milestone]}</span>
                                  {": "}
                                  {c.kind === "account" ? (
                                    <a href={orgHref(c.company)} className="hover:text-primary hover:underline">
                                      {c.name}
                                    </a>
                                  ) : (
                                    <>
                                      {c.name}
                                      {c.company && <span className="text-muted-foreground"> ({c.company})</span>}
                                    </>
                                  )}
                                  {c.value ? <span className="text-muted-foreground"> · {money(c.value, currency)}</span> : null}
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · {new Date(c.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                                    {c.sourced ? " · sourced here" : ""}
                                    {model === "even" && c.share < 1 ? ` · ${Math.round(c.share * 100)}% share` : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-muted-foreground">None yet.</p>
                          )}
                        </div>
                        <div>
                          <h3 className="mb-1.5 text-sm font-medium">How they found it</h3>
                          {i.channels.length || i.viaInvite ? (
                            <p className="text-sm">
                              {[...i.channels.slice(0, 8).map((c) => `${c.source} ${n(c.people)}`), ...(i.viaInvite ? [`another guest’s invite ${n(i.viaInvite)}`] : [])].join(" · ")}
                            </p>
                          ) : (
                            <p className="text-sm text-muted-foreground">This guest list doesn’t say.</p>
                          )}
                        </div>
                        <div>
                          <h3 className="mb-1.5 text-sm font-medium">Hot accounts in the room</h3>
                          {i.hotCompanies.length ? (
                            <p className="text-sm">
                              {i.hotCompanies.map((c, k) => (
                                <span key={c}>
                                  {k > 0 && ", "}
                                  <a href={orgHref(c)} className="hover:text-primary hover:underline">
                                    {c}
                                  </a>
                                </span>
                              ))}
                            </p>
                          ) : (
                            <p className="text-sm text-muted-foreground">None.</p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>,
                )
              return rows
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
