import { useEffect, useState } from "react"
import { toast } from "react-toastify"
import { LayersIcon, LinkIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { announceEnrichment, dollars, ENRICHMENT_STARTED, GUESS_MICRO } from "@/lib/enrichment"
import { cn } from "@/lib/utils"

interface Offer {
  configured: boolean
  running: boolean
  afterDays: number
  linkedin: number
  email: number
  oldestCheck: string | null
  snoozedUntil: string | null
  avgCostMicroLinkedin: number | null
  avgCostMicroEmail: number | null
}

const SNOOZE_DAYS = 7
const n = (x: number) => x.toLocaleString("en-GB")

/**
 * Once lookups are 30+ days old, offer (when Leader opens) to look those people up again,
 * so job changes show up in Signals while they're fresh. Nothing is spent unless the
 * organiser accepts; "Not now" asks again in a week.
 */
export function RefreshOffer() {
  const [offer, setOffer] = useState<Offer | null>(null)
  const [choice, setChoice] = useState<"linkedin" | "all">("linkedin")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<Offer>("GET", "/enrichment/refresh-offer")
      .then((o) => {
        if (cancelled || !o.configured || o.running || !(o.linkedin + o.email)) return
        if (o.snoozedUntil && o.snoozedUntil > new Date().toISOString()) return
        setChoice(o.linkedin ? "linkedin" : "all")
        setOffer(o)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (!offer) return null

  const perLinkedin = offer.avgCostMicroLinkedin ?? GUESS_MICRO.linkedin
  const perEmail = offer.avgCostMicroEmail ?? GUESS_MICRO.email
  const options = [
    ...(offer.linkedin
      ? [
          {
            value: "linkedin" as const,
            title: `By LinkedIn: ${n(offer.linkedin)} ${offer.linkedin === 1 ? "person" : "people"}`,
            count: offer.linkedin,
            cost: offer.linkedin * perLinkedin,
            detail: `About ${dollars(perLinkedin)} each. Recommended: cheap and reliable.`,
            icon: LinkIcon,
          },
        ]
      : []),
    ...(offer.email
      ? [
          {
            value: "all" as const,
            title: `Everyone: ${n(offer.linkedin + offer.email)} people, including ${n(offer.email)} found by email`,
            count: offer.linkedin + offer.email,
            cost: offer.linkedin * perLinkedin + offer.email * perEmail,
            detail: `Email lookups cost about ${dollars(perEmail)} each.`,
            icon: LayersIcon,
          },
        ]
      : []),
  ]
  const picked = options.find((o) => o.value === choice) ?? options[0]
  const since = offer.oldestCheck ? new Date(offer.oldestCheck).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null

  async function snooze() {
    setOffer(null)
    const until = new Date(Date.now() + SNOOZE_DAYS * 86_400_000).toISOString()
    await api("PUT", "/settings/refreshSnooze", { value: { until } }).catch(() => {})
  }

  async function start() {
    setBusy(true)
    try {
      await api("POST", "/enrichment/run", { refresh: true, staleDays: offer!.afterDays, ...(picked.value === "linkedin" ? { only: "linkedin" } : {}) })
      announceEnrichment(ENRICHMENT_STARTED)
      toast.success(`Refreshing ${n(picked.count)} ${picked.count === 1 ? "person" : "people"} in the background`)
      setOffer(null)
    } catch (err) {
      toast.error(`Couldn’t start the refresh: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && void snooze()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Time to refresh current jobs?</DialogTitle>
          <DialogDescription>
            {n(offer.linkedin + offer.email)} people were last looked up over {offer.afterDays} days ago{since ? ` (the oldest on ${since})` : ""}.
            Looking them up again catches job changes and promotions, which show up in Signals with the date Leader noticed. If a lookup
            finds nothing this time, their last answer is kept. It’s paid from your treg balance.
          </DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Who to refresh" className="flex flex-col gap-2">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={picked.value === o.value}
              onClick={() => setChoice(o.value)}
              className={cn("flex items-start gap-3 rounded-lg border p-3 text-left transition-colors", picked.value === o.value ? "border-primary bg-primary/5" : "hover:bg-muted/50")}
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
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => void snooze()} disabled={busy}>
            Not now (ask in a week)
          </Button>
          <Button onClick={() => void start()} disabled={busy}>
            Refresh {n(picked.count)} for about {dollars(picked.cost)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
