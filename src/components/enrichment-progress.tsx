import { useEffect, useRef, useState } from "react"
import { SparklesIcon } from "lucide-react"
import { toast } from "react-toastify"

import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { api } from "@/lib/api"
import { announceEnrichment, dollars, ENRICHMENT_CHANGED, ENRICHMENT_STARTED, type EnrichmentStatus } from "@/lib/enrichment"
import { href } from "@/lib/router"

const n = (x: number) => x.toLocaleString()

/**
 * A strip in the sidebar showing an enrichment run going on in the background,
 * on every page, and a toast when it ends. Watches closely while a run is going
 * and checks now and then otherwise (a run carries on by itself after a restart).
 */
export function EnrichmentProgress() {
  const [run, setRun] = useState<EnrichmentStatus["run"]>(null)
  const watching = useRef<string | null>(null) // startedAt of the run being watched

  const check = () =>
    api<EnrichmentStatus>("GET", "/enrichment").then(
      (s) => {
        const r = s.run
        setRun(r)
        if (r?.running) watching.current = r.startedAt
        else if (r && watching.current === r.startedAt) {
          watching.current = null
          announceEnrichment(ENRICHMENT_CHANGED)
          if (r.total <= 1) return // one person's lookup from their profile, which says how it went itself
          const summary = `${n(r.found)} found, ${n(r.missing)} not found · ${dollars(r.spentMicro)}`
          if (r.stopped) toast.warning(`Enrichment stopped (${summary}). ${r.stopped}`)
          else toast.success(`Enrichment finished: ${summary}`)
        }
      },
      () => {}, // the API restarting: try again next time
    )

  const running = !!run?.running
  useEffect(() => {
    void check()
    const onStart = () => void check()
    window.addEventListener(ENRICHMENT_STARTED, onStart)
    const t = setInterval(() => void check(), running ? 2_000 : 30_000)
    return () => {
      window.removeEventListener(ENRICHMENT_STARTED, onStart)
      clearInterval(t)
    }
  }, [running])

  if (!run?.running) return null
  const pct = run.total ? (run.done / run.total) * 100 : 0
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={`Enriching ${n(run.done)} of ${n(run.total)}`} className="h-auto py-2">
        <a href={href("/people")} className="flex flex-col items-stretch gap-1.5" role="status">
          <span className="flex items-center gap-2 font-medium">
            <SparklesIcon className="size-4 animate-pulse" />
            <span>Enriching people</span>
          </span>
          <span className="h-1.5 overflow-hidden rounded-full bg-muted group-data-[collapsible=icon]:hidden">
            <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </span>
          <span className="text-xs text-muted-foreground tabular-nums group-data-[collapsible=icon]:hidden">
            {n(run.done)} of {n(run.total)} · {n(run.found)} found · {dollars(run.spentMicro)}
          </span>
        </a>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
