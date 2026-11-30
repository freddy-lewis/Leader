import type { LeaderEvent } from "@/lib/events"
import type { Person } from "@/lib/people"

/** Starting set of topics offered when tagging an event. Any other topic can be typed in. */
export const SUGGESTED_TOPICS = [
  "Apache Iceberg",
  "Lakehouse architecture",
  "Streaming",
  "Catalogs",
  "Query performance",
  "AI agents",
  "Text-to-SQL",
  "Vector databases",
  "MCP",
  "AWS",
  "Google Cloud",
  "Apache Arrow",
  "ClickHouse",
  "Graph",
  "Data engineering",
]

/** Every topic in use on an event, plus the suggestions, de-duplicated (case-insensitive). */
export function allTopics(events: LeaderEvent[]) {
  const seen = new Map<string, string>()
  for (const t of [...SUGGESTED_TOPICS, ...events.flatMap((e) => e.topics)]) {
    if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t)
  }
  return [...seen.values()]
}

export interface PersonTopic {
  topic: string
  /** How many of the person's events covered this topic. */
  events: number
}

/**
 * A person's interests: the topics of the events they registered for, most
 * frequent first. Ties go to the topic they met most recently.
 */
export function personTopics(p: Person, eventsById: Map<string, LeaderEvent>): PersonTopic[] {
  const counts = new Map<string, { events: number; last: string }>()
  for (const r of p.registrations) {
    const e = r.eventId ? eventsById.get(r.eventId) : undefined
    if (!e) continue
    for (const t of e.topics) {
      const c = counts.get(t) ?? { events: 0, last: "" }
      c.events++
      if ((e.date ?? "") > c.last) c.last = e.date ?? ""
      counts.set(t, c)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].events - a[1].events || b[1].last.localeCompare(a[1].last) || a[0].localeCompare(b[0]))
    .map(([topic, c]) => ({ topic, events: c.events }))
}
