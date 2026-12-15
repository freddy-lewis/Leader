import { isOrganisation } from "@/lib/people"
import { isOpenStage, stageLabel, type AccountEntry } from "@/lib/pipeline"
import type { Account, Lead, Tier } from "@/lib/scoring"

/**
 * The event playbook: what sales needs before, during and after one event.
 * Computed in the browser from people, lead and account scores and the pipeline.
 */

export const isWaitlisted = (status: string) => status.startsWith("waitlist")

/** Someone sales should meet: a Hot lead, from a Hot account, or already in the pipeline. */
export interface Priority {
  reasons: string[]
  /** Who should go and say hello: their own pipeline owner, else their company's. */
  owner: string
}

export function priorities(leads: Lead[], accounts: Account[], accountPipeline: Map<string, AccountEntry>) {
  const hotAccounts = new Set(accounts.filter((a) => a.tier === "Hot").map((a) => a.company))
  const out = new Map<string, Priority>()
  for (const l of leads) {
    const p = l.person
    const reasons: string[] = []
    if (l.tier === "Hot") reasons.push("Hot lead")
    if (p.company && hotAccounts.has(p.company)) reasons.push(`Hot account: ${p.company}`)
    if (p.pipeline && isOpenStage(p.pipeline.stage)) reasons.push(`In pipeline: ${stageLabel(p.pipeline.stage)}`)
    const account = p.company ? accountPipeline.get(p.company.toLowerCase()) : undefined
    if (account && isOpenStage(account.stage)) reasons.push(`${p.company} in pipeline: ${stageLabel(account.stage)}`)
    if (reasons.length) out.set(p.id, { reasons, owner: p.pipeline?.owner || account?.owner || "" })
  }
  return out
}

export interface Registrant {
  lead: Lead
  status: string
  checkedIn: boolean
}

/** Everyone registered for the event, with their lead score and status there. */
export function registrants(leads: Lead[], eventId: string): Registrant[] {
  const out: Registrant[] = []
  for (const l of leads) {
    const here = l.person.registrations.filter((r) => r.eventId === eventId)
    if (!here.length) continue
    const status = here.some((r) => r.status === "checked in") ? "checked in" : here.some((r) => !isWaitlisted(r.status)) ? here.find((r) => !isWaitlisted(r.status))!.status : "waitlist"
    out.push({ lead: l, status, checkedIn: status === "checked in" })
  }
  return out.sort((a, b) => b.lead.score - a.lead.score)
}

export interface BriefingAccount {
  company: string
  account: Account | null
  people: Registrant[]
  pipeline: AccountEntry | null
}

/**
 * Companies worth briefing sales on: a Hot or Warm account, someone Hot coming, or already in
 * the pipeline. Hot accounts first, then by how many people are coming.
 */
export function briefing(regs: Registrant[], accounts: Account[], accountPipeline: Map<string, AccountEntry>): BriefingAccount[] {
  const byName = new Map(accounts.map((a) => [a.company, a]))
  const byCompany = new Map<string, Registrant[]>()
  for (const r of regs) {
    const c = r.lead.person.company
    if (isOrganisation(c)) byCompany.set(c, [...(byCompany.get(c) ?? []), r])
  }
  const out: BriefingAccount[] = []
  for (const [company, people] of byCompany) {
    const account = byName.get(company) ?? null
    const pipeline = accountPipeline.get(company.toLowerCase()) ?? null
    const worth = account?.tier === "Hot" || account?.tier === "Warm" || people.some((r) => r.lead.tier === "Hot") || !!pipeline
    if (worth) out.push({ company, account, people, pipeline })
  }
  const rank: Record<Tier, number> = { Hot: 0, Warm: 1, Nurture: 2 }
  return out.sort(
    (a, b) =>
      rank[a.account?.tier ?? "Nurture"] - rank[b.account?.tier ?? "Nurture"] || b.people.length - a.people.length || a.company.localeCompare(b.company),
  )
}

export type FollowTier = "hot" | "warm" | "nurture"
export const FOLLOW_TIERS: { value: FollowTier; tier: Tier; label: string; hint: string }[] = [
  { value: "hot", tier: "Hot", label: "Hot", hint: "A personal note and a meeting ask, and into the pipeline." },
  { value: "warm", tier: "Warm", label: "Warm", hint: "Thanks, with the slides and recording." },
  { value: "nurture", tier: "Nurture", label: "Nurture", hint: "Thanks, and an invite to the next event." },
]

/** Starting text for each tier's follow-up. {first_name}, {event_name}, {next_event_name} and {next_event_date} are filled in. */
export const FOLLOW_TEMPLATES: Record<FollowTier, { subject: string; body: string }> = {
  hot: {
    subject: "Great to see you at {event_name}",
    body: "Hi {first_name},\n\nThanks for coming to {event_name}. It was good to have you there.\n\nI’d love to hear what your team is working on and whether we can help. Would you be up for a 20-minute call next week? Just reply with a time that suits you.\n\nThanks,\nThe e6data team",
  },
  warm: {
    subject: "Slides and recording from {event_name}",
    body: "Hi {first_name},\n\nThanks for coming to {event_name}. The slides and the recording of the talks are now up; reply to this email if you’d like the links.\n\nIf anything from the talks is relevant to what you’re building, we’re happy to talk it through.\n\nThanks,\nThe e6data community",
  },
  nurture: {
    subject: "Thanks for coming to {event_name}",
    body: "Hi {first_name},\n\nThanks for coming to {event_name}. We hope you enjoyed it.\n\nOur next one is {next_event_name} on {next_event_date}. We’d love to see you there.\n\nThanks,\nThe e6data community",
  },
}

/** Who came (a place, not waitlisted), grouped by lead tier, for follow-ups. */
export function attendeesByTier(regs: Registrant[]) {
  const came = regs.filter((r) => !isWaitlisted(r.status))
  return Object.fromEntries(FOLLOW_TIERS.map((t) => [t.value, came.filter((r) => r.lead.tier === t.tier)])) as Record<FollowTier, Registrant[]>
}
