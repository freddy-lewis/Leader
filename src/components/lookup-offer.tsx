import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { LayersIcon, LinkIcon, MailIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { announceEnrichment, dollars, ENRICHMENT_STARTED, GUESS_MICRO, LIST_IMPORTED } from "@/lib/enrichment"
import { cn } from "@/lib/utils"

interface Offer {
  listId: string
  fileName: string
  people: number
  configured: boolean
  running: boolean
  linkedinIds: string[]
  emailIds: string[]
  optedOut: number
  inRecycleBin: number
  avgCostMicroLinkedin: number | null
  avgCostMicroEmail: number | null
  foundRateLinkedin: number | null
  foundRateEmail: number | null
}

type Choice = "linkedin" | "all" | "email"

const n = (x: number) => x.toLocaleString("en-GB")
const pct = (r: number | null) => (r === null ? null : `${Math.round(r * 100)}%`)

/**
 * After a guest list is imported, offer to look up the people on it who haven't been
 * looked up yet: by LinkedIn, by email, or both, with what each would cost. Nothing is
 * spent unless the organiser picks an option.
 */
export function LookupOffer() {
  const [offer, setOffer] = useState<Offer | null>(null)
  const [choice, setChoice] = useState<Choice>("linkedin")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onImported = (e: Event) => {
      const { listId } = (e as CustomEvent<{ listId: string }>).detail
      api<Offer>("GET", `/guest-lists/${listId}/lookup-offer`)
        .then((o) => {
          // Nothing to offer when lookups aren't set up or everyone has been looked up already.
          if (!o.configured || !(o.linkedinIds.length + o.emailIds.length)) return
          setChoice(o.linkedinIds.length ? "linkedin" : "email")
          setOffer(o)
        })
        .catch(() => {})
    }
    window.addEventListener(LIST_IMPORTED, onImported)
    return () => window.removeEventListener(LIST_IMPORTED, onImported)
  }, [])

  if (!offer) return null

  const li = offer.linkedinIds.length
  const em = offer.emailIds.length
  const perLinkedin = offer.avgCostMicroLinkedin ?? GUESS_MICRO.linkedin
  const perEmail = offer.avgCostMicroEmail ?? GUESS_MICRO.email
  const options: { value: Choice; title: string; ids: string[]; cost: number; detail: string; icon: typeof MailIcon }[] = []
  if (li)
    options.push({
      value: "linkedin",
      title: `By LinkedIn: ${n(li)} ${li === 1 ? "person" : "people"}`,
      ids: offer.linkedinIds,
      cost: li * perLinkedin,
      detail: `About ${dollars(perLinkedin)} each${pct(offer.foundRateLinkedin) ? `, finds about ${pct(offer.foundRateLinkedin)}` : ""}. The cheapest and most reliable.`,
      icon: LinkIcon,
    })
  if (em)
    options.push({
      value: "email",
      title: `By email: ${n(em)} ${em === 1 ? "person" : "people"} with no LinkedIn`,
      ids: offer.emailIds,
      cost: em * perEmail,
      detail: `About ${dollars(perEmail)} each${pct(offer.foundRateEmail) ? `, finds about ${pct(offer.foundRateEmail)}` : ""}. Misses are charged too.`,
      icon: MailIcon,
    })
  if (li && em)
    options.push({
      value: "all",
      title: `Both: all ${n(li + em)} people`,
      ids: [...offer.linkedinIds, ...offer.emailIds],
      cost: li * perLinkedin + em * perEmail,
      detail: "LinkedIn where they gave one, email for everyone else.",
      icon: LayersIcon,
    })
  const picked = options.find((o) => o.value === choice) ?? options[0]
  const skipped = offer.optedOut + offer.inRecycleBin

  async function start() {
    setBusy(true)
    try {
      await api("POST", "/enrichment/run", { ids: picked.ids })
      announceEnrichment(ENRICHMENT_STARTED)
      toast.success(`Looking up ${n(picked.ids.length)} ${picked.ids.length === 1 ? "person" : "people"} in the background`)
      setOffer(null)
    } catch (err) {
      toast.error(`Couldn’t start the lookup: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && setOffer(null)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Look up the new people on this list?</DialogTitle>
          <DialogDescription>
            {n(li + em)} of the {n(offer.people)} people on {offer.fileName} haven’t been looked up yet. A lookup finds their current job
            title and employer, which Leader uses for seniority, role, lead scores and Career moves. It’s paid from your treg balance; choose Not now to skip, and look them up any time from People → Enrich.
          </DialogDescription>
        </DialogHeader>

        {offer.running ? (
          <p className="text-sm">A lookup is already running. Once it finishes, you can look these people up from People → Enrich.</p>
        ) : (
          <div role="radiogroup" aria-label="What to look up" className="flex flex-col gap-2">
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={picked.value === o.value}
                onClick={() => setChoice(o.value)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                  picked.value === o.value ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                )}
              >
                <o.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{o.title}</span>
                    <span className="shrink-0 tabular-nums">about {dollars(o.cost)}</span>
                  </span>
                  <span className="block text-xs text-muted-foreground">{o.detail}</span>
                </span>
              </button>
            ))}
            {skipped > 0 && (
              <p className="text-xs text-muted-foreground">
                {[offer.optedOut ? `${n(offer.optedOut)} tagged no-enrich` : "", offer.inRecycleBin ? `${n(offer.inRecycleBin)} with results in the recycle bin` : ""]
                  .filter(Boolean)
                  .join(" and ")}{" "}
                won’t be looked up.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Costs are averages from your lookups so far. Each lookup sends treg only their LinkedIn profile or one email, never their name.
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOffer(null)} disabled={busy}>
            {offer.running ? "OK" : "Not now"}
          </Button>
          {!offer.running && (
            <Button onClick={() => void start()} disabled={busy}>
              Look up {n(picked.ids.length)} for about {dollars(picked.cost)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
