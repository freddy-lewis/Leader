import { useId, useState } from "react"
import { toast } from "react-toastify"
import { XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import type { Person } from "@/lib/people"

const MAX_TAG = 40

/** Tags and a note: the organiser's own labels for one person. Saved as soon as they change. */
export function PersonLabels({
  person,
  suggestions = [],
  onUpdated,
}: {
  person: Person
  /** Tags already used on other people, offered while typing. */
  suggestions?: string[]
  onUpdated?: (p: Person) => void
}) {
  const listId = useId()
  const [tags, setTags] = useState(person.tags)
  const [draft, setDraft] = useState("")
  const [note, setNote] = useState(person.note)
  const [savedNote, setSavedNote] = useState(person.note)

  async function save(body: { tags: string[] } | { note: string }) {
    try {
      const updated = await api<Person>("PATCH", `/people/${person.id}`, body)
      setTags(updated.tags)
      setSavedNote(updated.note)
      onUpdated?.(updated)
      return true
    } catch (err) {
      toast.error(`Couldn’t save: ${(err as Error).message}`)
      return false
    }
  }

  function addTag(raw: string) {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TAG)
    setDraft("")
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase())) return
    // Reuse the spelling already in use elsewhere ("volunteer" → "Volunteer").
    const known = suggestions.find((s) => s.toLowerCase() === t.toLowerCase()) ?? t
    void save({ tags: [...tags, known] })
  }

  const offered = suggestions.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase()))

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">Tags</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((t) => (
            <Badge key={t} variant="secondary" className="gap-1 pr-1 font-normal">
              {t}
              <button
                type="button"
                className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                aria-label={`Remove tag ${t}`}
                onClick={() => void save({ tags: tags.filter((x) => x !== t) })}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          <Input
            value={draft}
            list={listId}
            maxLength={MAX_TAG}
            onChange={(e) => {
              const v = e.target.value
              // Picking from the list fills the whole value at once: add it straight away.
              if (offered.includes(v)) addTag(v)
              else setDraft(v)
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault()
                addTag(draft)
              } else if (e.key === "Backspace" && !draft && tags.length) {
                void save({ tags: tags.slice(0, -1) })
              }
            }}
            onBlur={() => draft.trim() && addTag(draft)}
            placeholder={tags.length ? "Add a tag" : "Add a tag, e.g. Volunteer"}
            aria-label="Add a tag"
            className="h-7 w-44 text-sm"
          />
          <datalist id={listId}>
            {offered.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">Note</h3>
        <Textarea
          value={note}
          rows={3}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note.trim() !== savedNote && void save({ note })}
          placeholder="Anything worth remembering about them. Only you see this."
          aria-label="Note"
          className="text-sm"
        />
      </div>
    </section>
  )
}
