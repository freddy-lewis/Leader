import { useState } from "react"
import { toast } from "react-toastify"
import { DownloadIcon, EraserIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import type { Person } from "@/lib/people"

/**
 * A person's privacy choices: do not contact, download everything held about them
 * (an access request), and forget them for good (a deletion request).
 */
export function PersonPrivacy({ person, onUpdated, onForgotten }: { person: Person; onUpdated?: (p: Person) => void; onForgotten?: (p: Person) => void }) {
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [forgetting, setForgetting] = useState(false)

  async function setDoNotContact(value: boolean) {
    setSaving(true)
    try {
      const updated = await api<Person>("PATCH", `/people/${person.id}`, { doNotContact: value })
      onUpdated?.(updated)
      toast.success(value ? `${person.name || "They"} won’t be contacted` : `${person.name || "They"} can be contacted again`)
    } catch (err) {
      toast.error(`Couldn’t save that: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  async function download() {
    try {
      const data = await api<unknown>("GET", `/people/${person.id}/data`)
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
      const a = document.createElement("a")
      a.href = url
      a.download = "leader-person-data.json"
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(`Couldn’t get their data: ${(err as Error).message}`)
    }
  }

  async function forget() {
    setForgetting(true)
    try {
      const r = await api<{ rowsDeleted: number; lists: number }>("POST", `/people/${person.id}/forget`)
      toast.success(`${person.name || "That person"} was forgotten: ${r.rowsDeleted} guest ${r.rowsDeleted === 1 ? "row" : "rows"} and everything else deleted`)
      setConfirming(false)
      if (onForgotten) onForgotten(person)
      else window.location.reload() // this page keeps its own copy of people
    } catch (err) {
      toast.error(`Couldn’t forget them: ${(err as Error).message}`)
      setForgetting(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-sm font-medium">Privacy</h3>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={person.doNotContact}
          disabled={saving}
          onChange={(e) => void setDoNotContact(e.target.checked)}
        />
        <span>
          Do not contact
          <span className="block text-xs text-muted-foreground">
            Leaves them out of guest emails, Leads and Accounts, the pipeline and lookups. Use it when someone asks you to stop.
          </span>
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => void download()}>
          <DownloadIcon />
          Download their data
        </Button>
        <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirming(true)}>
          <EraserIcon />
          Forget permanently…
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        “Download their data” gives everything Leader holds on them, for when someone asks. “Forget permanently” is for a deletion request.
      </p>

      <Dialog open={confirming} onOpenChange={(o) => !forgetting && setConfirming(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Forget {person.name || "this person"} permanently?</DialogTitle>
            <DialogDescription>
              This deletes their rows in your stored guest lists and everything else Leader holds on them: notes, tags, lookups, check-ins,
              pipeline, emails and RSVPs. It can’t be undone, and there’s no recycle bin for it. Leader keeps only a one-way fingerprint of
              their email and LinkedIn, so lists you upload later skip them. Their registrations still count in event totals you already
              exported, but not in Leader.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={forgetting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void forget()} disabled={forgetting}>
              {forgetting ? "Forgetting…" : "Forget permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
