import { useState, type FormEvent } from "react"
import { toast } from "react-toastify"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { todayISO, type LeaderEvent, type NewEvent } from "@/lib/events"
import { TopicPicker } from "@/components/topic-picker"
import { GuestPicker } from "@/components/guest-picker"
import { usePeople } from "@/lib/people"
import { allTopics } from "@/lib/topics"
import { href } from "@/lib/router"
import { PageHeader } from "@/pages/events-page"

type Errors = Partial<Record<"name" | "date" | "endTime" | "capacity", string>>

export function CreateEventPage({
  events,
  onCreate,
}: {
  events: LeaderEvent[]
  onCreate: (e: NewEvent & { guestIds: string[] }) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: "",
    date: todayISO(),
    startTime: "",
    endTime: "",
    location: "",
    capacity: "",
    partners: "",
    description: "",
    lumaUrl: "",
  })
  const [topics, setTopics] = useState<string[]>([])
  const [guests, setGuests] = useState<Set<string>>(new Set())
  const { people, error: peopleError } = usePeople()
  const [errors, setErrors] = useState<Errors>({})

  const set = (key: keyof typeof form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => setForm((f) => ({ ...f, [key]: e.target.value }))

  function validate(): Errors {
    const errs: Errors = {}
    if (!form.name.trim()) errs.name = "Give your event a name."
    if (!form.date) errs.date = "Pick a date."
    if (form.startTime && form.endTime && form.endTime <= form.startTime)
      errs.endTime = "End time must be after the start time."
    if (form.capacity && !(Number.isInteger(Number(form.capacity)) && Number(form.capacity) > 0))
      errs.capacity = "Capacity must be a whole number above 0."
    return errs
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length || saving) return
    setSaving(true)
    try {
      await onCreate({
      name: form.name.trim(),
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      location: form.location.trim(),
      partners: form.partners.split(",").map((p) => p.trim()).filter(Boolean),
      topics,
      lumaUrl: form.lumaUrl.trim(),
      speakers: [],
      capacity: form.capacity ? Number(form.capacity) : null,
      description: form.description.trim(),
      guestIds: [...guests],
      })
    } catch (err) {
      toast.error(`Couldn’t create the event: ${(err as Error).message}`)
      setSaving(false)
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title="Create event"
        description="Set the basics. You can import guests afterwards."
        back={{ label: "All events", href: href("/events") }}
      />

      <Card>
        <form onSubmit={submit} noValidate>
          <CardContent className="grid gap-5">
            <Field id="name" label="Event name" error={errors.name}>
              <Input id="name" value={form.name} onChange={set("name")} placeholder="e.g. Future of Data – Bangalore" autoFocus aria-invalid={!!errors.name} />
            </Field>

            <div className="grid gap-5 sm:grid-cols-3">
              <Field id="date" label="Date" error={errors.date}>
                <Input id="date" type="date" value={form.date} onChange={set("date")} aria-invalid={!!errors.date} />
              </Field>
              <Field id="startTime" label="Start time" hint="Optional">
                <Input id="startTime" type="time" value={form.startTime} onChange={set("startTime")} />
              </Field>
              <Field id="endTime" label="End time" hint="Optional" error={errors.endTime}>
                <Input id="endTime" type="time" value={form.endTime} onChange={set("endTime")} aria-invalid={!!errors.endTime} />
              </Field>
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Field id="location" label="Location" hint="Optional">
                  <Input id="location" value={form.location} onChange={set("location")} placeholder="Venue, address or online link" />
                </Field>
              </div>
              <Field id="capacity" label="Capacity" hint="Optional" error={errors.capacity}>
                <Input id="capacity" type="number" min={1} inputMode="numeric" value={form.capacity} onChange={set("capacity")} aria-invalid={!!errors.capacity} />
              </Field>
            </div>

            <Field id="partners" label="Partners" hint="Optional, comma-separated">
              <Input id="partners" value={form.partners} onChange={set("partners")} placeholder="e.g. AWS, OLake" />
            </Field>

            <Field id="lumaUrl" label="Luma page" hint="Optional">
              <Input id="lumaUrl" type="url" value={form.lumaUrl} onChange={set("lumaUrl")} placeholder="https://luma.com/abc123" />
            </Field>

            <Field id="topics" label="Topics" hint="Optional, what the talks cover">
              <TopicPicker id="topics" value={topics} options={allTopics(events)} onChange={setTopics} />
            </Field>

            <Field id="description" label="Description" hint="Optional">
              <Textarea id="description" rows={4} value={form.description} onChange={set("description")} placeholder="What’s the event about?" />
            </Field>

            <section className="grid gap-2" aria-labelledby="guests-heading">
              <h2 id="guests-heading" className="flex items-center gap-2 text-sm leading-none font-medium">
                Guests <span className="font-normal text-muted-foreground">Optional, people to invite from your master list</span>
              </h2>
              {peopleError ? (
                <p role="alert" className="text-sm text-destructive">Couldn’t load people: {peopleError}</p>
              ) : people ? (
                <GuestPicker people={people} events={events} eventTopics={topics} value={guests} onChange={setGuests} />
              ) : (
                <p className="text-sm text-muted-foreground">Loading people…</p>
              )}
            </section>
          </CardContent>

          <CardFooter className="mt-6 flex-wrap justify-end gap-2 border-t pt-4">
            <Button variant="outline" asChild>
              <a href={href("/events")}>Cancel</a>
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Create event"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>
        {label}
        {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
      </Label>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
