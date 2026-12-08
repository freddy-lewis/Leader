import { useMemo, useState } from "react"
import { ArrowDownWideNarrowIcon, ArrowUpNarrowWideIcon, ArrowDownUpIcon } from "lucide-react"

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
  /** Second row header, e.g. a date. Shown in its own column. */
  sublabel?: string
  /** Full name for the tooltip when the label is shortened. */
  title?: string
  /** Makes the row header a link, e.g. to the organisation's page. */
  href?: string
  values: Record<string, number>
}

type Sort = "none" | "desc" | "asc"

/** Round up to a "nice" axis maximum (1, 1.5, 2, … 8 × 10^n). */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p
  return 10 * p
}

/**
 * Dot plot laid out the way Tableau draws a circle-mark view: row headers on the
 * left under a field-name header, a sortable measure header over the axis,
 * banded rows, a mark label beside each dot and an axis title underneath.
 * With two series the dots are joined by a line (a dumbbell) and a colour
 * legend card sits above the view.
 */
export function DotPlot({
  rows,
  series,
  dimension,
  subDimension,
  measure,
  legendTitle,
  labelWidth = "10rem",
  subWidth = "4.5rem",
  showValue = series.length === 1,
  defaultSort = "none",
}: {
  rows: DotRow[]
  series: DotSeries[]
  /** Field name over the row headers, e.g. "Topic". */
  dimension: string
  /** Field name over the sublabel column, e.g. "Date". */
  subDimension?: string
  /** Measure name over and under the axis, e.g. "People". */
  measure: string
  /** Title of the colour legend card (two-series plots). */
  legendTitle?: string
  labelWidth?: string
  subWidth?: string
  /** Label each mark with its value (single-series plots). */
  showValue?: boolean
  defaultSort?: Sort
}) {
  const [hover, setHover] = useState<string | null>(null)
  const [sort, setSort] = useState<Sort>(defaultSort)

  const sorted = useMemo(() => {
    if (sort === "none") return rows
    const total = (r: DotRow) => series.reduce((n, s) => n + (r.values[s.key] ?? 0), 0)
    return [...rows].sort((a, b) => (sort === "desc" ? total(b) - total(a) : total(a) - total(b)))
  }, [rows, sort, series])

  const max = niceMax(Math.max(0, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0))))
  // 4, 5 or 2 steps, whichever gives whole-number ticks.
  const steps = [4, 5, 2].find((n) => Number.isInteger(max / n)) ?? 1
  const ticks = Array.from({ length: steps + 1 }, (_, i) => (i * max) / steps)
  const pct = (v: number) => `${(v / max) * 100}%`
  const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1))

  const hasSub = rows.some((r) => r.sublabel)
  const grid = { gridTemplateColumns: `${labelWidth}${hasSub ? ` ${subWidth}` : ""} minmax(0, 1fr)` }
  const nextSort: Record<Sort, Sort> = { none: "desc", desc: "asc", asc: "none" }
  const SortIcon = sort === "desc" ? ArrowDownWideNarrowIcon : sort === "asc" ? ArrowUpNarrowWideIcon : ArrowDownUpIcon

  return (
    <div className="flex flex-col gap-3 text-xs">
      {series.length > 1 && (
        <div className="self-end rounded-sm border px-2.5 py-1.5">
          {legendTitle && <div className="mb-1 font-semibold">{legendTitle}</div>}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        {/* Header row: field names, and the measure with a sort toggle */}
        <div className="grid border-b border-foreground/25" style={grid}>
          <div className="truncate border-r border-foreground/25 px-2 py-1 font-semibold">{dimension}</div>
          {hasSub && <div className="truncate border-r border-foreground/25 px-2 py-1 font-semibold">{subDimension}</div>}
          <div className="flex items-center justify-center gap-1 py-1 text-muted-foreground">
            <span>{measure}</span>
            <button
              type="button"
              onClick={() => setSort(nextSort[sort])}
              className={cn(
                "rounded-sm p-0.5 hover:bg-muted hover:text-foreground",
                sort !== "none" && "text-foreground",
              )}
              aria-label={`Sort by ${measure}: ${sort === "none" ? "original order" : sort === "desc" ? "highest first" : "lowest first"}`}
              title="Sort"
            >
              <SortIcon className="size-3.5" />
            </button>
          </div>
        </div>

        <div role="list" onMouseLeave={() => setHover(null)}>
          {sorted.map((r, i) => {
            const vals = series.map((s) => r.values[s.key] ?? 0)
            const lo = Math.min(...vals)
            const hi = Math.max(...vals)
            const active = hover === r.id
            return (
              <div
                key={r.id}
                role="listitem"
                tabIndex={0}
                aria-label={`${r.title ?? r.label}${r.sublabel ? `, ${r.sublabel}` : ""}: ${series.map((s) => `${s.label} ${(r.values[s.key] ?? 0).toLocaleString()}`).join(", ")}`}
                className={cn("grid outline-none", i % 2 === 1 && "bg-muted/50", active && "bg-primary/8")}
                style={grid}
                onMouseEnter={() => setHover(r.id)}
                onFocus={() => setHover(r.id)}
                onBlur={() => setHover(null)}
              >
                <div className="truncate border-r border-foreground/25 px-2 py-1 leading-5" title={r.title ?? r.label}>
                  {r.href ? (
                    <a href={r.href} className="hover:text-primary hover:underline">
                      {r.label}
                    </a>
                  ) : (
                    r.label
                  )}
                </div>
                {hasSub && (
                  <div className="truncate border-r border-foreground/25 px-2 py-1 leading-5 text-muted-foreground">{r.sublabel}</div>
                )}

                <div className={cn("relative mr-10 ml-3", showValue && "mr-12")}>
                  {ticks.map((t) => (
                    <span key={t} className="absolute inset-y-0 w-px bg-border/70" style={{ left: pct(t) }} />
                  ))}
                  {series.length > 1 && (
                    <span
                      className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-muted-foreground/35"
                      style={{ left: pct(lo), width: pct(hi - lo) }}
                    />
                  )}
                  {series.map((s) => (
                    <span
                      key={s.key}
                      className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                      style={{ left: pct(r.values[s.key] ?? 0), background: s.color }}
                    />
                  ))}
                  {showValue && (
                    <span
                      className="absolute top-1/2 ml-2.5 -translate-y-1/2 tabular-nums"
                      style={{ left: pct(hi) }}
                    >
                      {hi.toLocaleString()}
                    </span>
                  )}

                  {active && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute bottom-full z-20 mb-1 w-max max-w-72 -translate-x-1/2 rounded-sm border bg-popover px-2.5 py-2 leading-5 shadow-md"
                      style={{ left: `clamp(5rem, ${pct(hi)}, calc(100% - 5rem))` }}
                    >
                      <div>
                        <span className="text-muted-foreground">{dimension}:</span>{" "}
                        <span className="font-semibold">{r.title ?? r.label}</span>
                      </div>
                      {r.sublabel && (
                        <div>
                          <span className="text-muted-foreground">{subDimension}:</span>{" "}
                          <span className="font-semibold">{r.sublabel}</span>
                        </div>
                      )}
                      {series.map((s) => (
                        <div key={s.key} className="flex items-center gap-1.5">
                          {series.length > 1 && <span className="size-2 rounded-full" style={{ background: s.color }} />}
                          <span className="text-muted-foreground">{series.length > 1 ? s.label : measure}:</span>
                          <span className="font-semibold tabular-nums">{(r.values[s.key] ?? 0).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Axis: a rule, tick labels and the axis title */}
        <div className="grid" style={grid}>
          <div className="border-r border-foreground/25" />
          {hasSub && <div className="border-r border-foreground/25" />}
          <div className={cn("mr-10 ml-3 border-t border-foreground/25", showValue && "mr-12")}>
            <div className="relative h-5">
              {ticks.map((t) => (
                <span key={t} className="absolute top-0 h-1 w-px bg-foreground/25" style={{ left: pct(t) }} />
              ))}
              {ticks.map((t, i) => (
                <span
                  key={`l${t}`}
                  className={cn(
                    "absolute top-1 text-[11px] text-muted-foreground tabular-nums",
                    i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
                  )}
                  style={{ left: pct(t) }}
                >
                  {fmt(t)}
                </span>
              ))}
            </div>
            <div className="text-center text-[11px] font-semibold text-muted-foreground">{measure}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
