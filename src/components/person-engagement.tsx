import { CircleCheckIcon, CircleSlashIcon, CompassIcon, HourglassIcon, MessageSquareQuoteIcon, UserPlusIcon, UsersIcon } from "lucide-react"

import { ChampionBadge } from "@/components/champion-badge"
import { CHECKIN_COVERAGE, countedEvents, engagementOf, isChampion } from "@/lib/engagement"
import type { LeaderEvent } from "@/lib/events"
import type { Person } from "@/lib/people"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * What they did beyond registering: confirmed attendance, no-shows (only where check-in
 * covered the room), people they brought, who brought them, how they found you, feedback.
 */
export function PersonEngagement({ person, events }: { person: Person; events: LeaderEvent[] }) {
  const counted = countedEvents(events)
  const e = engagementOf(person, events, counted)
  const referredBy = person.registrations.find((r) => r.referredById)
  const lines: { icon: typeof UsersIcon; text: React.ReactNode; tone?: "good" | "bad" }[] = []

  if (e.hadPlace)
    lines.push({
      icon: CircleCheckIcon,
      text: e.attended
        ? `Had a place at ${plural(e.hadPlace, "past event")}; checked in at ${e.attended}`
        : `Had a place at ${plural(e.hadPlace, "past event")}; never checked in, so attendance isn’t confirmed`,
      tone: e.attended ? "good" : undefined,
    })
  if (e.noShows)
    lines.push({
      icon: CircleSlashIcon,
      text: `No-show at ${plural(e.noShows, "event")} where most people were checked in`,
      tone: "bad",
    })
  if (e.waitlisted) lines.push({ icon: HourglassIcon, text: `Waitlisted for ${plural(e.waitlisted, "event")} without getting a place` })
  if (e.referrals.length)
    lines.push({
      icon: UsersIcon,
      tone: "good",
      text: (
        <>
          Brought {plural(e.referrals.length, "person", "people")}
          {e.referralsWithPlace < e.referrals.length ? ` (${e.referralsWithPlace} got a place)` : ""}:{" "}
          <span className="text-muted-foreground">
            {e.referrals
              .slice(0, 8)
              .map((r) => `${r.name}${r.eventName ? ` (${r.eventName})` : ""}`)
              .join(", ")}
            {e.referrals.length > 8 ? `, and ${e.referrals.length - 8} more` : ""}
          </span>
        </>
      ),
    })
  if (referredBy)
    lines.push({
      icon: UserPlusIcon,
      text: `Came through ${referredBy.referredByName || "another guest"}’s invite${referredBy.eventName ? ` to ${referredBy.eventName}` : ""}`,
    })
  if (e.sources.length) lines.push({ icon: CompassIcon, text: `Found your events through ${e.sources.join(", ")}` })
  if (e.ratings.length)
    lines.push({
      icon: MessageSquareQuoteIcon,
      text: `Rated ${e.ratings.length === 1 ? "an event" : "events"} ${e.ratings.map((r) => `${r}/5`).join(", ")}`,
    })
  if (e.saidAttendedBefore && !e.hadPlace)
    lines.push({ icon: CircleCheckIcon, text: "Said they’d attended before, at an event with no guest list in Leader" })

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-medium">Engagement</h3>
        {isChampion(e) && <ChampionBadge record={e} />}
      </div>
      {lines.length ? (
        <ul className="flex flex-col gap-1.5 text-sm">
          {lines.map((l, i) => (
            <li key={i} className="flex items-start gap-2">
              <l.icon
                className={`mt-0.5 size-3.5 shrink-0 ${l.tone === "good" ? "text-emerald-600" : l.tone === "bad" ? "text-destructive" : "text-muted-foreground"}`}
              />
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing beyond registering yet.</p>
      )}
      {e.hadPlace > 0 && !counted.size && (
        <p className="text-xs text-muted-foreground">
          No event has had most of its guests checked in yet, so Leader can’t tell who didn’t come. Check people in at the door (Check-in,
          or Luma) to see real attendance; no-shows count once {Math.round(CHECKIN_COVERAGE * 100)}% of an event’s places are checked in.
        </p>
      )}
    </section>
  )
}
