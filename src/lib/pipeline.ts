import { useEffect, useState } from "react"

import { api } from "@/lib/api"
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
  note: string
  at: string
}

export interface AccountEntry {
  company: string
  stage: Stage
  owner: string
  followUp: string | null
  updatedAt: string
  history: HistoryItem[]
}

/** What to send when changing an entry. stage null takes it out of the pipeline. */
export interface PipelineChange {
  stage?: Stage | null
  owner?: string
  followUp?: string | null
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
  useEffect(() => {
    let cancelled = false
    api<{ value: { members: string[] } | null }>("GET", "/settings/team")
      .then((r) => !cancelled && setTeam(r.value?.members ?? []))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  async function save(members: string[]) {
    const clean = [...new Map(members.map((m) => m.replace(/\s+/g, " ").trim()).filter(Boolean).map((m) => [m.toLowerCase(), m])).values()]
    await api("PUT", "/settings/team", { value: { members: clean } })
    setTeam(clean)
    window.dispatchEvent(new Event(TEAM_CHANGED))
  }
  useEffect(() => {
    const reload = () =>
      api<{ value: { members: string[] } | null }>("GET", "/settings/team")
        .then((r) => setTeam(r.value?.members ?? []))
        .catch(() => {})
    window.addEventListener(TEAM_CHANGED, reload)
    return () => window.removeEventListener(TEAM_CHANGED, reload)
  }, [])
  return { team, save }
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
    const saved = await api<AccountEntry & { stage: Stage | null }>("PUT", "/pipeline/accounts", { company, ...change })
    setAccounts((prev) => {
      const next = new Map(prev ?? [])
      if (saved.stage) next.set(company.toLowerCase(), saved as AccountEntry)
      else next.delete(company.toLowerCase())
      return next
    })
  }
  return { accounts, update }
}
