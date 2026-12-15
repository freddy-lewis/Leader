export type EmailKind = "invite" | "reminder" | "test" | "follow-up:hot" | "follow-up:warm" | "follow-up:nurture"
export type Answer = "yes" | "no"

export interface EmailGuest {
  personId: string
  name: string
  email: string
  registered: boolean
  answer: Answer | null
  answeredAt: string | null
  emailsSent: number
  reminded: boolean
  lastSentAt: string | null
  lastMessageId: string | null
}

export interface EmailSend {
  id: string
  kind: EmailKind
  subject: string // as one of its guests saw it
  recipientCount: number
  sentAt: string
  testTo: string | null
  sampleId: string | null
}

export interface EmailOverview {
  guests: EmailGuest[]
  counts: {
    invited: number
    noEmail: number
    toInvite: number
    toRemind: number
    emailed: number
    yes: number
    no: number
    registered: number
  }
  sends: EmailSend[]
}

export interface SentMessage {
  id: string
  name: string
  email: string
  answer: Answer | null
  sentAt: string
}

/** One email as sent, with its event and the RSVP answer so far. */
export interface EmailMessage {
  id: string
  name: string
  email: string
  subject: string
  body: string
  sentAt: string
  test: boolean
  followUp: boolean // a follow-up after the event: no RSVP buttons
  event: { id: string; name: string; date: string | null; startTime: string; endTime: string; location: string; lumaUrl: string }
  answer: Answer | null
  answeredAt: string | null
}

/** Fields that can go in a subject or email, filled in per guest. */
export const FIELDS = [
  { field: "first_name", label: "First name" },
  { field: "event_name", label: "Event name" },
  { field: "event_date", label: "Date" },
  { field: "event_time", label: "Time" },
  { field: "location", label: "Location" },
] as const

export const TEMPLATES: Record<"invite" | "reminder", { subject: string; body: string }> = {
  invite: {
    subject: "You’re invited: {event_name}",
    body: `Hi {first_name},

We’re hosting {event_name} on {event_date}, {event_time}, at {location}, and we’d love to have you there.

Expect practitioner talks, open conversations and time to meet people building data platforms.

Let us know if you can make it using the buttons below.

See you there,
The e6data community team`,
  },
  reminder: {
    subject: "Still joining us? {event_name} on {event_date}",
    body: `Hi {first_name},

A quick reminder that {event_name} is on {event_date}, {event_time}, at {location}.

We haven’t heard back from you yet. Seats are limited, so please let us know if you can come.

Thanks,
The e6data community team`,
  },
}

export const formatSentAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
