import { useState } from "react"

import { cn } from "@/lib/utils"

export interface DotSeries {
  key: string
  label: string
  /** A CSS color, e.g. "var(--chart-1)". */
  color: string
}

export interface DotRow {
  id: string
  label: string
  /** Shown under the label, e.g. a date. */
  sublabel?: string
  /** Full name for the tooltip when the label is shortened. */
  title?: string
  values: Record<string, number>
}

/** Round up to a "nice" axis maximum (1, 1.5, 2, … 8 × 10^n). */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p
  return 10 * p
}

/**
 * Cleveland dot plot: one row per category, one dot per series on a shared
 * horizontal axis. With two series the dots are joined by a thin line so the
 * gap between them reads at a glance.
 */
export function DotPlot({
  rows,
  series,
  labelWidth = "10rem",
  showValue = series.length === 1,
}: {
  rows: DotRow[]
  series: DotSeries[]
  labelWidth?: string
  /** Print the value at the end of each row (single-series plots). */
  showValue?: boolean
}) {
  const [hover, setHover] = useState<string | null>(null)
  const max = niceMax(Math.max(0, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0))))
  // 4, 5 or 2 steps, whichever gives whole-number ticks.
  const steps = [4, 5, 2].find((n) => Number.isInteger(max / n)) ?? 1
  const ticks = Array.from({ length: steps + 1 }, (_, i) => (i * max) / steps)
  const pct = (v: number) => `${(v / max) * 100}%`

  return (
    <div className="flex flex-col gap-2">
      {series.length > 1 && (
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          {series.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}

      <div role="list" onMouseLeave={() => setHover(null)}>
        {rows.map((r) => {
          const vals = series.map((s) => r.values[s.key] ?? 0)
          const lo = Math.min(...vals)
          const hi = Math.max(...vals)
          const active = hover === r.id
          return (
            <div
              key={r.id}
              role="listitem"
              tabIndex={0}
              aria-label={`${r.title ?? r.label}: ${series.map((s) => `${s.label} ${(r.values[s.key] ?? 0).toLocaleString()}`).join(", ")}`}
              className={cn("flex items-center gap-3 rounded-sm outline-none", active && "bg-muted/60")}
              onMouseEnter={() => setHover(r.id)}
              onFocus={() => setHover(r.id)}
              onBlur={() => setHover(null)}
            >
              <div className="shrink-0 py-1 text-right text-xs leading-tight" style={{ width: labelWidth }} title={r.title ?? r.label}>
                <div className="truncate">{r.label}</div>
                {r.sublabel && <div className="truncate text-[11px] text-muted-foreground">{r.sublabel}</div>}
              </div>

              <div className="relative h-7 flex-1">
                {/* gridlines */}
                {ticks.map((t) => (
                  <span key={t} className="absolute inset-y-0 w-px bg-border/60" style={{ left: pct(t) }} />
                ))}
                {/* guide from 0 to the dot (single series) or between dots (two series) */}
                <span
                  className="absolute top-1/2 h-px -translate-y-1/2 bg-muted-foreground/40"
                  style={series.length === 1 ? { left: 0, width: pct(hi) } : { left: pct(lo), width: pct(hi - lo) }}
                />
                {series.map((s) => (
                  <span
                    key={s.key}
                    className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                    style={{ left: pct(r.values[s.key] ?? 0), background: s.color }}
                  />
                ))}

                {active && (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute bottom-full z-20 mb-1 w-max max-w-64 -translate-x-1/2 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
                    style={{ left: `clamp(4rem, ${pct(hi)}, calc(100% - 4rem))` }}
                  >
                    <div className="font-medium">{r.title ?? r.label}</div>
                    {r.sublabel && <div className="text-muted-foreground">{r.sublabel}</div>}
                    {series.map((s) => (
                      <div key={s.key} className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full" style={{ background: s.color }} />
                        <span className="text-muted-foreground">{s.label}</span>
                        <span className="ml-auto pl-3 font-medium tabular-nums">{(r.values[s.key] ?? 0).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {showValue && (
                <div className="w-10 shrink-0 text-xs text-muted-foreground tabular-nums">{hi.toLocaleString()}</div>
              )}
            </div>
          )
        })}
      </div>

      {/* axis */}
      <div className="flex gap-3">
        <div className="shrink-0" style={{ width: labelWidth }} />
        <div className="relative h-4 flex-1">
          {ticks.map((t, i) => (
            <span
              key={t}
              className={cn(
                "absolute text-[11px] text-muted-foreground tabular-nums",
                i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
              )}
              style={{ left: pct(t) }}
            >
              {Number.isInteger(t) ? t.toLocaleString() : t.toFixed(1)}
            </span>
          ))}
        </div>
        {showValue && <div className="w-10 shrink-0" />}
      </div>
    </div>
  )
}
