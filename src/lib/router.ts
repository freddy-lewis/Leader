import { useEffect, useState } from "react"

export type Route = "/events" | "/events/new" | "/event" | "/guests" | "/people" | "/recycle-bin" | "/analytics"

export const ROUTES: Route[] = ["/events", "/events/new", "/guests", "/people", "/recycle-bin", "/analytics"]
const DEFAULT_ROUTE: Route = "/events"

/** One event's page: #/events/<id>. */
const EVENT_PATH = /^\/events\/([\w-]+)$/

function read(): { route: Route; eventId: string | null } {
  const path = window.location.hash.replace(/^#/, "")
  if ((ROUTES as string[]).includes(path)) return { route: path as Route, eventId: null }
  const m = EVENT_PATH.exec(path)
  if (m) return { route: "/event", eventId: m[1] }
  return { route: DEFAULT_ROUTE, eventId: null }
}

/** Tiny hash router: keeps pages linkable and the back button working without a router library. */
export function useRoute(): { route: Route; eventId: string | null } {
  const [state, setState] = useState(read)
  useEffect(() => {
    const onChange = () => setState(read())
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return state
}

export function navigate(route: Route) {
  window.location.hash = route
}

export const href = (route: Route) => `#${route}`

/** Link to one event's page. */
export const eventHref = (id: string) => `#/events/${id}`
