import { useCallback, useEffect, useState } from "react"

import { api } from "@/lib/api"

export interface Speaker {
  name: string
  role: string
  organisation: string
  /** Talk title; speakers who share a talk have the same title. */
  talk: string
}

export interface LeaderEvent {
  id: string
  name: string
  date: string | null // YYYY-MM-DD, null when undated (e.g. "Miscellaneous events")
  startTime: string // HH:MM, optional
  endTime: string // HH:MM, optional
  location: string
  partners: string[]
  topics: string[]
  lumaUrl: string // the event's Luma page, or ""
  speakers: Speaker[]
  capacity: number | null
  description: string
  createdAt: string // ISO
  listCount: number
  registrantCount: number
  /** People with a place: registered and not waitlisted. */
  placeCount: number
  /** How many actually turned up, counted by hand; null if not counted. */
  headcount: number | null
  /** People checked in at the door, from Luma exports or Leader's Check-in page. */
  checkedInCount: number
  inviteCount: number // people picked to invite (see the event's guests)
}

export type NewEvent = Omit<LeaderEvent, "id" | "createdAt" | "listCount" | "registrantCount" | "placeCount" | "headcount" | "checkedInCount" | "inviteCount">

/** Events stored in the SQLite database via the local API. */
export function useEvents() {
  const [events, setEvents] = useState<LeaderEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setEvents(await api<LeaderEvent[]>("GET", "/events"))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const addEvent = useCallback(async (input: NewEvent & { guestIds?: string[] }) => {
    const event = await api<LeaderEvent>("POST", "/events", input)
    setEvents((prev) => [...prev, event])
    void reload() // refresh counts
    return event
  }, [reload])

  const updateEvent = useCallback(async (id: string, input: NewEvent) => {
    const event = await api<LeaderEvent>("PATCH", `/events/${id}`, input)
    setEvents((prev) => prev.map((e) => (e.id === id ? event : e)))
    return event
  }, [])

  const deleteEvent = useCallback(async (id: string) => {
    await api("DELETE", `/events/${id}`)
    setEvents((prev) => prev.filter((e) => e.id !== id))
  }, [])

  return { events, loading, error, reload, addEvent, updateEvent, deleteEvent }
}

/** Local-date "today" as YYYY-MM-DD, for upcoming/past splits. */
export function todayISO() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Parse YYYY-MM-DD as a local date. */
export function parseDate(date: string) {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y, m - 1, d)
}

export function formatEventDate(e: Pick<LeaderEvent, "date" | "startTime" | "endTime">) {
  if (!e.date) return "No date"
  const [y, m, d] = e.date.split("-").map(Number)
  const day = new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  })
  const time = e.startTime ? (e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime) : ""
  return time ? `${day} · ${time}` : day
}
