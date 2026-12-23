import { useEffect, useState } from "react"

/**
 * "Viewing as": which team member is using Leader in this browser. Not a login (Leader runs
 * on one computer); a default: Today and Follow-ups open on their list, and people and
 * companies they add to the pipeline get them as owner. Kept in localStorage.
 */

const KEY = "leader-viewing-as"
const CHANGED = "leader:viewing-as-changed"

/** The team member Leader is viewed as, or "" for everyone. */
export function getViewingAs() {
  try {
    return localStorage.getItem(KEY) ?? ""
  } catch {
    return ""
  }
}

export function setViewingAs(name: string) {
  try {
    if (name) localStorage.setItem(KEY, name)
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: the choice just won't be remembered.
  }
  window.dispatchEvent(new Event(CHANGED))
}

export function useViewingAs() {
  const [name, setName] = useState(getViewingAs)
  useEffect(() => {
    const sync = () => setName(getViewingAs())
    window.addEventListener(CHANGED, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(CHANGED, sync)
      window.removeEventListener("storage", sync)
    }
  }, [])
  return [name, setViewingAs] as const
}

/** Adding to the pipeline with no owner given: the person Leader is viewed as owns it. */
export function withDefaultOwner<T extends { owner?: string }>(change: T): T {
  const me = getViewingAs()
  return change.owner === undefined && me ? { ...change, owner: me } : change
}

// ---------- Workload and assigning ----------

/** One open or closed pipeline entry, a person's or an account's, reduced to what the Team page needs. */
export interface Owned {
  kind: "person" | "account"
  /** Person id, or the account's company. */
  id: string
  name: string
  /** The company it belongs to: the person's, or the account itself. */
  company: string
  stage: string
  open: boolean
  owner: string
  followUp: string | null
  value: number | null
  updatedAt: string
}

/**
 * Who should own each unowned entry. Someone at a company another member already owns
 * (the account, or a colleague) goes to that member, so one company has one owner;
 * the rest are shared out in turn, starting with whoever has the fewest open entries.
 */
export function planAssignment(unowned: Owned[], members: string[], owned: Owned[]): Map<string, string> {
  const plan = new Map<string, string>()
  if (!members.length) return plan
  const load = new Map(members.map((m) => [m, 0]))
  for (const o of owned) if (o.open && load.has(o.owner)) load.set(o.owner, load.get(o.owner)! + 1)
  // Company → owner, accounts first, then colleagues.
  const byCompany = new Map<string, string>()
  for (const o of [...owned].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "account" ? -1 : 1)))
    if (o.company && load.has(o.owner) && !byCompany.has(o.company.toLowerCase())) byCompany.set(o.company.toLowerCase(), o.owner)
  const key = (o: Owned) => `${o.kind}:${o.id}`
  // Accounts first, so their people follow them.
  const queue = [...unowned].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "account" ? -1 : 1))
  for (const o of queue) {
    const company = o.company.toLowerCase()
    let who = company ? byCompany.get(company) : undefined
    if (!who) {
      who = members.reduce((best, m) => (load.get(m)! < load.get(best)! ? m : best), members[0])
      if (company) byCompany.set(company, who)
    }
    plan.set(key(o), who)
    if (o.open) load.set(who, load.get(who)! + 1)
  }
  return plan
}
