import { useEffect, useState } from "react"

import { api } from "@/lib/api"
import { withDefaultOwner } from "@/lib/team"
import { todayISO } from "@/lib/events"

/**
 * The sales pipeline, kept in Leader (no CRM): a stage, an owner and a follow-up
 * date per person and per account. Changes are logged on the server.
 */

export type Stage = "toContact" | "contacted" | "meeting" | "opportunity" | "won" | "lost" | "notNow"

export const STAGES: { value: Stage; label: string; closed?: boolean }[] = [
  { value: "toContact", label: "To contact" },
  { value: "contacted", label: "Contacted" },
  { value: "meeting", label: "Meeting" },
  { value: "opportunity", label: "Opportunity" },
  { value: "won", label: "Won", closed: true },
  { value: "lost", label: "Lost", closed: true },
  { value: "notNow", label: "Not now", closed: true },
]
export const stageLabel = (s: Stage) => STAGES.find((x) => x.value === s)?.label ?? s
export const isOpenStage = (s: Stage) => !STAGES.find((x) => x.value === s)?.closed

export interface HistoryItem {
  stage: Stage | null
  owner: string
  followUp: string | null
  value: number | null
  note: string
  at: string
}

export interface AccountEntry {
  company: string
  stage: Stage
  owner: string
  followUp: string | null
  value: number | null
  updatedAt: string
  history: HistoryItem[]
}

/** What to send when changing an entry. stage null takes it out of the pipeline. */
export interface PipelineChange {
  stage?: Stage | null
  owner?: string
  followUp?: string | null
  value?: number | null
  note?: string
}

export type Due = "overdue" | "today" | "week" | "later" | null
/** How soon a follow-up is due. */
export function dueOf(followUp: string | null): Due {
  if (!followUp) return null
  const today = todayISO()
  if (followUp < today) return "overdue"
  if (followUp === today) return "today"
  const week = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10)
  return followUp <= week ? "week" : "later"
}

/** Days since an ISO time. */
export const daysSince = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)

/** The team members who can own leads (the "team" setting). */
export function useTeam() {
  const [team, setTeam] = useState<string[]>([])
  /** What each member does ("Sales", "Partnerships"…), by name; optional. */
  const [roles, setRoles] = useState<Record<string, string>>({})
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let cancelled = false
    const load = () =>
      api<{ value: TeamSetting | null }>("GET", "/settings/team")
        .then((r) => {
          if (cancelled) return
          setTeam(r.value?.members ?? [])
          setRoles(r.value?.roles ?? {})
          setLoaded(true)
        })
        .catch(() => !cancelled && setLoaded(true))
    void load()
    window.addEventListener(TEAM_CHANGED, load)
    return () => {
      cancelled = true
      window.removeEventListener(TEAM_CHANGED, load)
    }
  }, [])
  async function save(members: string[], nextRoles: Record<string, string> = roles) {
    const clean = [...new Map(members.map((m) => m.replace(/\s+/g, " ").trim()).filter(Boolean).map((m) => [m.toLowerCase(), m])).values()]
    const keptRoles = Object.fromEntries(clean.flatMap((m) => (nextRoles[m]?.trim() ? [[m, nextRoles[m].trim().slice(0, 40)]] : [])))
    await api("PUT", "/settings/team", { value: { members: clean, roles: keptRoles } })
    setTeam(clean)
    setRoles(keptRoles)
    window.dispatchEvent(new Event(TEAM_CHANGED))
  }
  return { team, roles, loaded, save }
}
interface TeamSetting {
  members: string[]
  roles?: Record<string, string>
}
const TEAM_CHANGED = "leader:team-changed"

/** Accounts in the pipeline, by company. */
export function useAccountPipeline() {
  const [accounts, setAccounts] = useState<Map<string, AccountEntry> | null>(null)
  useEffect(() => {
    let cancelled = false
    api<AccountEntry[]>("GET", "/pipeline/accounts")
      .then((r) => !cancelled && setAccounts(new Map(r.map((a) => [a.company.toLowerCase(), a]))))
      .catch(() => !cancelled && setAccounts(new Map()))
    return () => {
      cancelled = true
    }
  }, [])
  async function update(company: string, change: PipelineChange) {
    // A company added to the pipeline without an owner goes to whoever Leader is viewed as.
    const isNew = !accounts?.get(company.toLowerCase())
    const body = isNew && change.stage ? withDefaultOwner(change) : change
    const saved = await api<AccountEntry & { stage: Stage | null }>("PUT", "/pipeline/accounts", { company, ...body })
    setAccounts((prev) => {
      const next = new Map(prev ?? [])
      if (saved.stage) next.set(company.toLowerCase(), saved as AccountEntry)
      else next.delete(company.toLowerCase())
      return next
    })
  }
  return { accounts, update }
}

// ---------- Money ----------

/** Currencies deal values can be in; rupees by default (the events are in Bengaluru). */
export const CURRENCIES = [
  { code: "INR", label: "₹ Indian rupee", locale: "en-IN" },
  { code: "USD", label: "$ US dollar", locale: "en-US" },
  { code: "EUR", label: "€ Euro", locale: "en-IE" },
  { code: "GBP", label: "£ Pound sterling", locale: "en-GB" },
] as const
export type Currency = (typeof CURRENCIES)[number]["code"]
const CURRENCY_CHANGED = "leader:currency-changed"

/** A deal value as money: "₹12,00,000", or "₹12L" with compact. */
export function money(value: number, currency: Currency, compact = false) {
  const c = CURRENCIES.find((x) => x.code === currency) ?? CURRENCIES[0]
  return new Intl.NumberFormat(c.locale, { style: "currency", currency: c.code, maximumFractionDigits: compact ? 1 : 0, notation: compact ? "compact" : "standard" }).format(value)
}

/** The organiser's currency (the "currency" setting), and a way to change it. */
export function useCurrency() {
  const [currency, setCurrency] = useState<Currency>("INR")
  useEffect(() => {
    const load = () =>
      api<{ value: { code: Currency } | null }>("GET", "/settings/currency")
        .then((r) => setCurrency(r.value?.code ?? "INR"))
        .catch(() => {})
    load()
    window.addEventListener(CURRENCY_CHANGED, load)
    return () => window.removeEventListener(CURRENCY_CHANGED, load)
  }, [])
  async function save(code: Currency) {
    await api("PUT", "/settings/currency", { value: { code } })
    setCurrency(code)
    window.dispatchEvent(new Event(CURRENCY_CHANGED))
  }
  return { currency, save }
}
