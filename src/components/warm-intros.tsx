import { useMemo } from "react"
import { HandshakeIcon } from "lucide-react"

import type { LeaderEvent } from "@/lib/events"
import { introsTo, introsToCompany, type Connector } from "@/lib/intros"
import type { Person } from "@/lib/people"

function ConnectorList({ connectors, onSelect }: { connectors: Connector[]; onSelect?: (p: Person) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {connectors.map((c) => (
        <li key={c.person.id} className="flex items-start gap-2 text-sm">
          <HandshakeIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <div className="min-w-0">
            {onSelect ? (
              <button type="button" className="font-medium hover:text-primary" onClick={() => onSelect(c.person)}>
                {c.person.name}
              </button>
            ) : (
              <span className="font-medium">{c.person.name}</span>
            )}
            {c.person.role && <span className="text-muted-foreground"> · {[c.person.role, c.person.organisation].filter(Boolean).join(" at ")}</span>}
            <p className="text-xs text-muted-foreground">{c.reasons.map((r) => r[0].toUpperCase() + r.slice(1)).join(" · ")}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The person sheet's "Who can introduce you". Hidden when Leader knows no one with a real link. */
export function PersonIntros({ person, people, events }: { person: Person; people: Person[]; events: LeaderEvent[] }) {
  const connectors = useMemo(() => introsTo(person, people, events), [person, people, events])
  if (!connectors.length) return null
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Who can introduce you</h3>
      <ConnectorList connectors={connectors} />
    </section>
  )
}

/** An account's ways in: people there who keep coming, people who left it, outsiders who invited its people. */
export function CompanyIntros({ company, people, events, onSelect }: { company: string; people: Person[]; events: LeaderEvent[]; onSelect: (p: Person) => void }) {
  const connectors = useMemo(() => introsToCompany(company, people, events), [company, people, events])
  if (!connectors.length) return <p className="text-xs text-muted-foreground">No one with a link to them yet: nobody there keeps coming, and no one has left or invited people from there.</p>
  return <ConnectorList connectors={connectors} onSelect={onSelect} />
}
