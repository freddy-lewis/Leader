/** GET /api/enrichment: how far person enrichment has got. */
export interface EnrichmentStatus {
  configured: boolean
  found: number
  missing: number
  errors: number
  pending: number
  optedOut: number
  noIdentity: number
  spentMicro: number
  maxCostPerPerson: number
  run: {
    running: boolean
    total: number
    done: number
    found: number
    missing: number
    failed: number
    spentMicro: number
    lastError: string | null
    stopped: string | null
    startedAt: string
    finishedAt: string | null
  } | null
}

/** The tag that keeps someone out of enrichment. */
export const OPT_OUT_TAG = "no-enrich"

/** Typical price of a lookup that finds someone (treg tries the cheapest providers first). */
export const TYPICAL_COST = 0.000855

export const dollars = (micro: number) =>
  micro === 0 ? "$0" : micro < 10_000 ? `$${(micro / 1e6).toFixed(4)}` : `$${(micro / 1e6).toFixed(2)}`
