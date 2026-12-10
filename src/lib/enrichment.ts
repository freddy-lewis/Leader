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
  pendingLinkedin: number
  pendingEmail: number
  /** Average cost so far per lookup, in millionths of a dollar; null until there are enough to go on. */
  avgCostMicroLinkedin: number | null
  avgCostMicroEmail: number | null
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

/**
 * Rough cost of one lookup before there's a trial to go on, in millionths of a dollar:
 * from Leader's first real trial (LinkedIn lookups ~$0.002, email lookups and misses ~$0.02).
 */
export const GUESS_MICRO = { linkedin: 2_000, email: 20_000 }

/** Expected cost of the lookups still to do (only the LinkedIn ones with `linkedinOnly`): the averages so far, or the guess before a trial. */
export function estimateMicro(s: EnrichmentStatus, linkedinOnly = false) {
  const linkedin = s.pendingLinkedin * (s.avgCostMicroLinkedin ?? GUESS_MICRO.linkedin)
  return linkedinOnly ? linkedin : linkedin + s.pendingEmail * (s.avgCostMicroEmail ?? GUESS_MICRO.email)
}

export const dollars = (micro: number) =>
  micro === 0 ? "$0" : micro < 10_000 ? `$${(micro / 1e6).toFixed(4)}` : `$${(micro / 1e6).toFixed(2)}`
