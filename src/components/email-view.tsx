import { CheckIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { type Answer } from "@/lib/emails"
import { rsvpHref } from "@/lib/router"
import { cn } from "@/lib/utils"

/**
 * An email as the guest sees it. With a messageId the RSVP buttons open
 * Leader's RSVP page for that email; without one (the compose preview) they're inert.
 */
export function EmailView({
  to,
  subject,
  body,
  messageId,
  answer,
  rsvp = true,
  className,
}: {
  to: { name: string; email: string }
  subject: string
  body: string
  messageId?: string
  answer?: Answer | null
  /** Show the RSVP buttons (not on follow-ups after an event). */
  rsvp?: boolean
  className?: string
}) {
  const paragraphs = body.split(/\n{2,}/)
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-background text-sm", className)}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b bg-muted/40 px-4 py-3 text-xs">
        <dt className="text-muted-foreground">From</dt>
        <dd>e6data community</dd>
        <dt className="text-muted-foreground">To</dt>
        <dd className="min-w-0 truncate">
          {to.name} <span className="text-muted-foreground">&lt;{to.email}&gt;</span>
        </dd>
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="font-medium">{subject || <span className="text-muted-foreground">No subject</span>}</dd>
      </dl>
      <div className="flex flex-col gap-3 px-5 py-5 leading-relaxed">
        {paragraphs.map((p, i) => (
          <p key={i} className="whitespace-pre-line">
            {p}
          </p>
        ))}
        {rsvp && (
          <div className="mt-2 flex flex-col gap-2 rounded-lg border bg-muted/30 p-4">
            <span className="text-xs font-medium text-muted-foreground">Will you be there?</span>
            <div className="flex flex-wrap items-center gap-2">
              <RsvpLink messageId={messageId} variant="yes" />
              <RsvpLink messageId={messageId} variant="no" />
              {answer && (
                <Badge variant="secondary" className="ml-auto">
                  Answered: {answer === "yes" ? "Going" : "Can’t go"}
                </Badge>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function RsvpLink({ messageId, variant }: { messageId?: string; variant: Answer }) {
  const label = variant === "yes" ? "Yes, I’ll be there" : "Can’t make it"
  const Icon = variant === "yes" ? CheckIcon : XIcon
  const style = cn(
    "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium",
    variant === "yes" ? "bg-primary text-primary-foreground" : "border bg-background",
  )
  if (!messageId) {
    return (
      <span className={cn(style, "cursor-default")}>
        <Icon className="size-4" />
        {label}
      </span>
    )
  }
  return (
    <a href={rsvpHref(messageId)} target="_blank" rel="noreferrer" className={cn(style, "hover:opacity-90")}>
      <Icon className="size-4" />
      {label}
    </a>
  )
}
