import { useMemo, useState } from "react"
import { BriefcaseIcon, FileSpreadsheetIcon, GaugeIcon, SearchIcon, SparklesIcon, TagIcon, TagsIcon, UserPlusIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FacetFilter } from "@/components/facet-filter"
import type { LeaderEvent } from "@/lib/events"
import { NOT_SPECIFIED, allTags, countValues, groupFacet, type FacetOption, type Person } from "@/lib/people"
import { buildIndex, matches, parseQuery } from "@/lib/search"
import { personTopics } from "@/lib/topics"

/** Someone we can actually invite: an invite is stored by email or LinkedIn. */
const reachable = (p: Person) => p.emails.length > 0 || !!p.linkedin

/**
 * Build an invite list from the People master list. Pick people by the guest
 * lists they were on, their interests and their seniority (filters of different
 * kinds narrow each other; several values in one filter widen it), then add the
 * matches. Anyone added can be removed one by one.
 */
export function GuestPicker({
  people,
  events,
  eventTopics,
  value,
  onChange,
}: {
  people: Person[]
  events: LeaderEvent[]
  /** Topics of the event being edited, offered as a one-click interests filter. */
  eventTopics: string[]
  value: Set<string>
  onChange: (next: Set<string>) => void
}) {
  const [lists, setLists] = useState<Set<string>>(new Set())
  const [interests, setInterests] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [seniorities, setSeniorities] = useState<Set<string>>(new Set())
  const [tags, setTags] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState("")

  const candidates = useMemo(() => people.filter(reachable), [people])
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const topicsById = useMemo(() => {
    const eventsById = new Map(events.map((e) => [e.id, e]))
    return new Map(people.map((p) => [p.id, personTopics(p, eventsById).map((t) => t.topic)]))
  }, [people, events])

  const tagLabels = useMemo(() => new Map(allTags(people).map((t) => [t.toLowerCase(), t])), [people])
  const { matching, listOptions, interestOptions, roleOptions, seniorityOptions, tagOptions } = useMemo(() => {
    const filters = {
      list: (p: Person) => !lists.size || p.registrations.some((r) => lists.has(r.listId)),
      interest: (p: Person) => !interests.size || (topicsById.get(p.id) ?? []).some((t) => interests.has(t)),
      role: (p: Person) => !roles.size || roles.has(p.roleGroup ?? NOT_SPECIFIED),
      seniority: (p: Person) => !seniorities.size || seniorities.has(p.seniority ?? NOT_SPECIFIED),
      tag: (p: Person) => !tags.size || p.tags.some((t) => tags.has(t.toLowerCase())),
    }
    // Each filter's counts apply the other filters, so you can see what's left to pick.
    const except = (skip: keyof typeof filters) => (p: Person) =>
      Object.entries(filters).every(([k, f]) => k === skip || f(p))

    // Guest lists, newest event first, labelled by their event (or file name).
    const listMeta = new Map<string, { label: string; date: string }>()
    for (const p of candidates)
      for (const r of p.registrations)
        if (!listMeta.has(r.listId))
          listMeta.set(r.listId, {
            label: r.eventName
              ? `${r.eventName}${r.eventDate ? ` (${new Date(r.eventDate + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" })})` : ""}`
              : r.fileName,
            date: r.eventDate ?? "",
          })
    const listCounts = countValues(candidates.filter(except("list")), (p) => p.registrations.map((r) => r.listId))
    const listOptions: FacetOption[] = [...listMeta.entries()]
      .sort((a, b) => b[1].date.localeCompare(a[1].date) || a[1].label.localeCompare(b[1].label))
      .map(([key, m]) => ({ key, label: m.label, count: listCounts.find((c) => c.key === key)?.count ?? 0 }))

    const anyFilter = lists.size + interests.size + roles.size + seniorities.size + tags.size > 0
    return {
      matching: anyFilter ? candidates.filter((p) => Object.values(filters).every((f) => f(p))) : [],
      listOptions,
      interestOptions: countValues(candidates.filter(except("interest")), (p) => topicsById.get(p.id) ?? []),
      roleOptions: groupFacet(candidates.filter(except("role")), "roleGroup"),
      seniorityOptions: groupFacet(candidates.filter(except("seniority")), "seniority"),
      tagOptions: countValues(candidates.filter(except("tag")), (p) => p.tags.map((t) => t.toLowerCase())).map((o) => ({
        ...o,
        label: tagLabels.get(o.key) ?? o.key,
      })),
    }
  }, [candidates, lists, interests, roles, seniorities, tags, tagLabels, topicsById])

  const toAdd = matching.filter((p) => !value.has(p.id))
  const anyFilter = lists.size + interests.size + roles.size + seniorities.size + tags.size > 0
  const topicsApplied = eventTopics.length > 0 && eventTopics.every((t) => interests.has(t)) && interests.size === eventTopics.length

  // The invite list, alphabetical, with a quick search.
  const invited = useMemo(
    () =>
      [...value]
        .map((id) => byId.get(id))
        .filter((p): p is Person => !!p)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [value, byId],
  )
  const shown = useMemo(() => {
    const terms = parseQuery(query)
    if (!terms) return invited
    return invited.filter((p) => matches(buildIndex([p.name, ...p.emails, p.organisation, p.role]), terms))
  }, [invited, query])

  const clearFilters = () => {
    setLists(new Set())
    setInterests(new Set())
    setRoles(new Set())
    setSeniorities(new Set())
    setTags(new Set())
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <FacetFilter title="Guest list" icon={FileSpreadsheetIcon} options={listOptions} selected={lists} onChange={setLists} />
          <FacetFilter title="Interests" plural="interests" icon={TagsIcon} options={interestOptions} selected={interests} onChange={setInterests} />
          <FacetFilter title="Role" icon={BriefcaseIcon} options={roleOptions} selected={roles} onChange={setRoles} />
          <FacetFilter title="Seniority" plural="seniority levels" icon={GaugeIcon} options={seniorityOptions} selected={seniorities} onChange={setSeniorities} />
          {tagLabels.size > 0 && <FacetFilter title="Tag" icon={TagIcon} options={tagOptions} selected={tags} onChange={setTags} />}
          {eventTopics.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={topicsApplied}
              onClick={() => setInterests(new Set(eventTopics))}
              title={`Interests: ${eventTopics.join(", ")}`}
            >
              <SparklesIcon />
              Match this event’s topics
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p className="mr-auto text-muted-foreground" aria-live="polite">
            {!anyFilter
              ? "Pick a guest list, interests, role, seniority or tag to find people."
              : matching.length === 0
                ? "Nobody matches all of these filters."
                : `${matching.length.toLocaleString()} ${matching.length === 1 ? "person matches" : "people match"}${
                    toAdd.length < matching.length ? `, ${(matching.length - toAdd.length).toLocaleString()} already added` : ""
                  }.`}
          </p>
          {anyFilter && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={toAdd.length === 0}
            onClick={() => onChange(new Set([...value, ...toAdd.map((p) => p.id)]))}
          >
            <UserPlusIcon />
            Add {toAdd.length > 0 ? `${toAdd.length.toLocaleString()} ` : ""}
            {toAdd.length === 1 ? "person" : "people"}
          </Button>
        </div>
      </div>

      {invited.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm font-medium">
              {invited.length.toLocaleString()} {invited.length === 1 ? "guest" : "guests"} to invite
            </span>
            {invited.length > 8 && (
              <div className="relative w-full sm:w-56">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  // Don't submit the surrounding event form.
                  onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                  placeholder="Search guests…"
                  aria-label="Search guests to invite"
                  className="pl-8"
                />
              </div>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(new Set())}>
              Remove all
            </Button>
          </div>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {shown.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{p.name || <span className="text-muted-foreground italic">No name</span>}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[p.role, p.organisation].filter(Boolean).join(" · ") || p.email}
                  </div>
                </div>
                {p.seniority && <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{p.seniority}</span>}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${p.name || "this person"}`}
                  onClick={() => {
                    const next = new Set(value)
                    next.delete(p.id)
                    onChange(next)
                  }}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">No guests match “{query}”.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
