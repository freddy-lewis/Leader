import { useMemo, useState } from "react"
import { Building2Icon, PencilIcon, UserIcon, UserPlusIcon, XIcon } from "lucide-react"
import { toast } from "react-toastify"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PersonSheet } from "@/components/person-sheet"
import { api } from "@/lib/api"
import type { LeaderEvent } from "@/lib/events"
import { TEAM_INFO } from "@/lib/feature-info"
import { isOrganisation, usePeople, type Person } from "@/lib/people"
import { daysSince, dueOf, isOpenStage, money, STAGES, useAccountPipeline, useCurrency, useTeam, type Stage } from "@/lib/pipeline"
import { href, orgHref } from "@/lib/router"
import { scoreAccounts, scoreLeads, useIcp } from "@/lib/scoring"
import { planAssignment, useViewingAs, type Owned } from "@/lib/team"
import { PageHeader } from "@/pages/events-page"

const OPEN_STAGES = STAGES.filter((s) => !s.closed)
const NONE = "__none"

/**
 * Team: who's on it, what each person owns and has due, what nobody owns yet, and Hot
 * accounts with no owner. Owners are names, not logins: Leader runs on one computer.
 */
export function TeamPage({ events }: { events: LeaderEvent[] }) {
  const { people, error } = usePeople()
  const [peopleState, setPeopleState] = useState<Person[] | null>(null)
  const all = peopleState ?? people
  const { accounts, update: updateAccount } = useAccountPipeline()
  const { team, roles, loaded, save } = useTeam()
  const [viewingAs, setViewingAs] = useViewingAs()
  const { icp } = useIcp()
  const { currency } = useCurrency()
  const [selected, setSelected] = useState<Person | null>(null)
  const [assigning, setAssigning] = useState(false)

  const owned = useMemo<Owned[]>(() => {
    const out: Owned[] = []
    for (const p of all ?? [])
      if (p.pipeline && !p.doNotContact)
        out.push({ kind: "person", id: p.id, name: p.name, company: isOrganisation(p.company) ? p.company : "", ...p.pipeline, open: isOpenStage(p.pipeline.stage), value: p.pipeline.value ?? null })
    for (const a of accounts?.values() ?? [])
      out.push({ kind: "account", id: a.company, name: a.company, company: a.company, stage: a.stage, open: isOpenStage(a.stage), owner: a.owner, followUp: a.followUp, value: a.value, updatedAt: a.updatedAt })
    return out
  }, [all, accounts])

  const hotAccounts = useMemo(
    () => (all && icp ? scoreAccounts(scoreLeads(all, events, icp)).filter((a) => a.tier === "Hot") : []),
    [all, events, icp],
  )
  const uncovered = hotAccounts.filter((a) => !accounts?.get(a.company.toLowerCase())?.owner)
  const unowned = owned.filter((o) => o.open && !o.owner)
  // Owners no longer on the team still own things; show them so the work can be moved.
  const former = [...new Set(owned.filter((o) => o.owner && !team.includes(o.owner)).map((o) => o.owner))].sort()

  function updatePerson(p: Person) {
    setPeopleState((all ?? []).map((x) => (x.id === p.id ? p : x)))
    setSelected(p)
  }

  /** Give entries to owners: one request per person or account. */
  async function giveTo(plan: Map<string, string>) {
    const next = new Map((all ?? []).map((p) => [p.id, p]))
    for (const [key, owner] of plan) {
      const [kind, ...rest] = key.split(":")
      const id = rest.join(":")
      if (kind === "account") await updateAccount(id, { owner })
      else next.set(id, await api<Person>("PUT", `/pipeline/people/${id}`, { owner }))
    }
    setPeopleState([...next.values()])
  }

  /** Rename a member, and move what they own to the new name. */
  async function rename(from: string, to: string) {
    const name = to.replace(/\s+/g, " ").trim()
    if (!name || name === from) return
    if (team.some((m) => m.toLowerCase() === name.toLowerCase() && m !== from)) return void toast.error(`${name} is already on the team.`)
    const theirs = owned.filter((o) => o.owner === from)
    await save(
      team.map((m) => (m === from ? name : m)),
      Object.fromEntries(Object.entries(roles).map(([m, r]) => [m === from ? name : m, r])),
    )
    await giveTo(new Map(theirs.map((o) => [`${o.kind}:${o.id}`, name])))
    if (viewingAs === from) setViewingAs(name)
    toast.success(theirs.length ? `Renamed, and moved ${theirs.length} to ${name}` : "Renamed")
  }

  async function remove(member: string) {
    const theirs = owned.filter((o) => o.owner === member && o.open).length
    await save(team.filter((m) => m !== member))
    if (viewingAs === member) setViewingAs("")
    toast.success(theirs ? `${member} removed. Their ${theirs} open ${theirs === 1 ? "entry is" : "entries are"} listed under Not on the team.` : `${member} removed`)
  }

  const header = <PageHeader title="My team" info={TEAM_INFO} description="Who follows up leads and accounts, what each of you owns, and what nobody has picked up yet." />
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </div>
    )
  if (!all || !accounts || !loaded)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-6">
      {header}

      <AddMember team={team} onAdd={async (name, role) => {
        await save([...team, name], { ...roles, [name]: role })
        if (!team.length && !viewingAs) setViewingAs(name)
        toast.success(`${name} added`)
      }} />

      {!team.length && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Add the people who follow up leads and accounts. They’re offered as owners everywhere, and “Viewing as” in the sidebar opens Today and Follow-ups on
          their own list. They don’t sign in or get emails: Leader stays on this computer.
        </p>
      )}

      {team.length > 0 && (
        <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {team.map((m) => (
            <MemberCard
              key={m}
              name={m}
              role={roles[m] ?? ""}
              entries={owned.filter((o) => o.owner === m)}
              currency={currency}
              viewing={viewingAs === m}
              onView={() => setViewingAs(viewingAs === m ? "" : m)}
              onRename={(to) => rename(m, to)}
              onRole={(role) => save(team, { ...roles, [m]: role })}
              onRemove={() => remove(m)}
            />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium">Nobody owns these</h2>
            <p className="text-sm text-muted-foreground">
              {unowned.length
                ? `${count(unowned.filter((o) => o.kind === "person").length, "person", "people")} and ${count(unowned.filter((o) => o.kind === "account").length, "company", "companies")} in the pipeline with no owner.`
                : "Everything open in the pipeline has an owner."}
            </p>
          </div>
          {unowned.length > 0 && (
            <Button size="sm" disabled={!team.length} onClick={() => setAssigning(true)} title={team.length ? undefined : "Add your team first"}>
              <UserPlusIcon />
              Assign {unowned.length}
            </Button>
          )}
        </div>
        {unowned.length > 0 && (
          <EntryList entries={unowned.slice(0, 12)} more={unowned.length - 12} onPerson={(id) => setSelected(all.find((p) => p.id === id) ?? null)} />
        )}
      </section>

      {former.map((f) => (
        <section key={f} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-medium">Not on the team: {f}</h2>
              <p className="text-sm text-muted-foreground">Still owns {count(owned.filter((o) => o.owner === f).length, "entry", "entries")}.</p>
            </div>
            {team.length > 0 && (
              <Select
                value={NONE}
                onValueChange={async (to) => {
                  const theirs = owned.filter((o) => o.owner === f)
                  await giveTo(new Map(theirs.map((o) => [`${o.kind}:${o.id}`, to])))
                  toast.success(`Moved ${theirs.length} to ${to}`)
                }}
              >
                <SelectTrigger size="sm" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE} disabled>
                    Move all to…
                  </SelectItem>
                  {team.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </section>
      ))}

      <section className="flex flex-col gap-2">
        <div>
          <h2 className="text-base font-medium">Hot accounts with no owner</h2>
          <p className="text-sm text-muted-foreground">
            {uncovered.length
              ? `${uncovered.length} of ${hotAccounts.length} Hot accounts. Picking an owner adds the company to the pipeline at To contact.`
              : hotAccounts.length
                ? `All ${hotAccounts.length} Hot accounts have an owner.`
                : "No Hot accounts yet."}
          </p>
        </div>
        {uncovered.length > 0 && (
          <ul className="rounded-lg border">
            {uncovered.slice(0, 15).map((a) => (
              <li key={a.company} className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-2 last:border-b-0">
                <div className="min-w-0">
                  <a href={orgHref(a.company)} className="font-medium hover:underline">
                    {a.company}
                  </a>
                  <span className="ml-2 text-sm text-muted-foreground">
                    {a.score} · {count(a.people.length, "person", "people")}
                    {a.champions.length ? ` · ${count(a.champions.length, "champion", "champions")}` : ""}
                  </span>
                </div>
                <Select
                  value={NONE}
                  disabled={!team.length}
                  onValueChange={async (owner) => {
                    await updateAccount(a.company, accounts.get(a.company.toLowerCase()) ? { owner } : { stage: "toContact", owner })
                    toast.success(`${a.company} → ${owner}`)
                  }}
                >
                  <SelectTrigger size="sm" className="w-40" aria-label={`Owner for ${a.company}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE} disabled>
                      {team.length ? "Pick an owner" : "Add your team first"}
                    </SelectItem>
                    {team.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            ))}
            {uncovered.length > 15 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                {uncovered.length - 15} more on <a href={href("/accounts")} className="underline">Accounts</a>
              </li>
            )}
          </ul>
        )}
      </section>

      <AssignDialog open={assigning} onOpenChange={setAssigning} team={team} unowned={unowned} owned={owned} onAssign={giveTo} />

      <PersonSheet person={selected} onOpenChange={(o) => !o && setSelected(null)} onUpdated={updatePerson} events={events} people={all} />
    </div>
  )
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`

function AddMember({ team, onAdd }: { team: string[]; onAdd: (name: string, role: string) => Promise<void> }) {
  const [name, setName] = useState("")
  const [role, setRole] = useState("")
  const clean = name.replace(/\s+/g, " ").trim()
  const taken = team.some((m) => m.toLowerCase() === clean.toLowerCase())
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!clean || taken) return
        try {
          await onAdd(clean, role.trim())
          setName("")
          setRole("")
        } catch (err) {
          toast.error(`Couldn’t add them: ${(err as Error).message}`)
        }
      }}
    >
      <Input className="w-52" placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      <Input className="w-52" placeholder="Role, e.g. Sales (optional)" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} maxLength={40} />
      <Button type="submit" variant="outline" disabled={!clean || taken}>
        <UserPlusIcon />
        Add to team
      </Button>
      {taken && <span className="text-sm text-muted-foreground">Already on the team.</span>}
    </form>
  )
}

function MemberCard({
  name,
  role,
  entries,
  currency,
  viewing,
  onView,
  onRename,
  onRole,
  onRemove,
}: {
  name: string
  role: string
  entries: Owned[]
  currency: Parameters<typeof money>[1]
  viewing: boolean
  onView: () => void
  onRename: (to: string) => Promise<void>
  onRole: (role: string) => Promise<void>
  onRemove: () => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(name)
  const [draftRole, setDraftRole] = useState(role)
  const open = entries.filter((e) => e.open)
  const due = open.filter((e) => ["overdue", "today"].includes(dueOf(e.followUp) ?? ""))
  const overdue = open.filter((e) => dueOf(e.followUp) === "overdue").length
  const won = entries.filter((e) => e.stage === "won")
  const wonValue = won.reduce((s, e) => s + (e.value ?? 0), 0)
  const pipelineValue = open.filter((e) => e.stage === "opportunity").reduce((s, e) => s + (e.value ?? 0), 0)
  const last = entries.map((e) => e.updatedAt).sort().at(-1)
  const quiet = open.filter((e) => daysSince(e.updatedAt) >= 21).length

  return (
    <div className={`flex flex-col gap-3 rounded-lg border p-4 ${viewing ? "border-primary" : ""}`}>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              if (draftRole.trim() !== role) await onRole(draftRole.trim())
              await onRename(draftName)
              setEditing(false)
            } catch (err) {
              toast.error(`Couldn’t save: ${(err as Error).message}`)
            }
          }}
        >
          <Input value={draftName} onChange={(e) => setDraftName(e.target.value)} aria-label="Name" maxLength={60} />
          <Input value={draftRole} onChange={(e) => setDraftRole(e.target.value)} aria-label="Role" placeholder="Role (optional)" maxLength={40} />
          <p className="text-xs text-muted-foreground">Renaming moves everything {name} owns to the new name.</p>
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{name}</span>
              {viewing && <Badge variant="secondary">You</Badge>}
            </div>
            {role && <div className="text-sm text-muted-foreground">{role}</div>}
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label={`Edit ${name}`}
              onClick={() => {
                setDraftName(name)
                setDraftRole(role)
                setEditing(true)
              }}
            >
              <PencilIcon />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label={`Remove ${name}`}
              onClick={() => {
                if (!open.length || confirm(`Remove ${name}? Their ${open.length} open entries keep their name until you move them.`)) void onRemove()
              }}
            >
              <XIcon />
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Open" value={open.length} />
        <Stat label="Due now" value={due.length} tone={overdue ? "text-destructive" : undefined} hint={overdue ? `${overdue} overdue` : undefined} />
        <Stat label="Won" value={won.length} hint={wonValue ? money(wonValue, currency, true) : undefined} />
      </div>

      {open.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {OPEN_STAGES.map((s) => {
            const n = open.filter((e) => e.stage === (s.value as Stage)).length
            return n ? (
              <Badge key={s.value} variant="outline" className="font-normal">
                {s.label} {n}
              </Badge>
            ) : null
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {[
          `${count(open.filter((e) => e.kind === "person").length, "person", "people")}, ${count(open.filter((e) => e.kind === "account").length, "company", "companies")}`,
          pipelineValue ? `${money(pipelineValue, currency, true)} in opportunities` : "",
          quiet ? `${quiet} gone quiet` : "",
          last ? `last update ${ago(last)}` : "nothing yet",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={viewing ? "secondary" : "outline"} onClick={onView}>
          {viewing ? "Stop viewing as" : `View as ${name}`}
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <a href={href("/today")} onClick={() => !viewing && onView()}>
            Their Today
          </a>
        </Button>
      </div>
    </div>
  )
}

function Stat({ label, value, tone, hint }: { label: string; value: number; tone?: string; hint?: string }) {
  return (
    <div className="rounded-md bg-muted/40 px-2 py-1.5">
      <div className={`text-lg font-semibold tabular-nums ${tone ?? ""}`}>{value.toLocaleString("en-GB")}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {hint && <div className={`text-xs ${tone ?? "text-muted-foreground"}`}>{hint}</div>}
    </div>
  )
}

function ago(iso: string) {
  const d = daysSince(iso)
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`
}

function EntryList({ entries, more, onPerson }: { entries: Owned[]; more: number; onPerson: (id: string) => void }) {
  return (
    <ul className="rounded-lg border">
      {entries.map((e) => (
        <li key={`${e.kind}:${e.id}`} className="flex items-center justify-between gap-3 border-b px-3 py-2 text-sm last:border-b-0">
          {e.kind === "person" ? (
            <button type="button" className="flex min-w-0 items-center gap-2 text-left hover:underline" onClick={() => onPerson(e.id)}>
              <UserIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">
                {e.name}
                {e.company && <span className="text-muted-foreground"> · {e.company}</span>}
              </span>
            </button>
          ) : (
            <a href={orgHref(e.name)} className="flex min-w-0 items-center gap-2 hover:underline">
              <Building2Icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{e.name}</span>
            </a>
          )}
          <span className="shrink-0 text-muted-foreground">{STAGES.find((s) => s.value === e.stage)?.label}</span>
        </li>
      ))}
      {more > 0 && <li className="px-3 py-2 text-sm text-muted-foreground">and {more} more</li>}
    </ul>
  )
}

/** Share out everything open with no owner: by company first, then evenly. Shows the split before saving. */
function AssignDialog({
  open,
  onOpenChange,
  team,
  unowned,
  owned,
  onAssign,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  team: string[]
  unowned: Owned[]
  owned: Owned[]
  onAssign: (plan: Map<string, string>) => Promise<void>
}) {
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const members = useMemo(() => team.filter((m) => !left.has(m)), [team, left])
  const plan = useMemo(() => planAssignment(unowned, members, owned), [unowned, members, owned])
  const split = members.map((m) => ({ m, n: [...plan.values()].filter((v) => v === m).length }))

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign {unowned.length} with no owner</DialogTitle>
          <DialogDescription>
            Someone at a company a teammate already owns goes to that teammate, so each company has one owner. The rest are shared out evenly, starting with whoever
            has least on their plate. Their stages and dates don’t change.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1.5">
          {team.map((m) => (
            <li key={m} className="flex items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!left.has(m)}
                  onChange={(e) => {
                    const next = new Set(left)
                    if (e.target.checked) next.delete(m)
                    else next.add(m)
                    setLeft(next)
                  }}
                />
                {m}
              </label>
              <span className="tabular-nums text-muted-foreground">{split.find((s) => s.m === m)?.n ?? 0}</span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={busy || !members.length}
            onClick={async () => {
              setBusy(true)
              try {
                await onAssign(plan)
                toast.success(`Assigned ${plan.size}`)
                onOpenChange(false)
              } catch (err) {
                toast.error(`Couldn’t assign them all: ${(err as Error).message}`)
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? "Assigning…" : `Assign ${plan.size}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
