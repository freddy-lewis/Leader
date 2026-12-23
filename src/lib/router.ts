import { useEffect, useState } from "react"

export type Route = "/events" | "/events/new" | "/event" | "/emails" | "/rsvp" | "/guests" | "/people" | "/win-back" | "/speakers" | "/career-moves" | "/team" | "/today" | "/leads" | "/accounts" | "/follow-ups" | "/impact" | "/signals" | "/recycle-bin" | "/privacy" | "/analytics" | "/turnout" | "/topics" | "/approvals" | "/mix" | "/playbook" | "/checkin" | "/organisations" | "/organisation"

export const ROUTES: Route[] = ["/events", "/events/new", "/emails", "/guests", "/people", "/win-back", "/speakers", "/career-moves", "/team", "/today", "/leads", "/accounts", "/follow-ups", "/impact", "/signals", "/recycle-bin", "/privacy", "/analytics", "/turnout", "/topics", "/approvals", "/mix", "/playbook", "/checkin", "/organisations"]
const DEFAULT_ROUTE: Route = "/events"

/** One event's page: #/events/<id>. */
const EVENT_PATH = /^\/events\/([\w-]+)$/
/** Emails for one event: #/emails/<event id>. */
const EMAILS_PATH = /^\/emails\/([\w-]+)$/
/** Smart approvals for one event: #/approvals/<event id>. */
const APPROVALS_PATH = /^\/approvals\/([\w-]+)$/
/** Check-in at one event: #/checkin/<event id> (#/checkin picks today's or the next). */
const CHECKIN_PATH = /^\/checkin\/([\w-]+)$/
/** Audience mix for one event: #/mix/<event id> (#/mix picks one). */
const MIX_PATH = /^\/mix\/([\w-]+)$/
/** The event playbook for one event: #/playbook/<event id> (#/playbook picks one). */
const PLAYBOOK_PATH = /^\/playbook\/([\w-]+)$/
/** One organisation's page: #/organisations/<company name, URL-encoded>. */
const ORG_PATH = /^\/organisations\/(.+)$/
/** A guest's RSVP page, linked from their email: #/rsvp/<message id>. */
const RSVP_PATH = /^\/rsvp\/([\w-]+)$/

interface RouteState {
  route: Route
  eventId: string | null
  token: string | null
  /** Company name, for "/organisation". */
  org?: string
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
  m = CHECKIN_PATH.exec(path)
  if (m) return { route: "/checkin", eventId: m[1], token: null }
  m = MIX_PATH.exec(path)
  if (m) return { route: "/mix", eventId: m[1], token: null }
  m = PLAYBOOK_PATH.exec(path)
  if (m) return { route: "/playbook", eventId: m[1], token: null }
  m = ORG_PATH.exec(path)
  if (m) {
    try {
      return { route: "/organisation", eventId: null, token: null, org: decodeURIComponent(m[1]) }
    } catch {
      return { route: "/organisations", eventId: null, token: null }
    }
  }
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
/** Check-in at one event. */
export const checkinHref = (id: string) => `#/checkin/${id}`
/** Audience mix for one event. */
export const mixHref = (id: string) => `#/mix/${id}`
export const playbookHref = (id: string) => `#/playbook/${id}`

/** One organisation's page. */
export const orgHref = (company: string) => `#/organisations/${encodeURIComponent(company)}`

/** The RSVP page a guest's email links to. */
export const rsvpHref = (messageId: string) => `#/rsvp/${messageId}`
