import { useState } from "react"
import { TargetIcon } from "lucide-react"
import { toast } from "react-toastify"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ORG_TYPE_ORDER, ROLE_GROUP_ORDER, SENIORITY_ORDER } from "@/lib/people"
import { POINTS, type Icp } from "@/lib/scoring"

/**
 * "Ideal customer": who a good lead is, for lead and account scoring. Each part
 * that matches earns fit points. Saved for the whole app.
 */
export function IcpDialog({
  icp,
  saved,
  engines,
  onSave,
}: {
  icp: Icp
  saved: boolean
  /** Engines people have named, most common first. */
  engines: string[]
  onSave: (next: Icp | null) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Icp>(icp)
  const [busy, setBusy] = useState(false)

  async function save(next: Icp | null) {
    setBusy(true)
    try {
      await onSave(next)
      toast.success(next ? "Ideal customer saved. Scores updated." : "Back to the default ideal customer")
      setOpen(false)
    } catch (err) {
      toast.error(`Couldn’t save it: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const part = (label: string, points: number, key: keyof Icp, options: string[]) => (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">
        {label} <span className="font-normal text-muted-foreground">· +{points} points</span>
      </legend>
      <ToggleGroup
        type="multiple"
        variant="outline"
        size="sm"
        value={draft[key]}
        onValueChange={(v) => setDraft({ ...draft, [key]: v })}
        className="flex-wrap justify-start"
      >
        {options.map((o) => (
          <ToggleGroupItem key={o} value={o} className="flex-none">
            {o}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </fieldset>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setDraft(icp)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <TargetIcon />
          Ideal customer{saved ? "" : " (default)"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ideal customer</DialogTitle>
          <DialogDescription>
            Who a good lead is. Each part someone matches adds to their fit (up to 50 points); coming to your events adds engagement (up to
            50). Seniority, role and organisation type use their current job once they’ve been looked up.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {part("Seniority", POINTS.seniority, "seniorities", SENIORITY_ORDER.filter((s) => s !== "Unclear"))}
          {part("Role", POINTS.role, "roles", ROLE_GROUP_ORDER.filter((s) => s !== "Unclear"))}
          {part("Organisation type", POINTS.orgType, "orgTypes", ORG_TYPE_ORDER.filter((s) => s !== "Unclear"))}
          {part("Uses any of", POINTS.stack, "engines", engines)}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" size="sm" disabled={busy || !saved} onClick={() => void save(null)}>
            Back to default
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save(draft)}>
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


