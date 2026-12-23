import { useMemo, useState } from "react"
import { Building2Icon, ChevronDownIcon, ChevronRightIcon, UserIcon, UsersRoundIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PersonSheet } from "@/components/person-sheet"
import { FollowUp, PipelineFields, StageBadge } from "@/components/pipeline-fields"
import { api } from "@/lib/api"
import { getViewingAs, useViewingAs } from "@/lib/team"
import type { LeaderEvent } from "@/lib/events"
import { FOLLOW_UPS_INFO } from "@/lib/feature-info"
import { allTags, usePeople, type Person } from "@/lib/people"
import { daysSince, dueOf, isOpenStage, STAGES, useAccountPipeline, useTeam, type AccountEntry, type Stage } from "@/lib/pipeline"
import { href, orgHref } from "@/lib/router"
import { scoreLeads, useIcp } from "@/lib/scoring"
import { PageHeader } from "@/pages/events-page"

const STUCK_DAYS = 21
const ALL = "__all"
const UNASSIGNED = "__unassigned"

/** One thing to follow up: a person or an account. */
type Item =
  | { kind: "person"; key: string; name: string; detail: string; stage: Stage; owner: string; followUp: string | null; updatedAt: string; person: Person }
  | { kind: "account"; key: string; name: string; detail: string; stage: Stage; owner: string; followUp: string | null; updatedAt: string; account: AccountEntry }

/**
 * Follow-ups: the sales pipeline's to-do list. What's due, what's coming up, what's
 * stuck, and Hot leads nobody has picked up. Filter by owner.
 */
export function FollowUpsPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { accounts, update: updateAccount } = useAccountPipeline()
  const { team } = useTeam()
  const { icp } = useIcp()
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
  const [showLater, setShowLater] = useState(false)

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    for (const p of all ?? [])
      // Asked not to be contacted: no follow-ups for them.
      if (p.pipeline && !p.doNotContact)
        out.push({ kind: "person", key: p.id, name: p.name, detail: [p.role, p.organisation].filter(Boolean).join(" at "), ...p.pipeline, person: p })
    for (const a of accounts?.values() ?? [])
      out.push({ kind: "account", key: `a:${a.company}`, name: a.company, detail: "Account", stage: a.stage, owner: a.owner, followUp: a.followUp, updatedAt: a.updatedAt, account: a })
    return out.filter((i) => owner === ALL || (owner === UNASSIGNED ? !i.owner : i.owner === owner))
  }, [all, accounts, owner])

  const open = items.filter((i) => isOpenStage(i.stage))
  const byDate = (a: Item, b: Item) => (a.followUp ?? "9999").localeCompare(b.followUp ?? "9999") || a.name.localeCompare(b.name)
  const dueNow = open.filter((i) => ["overdue", "today"].includes(dueOf(i.followUp) ?? "")).sort(byDate)
  const thisWeek = open.filter((i) => dueOf(i.followUp) === "week").sort(byDate)
  const stuck = open
    .filter((i) => daysSince(i.updatedAt) >= STUCK_DAYS && !["overdue", "today", "week"].includes(dueOf(i.followUp) ?? ""))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
  // Booked for after this week and not gone quiet: nothing to do yet.
  const later = open.filter((i) => dueOf(i.followUp) === "later" && !stuck.includes(i)).sort(byDate)
  const unpicked = useMemo(
    () =>
      all && icp && owner === ALL
        ? scoreLeads(all, events, icp)
            .filter((l) => l.tier === "Hot" && !l.person.pipeline)
            .sort((a, b) => b.score - a.score)
        : [],
    [all, events, icp, owner],
  )
  const funnel = STAGES.map((s) => ({
    ...s,
    people: items.filter((i) => i.kind === "person" && i.stage === s.value).length,
    accounts: items.filter((i) => i.kind === "account" && i.stage === s.value).length,
  }))

  function update(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected(p)
  }

  async function pickUp(p: Person) {
    update(await api<Person>("PUT", `/pipeline/people/${p.id}`, owner === ALL ? {} : { owner }))
    setSelected(null)
  }

  const header = (
    <PageHeader title="Follow-ups" info={FOLLOW_UPS_INFO} description="Your sales pipeline’s to-do list: who to follow up today, what’s coming up, and what’s gone quiet." action={
        <Button variant="outline" size="sm" asChild>
          <a href={href("/team")}>
            <UsersRoundIcon />
            My team{team.length ? ` · ${team.length}` : ""}
          </a>
        </Button>
      } />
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
  if (!all || !accounts)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  const row = (i: Item) => (
    <li key={i.key} className="border-b last:border-b-0">
      <button
        type="button"
        className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
        onClick={() => (i.kind === "person" ? setSelected(i.person) : setOpenAccount(openAccount === i.key ? null : i.key))}
        aria-expanded={i.kind === "account" ? openAccount === i.key : undefined}
      >
        <span className="flex min-w-0 items-start gap-2">
          {i.kind === "person" ? (
            <UserIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          ) : openAccount === i.key ? (
            <ChevronDownIcon className="mt-0.5 size-4 shrink-0" />
          ) : (
            <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium">
              {i.kind === "account" && <Building2Icon className="size-3.5 text-muted-foreground" />}
              {i.name || "No name"}
            </span>
            <span className="block truncate text-xs text-muted-foreground">{i.detail}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <StageBadge stage={i.stage} />
          <span className="text-xs">{i.owner || <span className="text-muted-foreground">No owner</span>}</span>
          {i.followUp ? <FollowUp date={i.followUp} /> : <span className="text-xs text-muted-foreground">Last change {daysSince(i.updatedAt)} days ago</span>}
        </span>
      </button>
      {i.kind === "account" && openAccount === i.key && (
        <div className="flex flex-col gap-2 px-3 pb-3 pl-9">
          <a href={orgHref(i.account.company)} className="text-xs text-primary hover:underline">
            Everyone at {i.account.company}
          </a>
          <PipelineFields entry={i.account} history={i.account.history} onChange={(c) => updateAccount(i.account.company, c)} />
        </div>
      )}
    </li>
  )

  const section = (title: string, list: Item[], empty: string, note?: string) => (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">
        {title} <span className="font-normal text-muted-foreground">· {list.length}</span>
      </h2>
      {note && <p className="-mt-1 text-xs text-muted-foreground">{note}</p>}
      {list.length ? <ul className="rounded-xl border bg-card text-sm">{list.map(row)}</ul> : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  )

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
        tagSuggestions={allTags(all)}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Select value={owner} onValueChange={setOwner}>
          <SelectTrigger size="sm" className="w-48" aria-label="Owner">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Everyone’s</SelectItem>
            <SelectItem value={UNASSIGNED}>No owner</SelectItem>
            {team.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground">
          {funnel
            .filter((f) => f.people || f.accounts)
            .map((f) => `${f.label} ${[f.people ? String(f.people) : "", f.accounts ? `${f.accounts} ${f.accounts === 1 ? "account" : "accounts"}` : ""].filter(Boolean).join(" + ")}`)
            .join(" · ") || "Nothing in the pipeline yet. Add leads from the Leads page, or open someone and set a stage."}
        </p>
      </div>

      {section("Due now", dueNow, "Nothing due. Nice.", "Overdue and due today.")}
      {section("Coming up this week", thisWeek, "Nothing due in the next 7 days.")}
      {later.length > 0 &&
        (showLater ? (
          section("Later", later, "")
        ) : (
          <Button variant="outline" size="sm" className="self-start" onClick={() => setShowLater(true)}>
            Show {later.length} booked for later
          </Button>
        ))}
      {section("Gone quiet", stuck, "Nothing stuck.", `Open for ${STUCK_DAYS}+ days since the last change, with no follow-up booked this week.`)}

      {owner === ALL && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">
            Hot leads nobody has picked up <span className="font-normal text-muted-foreground">· {unpicked.length}</span>
          </h2>
          {unpicked.length ? (
            <ul className="rounded-xl border bg-card text-sm">
              {unpicked.slice(0, 15).map((l) => (
                <li key={l.person.id} className="flex items-center justify-between gap-3 border-b px-3 py-2.5 last:border-b-0">
                  <button type="button" className="min-w-0 text-left hover:text-primary" onClick={() => setSelected(l.person)}>
                    <span className="font-medium">{l.person.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[l.person.role, l.person.organisation].filter(Boolean).join(" at ")} · score {l.score}
                    </span>
                  </button>
                  <Button size="sm" variant="outline" onClick={() => void pickUp(l.person)}>
                    Add to pipeline
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Every Hot lead is in the pipeline.</p>
          )}
          {unpicked.length > 15 && (
            <a href="#/leads" className="text-sm text-primary hover:underline">
              See all {unpicked.length} on Leads
            </a>
          )}
        </section>
      )}
    </div>
  )
}
