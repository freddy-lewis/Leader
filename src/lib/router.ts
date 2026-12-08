import { useEffect, useState } from "react"

export type Route = "/events" | "/events/new" | "/event" | "/emails" | "/rsvp" | "/guests" | "/people" | "/win-back" | "/speakers" | "/recycle-bin" | "/analytics" | "/approvals"

export const ROUTES: Route[] = ["/events", "/events/new", "/emails", "/guests", "/people", "/win-back", "/speakers", "/recycle-bin", "/analytics", "/approvals"]
const DEFAULT_ROUTE: Route = "/events"

/** One event's page: #/events/<id>. */
const EVENT_PATH = /^\/events\/([\w-]+)$/
/** Emails for one event: #/emails/<event id>. */
const EMAILS_PATH = /^\/emails\/([\w-]+)$/
/** Smart approvals for one event: #/approvals/<event id>. */
const APPROVALS_PATH = /^\/approvals\/([\w-]+)$/
/** A guest's RSVP page, linked from their email: #/rsvp/<message id>. */
const RSVP_PATH = /^\/rsvp\/([\w-]+)$/

interface RouteState {
  route: Route
  eventId: string | null
  token: string | null
}

function read(): RouteState {
  const path = window.location.hash.replace(/^#/, "")
  if ((ROUTES as string[]).includes(path)) return { route: path as Route, eventId: null, token: null }
  let m = EVENT_PATH.exec(path)
  if (m) return { route: "/event", eventId: m[1], token: null }
  m = EMAILS_PATH.exec(path)
  if (m) return { route: "/emails", eventId: m[1], token: null }
  m = APPROVALS_PATH.exec(path)
  if (m) return { route: "/approvals", eventId: m[1], token: null }
  m = RSVP_PATH.exec(path)
  if (m) return { route: "/rsvp", eventId: null, token: m[1] }
  return { route: DEFAULT_ROUTE, eventId: null, token: null }
}

/** Tiny hash router: keeps pages linkable and the back button working without a router library. */
export function useRoute(): RouteState {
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

/** Emails for one event. */
export const emailsHref = (id: string) => `#/emails/${id}`

/** Smart approvals for one event. */
export const approvalsHref = (id: string) => `#/approvals/${id}`

/** The RSVP page a guest's email links to. */
export const rsvpHref = (messageId: string) => `#/rsvp/${messageId}`
