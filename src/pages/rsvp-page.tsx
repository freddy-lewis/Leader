import { useEffect, useState } from "react"
import { CalendarIcon, CheckIcon, MapPinIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { api } from "@/lib/api"
import { type Answer, type EmailMessage } from "@/lib/emails"
import { formatEventDate } from "@/lib/events"

/** What a guest sees after clicking Yes / No in their email. Standalone: no sidebar. */
export function RsvpPage({ token }: { token: string }) {
  const [message, setMessage] = useState<EmailMessage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<Answer | null>(null)

  useEffect(() => {
    api<EmailMessage>("GET", `/emails/${token}`).then(setMessage, (e) => setError((e as Error).message))
  }, [token])

  async function answer(a: Answer) {
    setSaving(a)
    try {
      setMessage(await api<EmailMessage>("POST", `/emails/${token}/rsvp`, { answer: a }))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(null)
    }
  }

  const first = message?.name.split(/\s+/)[0] ?? ""
  const firstName = first && first === first.toUpperCase() ? first[0] + first.slice(1).toLowerCase() : first

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col gap-5 py-2">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground">e6</div>
            <span className="text-sm font-medium">e6data community</span>
          </div>

          {!message ? (
            <p className="text-sm text-muted-foreground">{error ?? "Loading…"}</p>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <h1 className="font-heading text-3xl font-normal tracking-[-0.02em]">{message.event.name}</h1>
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CalendarIcon className="size-4" />
                  {formatEventDate(message.event)}
                </p>
                {message.event.location && (
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPinIcon className="size-4" />
                    {message.event.location}
                  </p>
                )}
              </div>

              {message.answer ? (
                <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-4">
                  <p className="font-medium">
                    {message.answer === "yes" ? `Thanks${firstName ? `, ${firstName}` : ""}! You’re on the list.` : "Thanks for letting us know. We’ll miss you."}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {message.answer === "yes" ? "We’ll send the details closer to the day." : "We hope to see you at the next one."}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={saving !== null}
                    onClick={() => answer(message.answer === "yes" ? "no" : "yes")}
                  >
                    {message.answer === "yes" ? "I can’t make it after all" : "Actually, I can come"}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <p>{firstName ? `Hi ${firstName}, will you be there?` : "Will you be there?"}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button disabled={saving !== null} onClick={() => answer("yes")}>
                      <CheckIcon />
                      Yes, I’ll be there
                    </Button>
                    <Button variant="outline" disabled={saving !== null} onClick={() => answer("no")}>
                      <XIcon />
                      Can’t make it
                    </Button>
                  </div>
                </div>
              )}

              {error && <p className="text-sm text-destructive">{error}</p>}
              <p className="border-t pt-3 text-xs text-muted-foreground">
                {message.test ? "This is a test email: answers here aren’t counted. " : ""}
                Demo: this page runs in Leader on the organiser’s computer.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
