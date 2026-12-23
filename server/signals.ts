import { normalise } from "./classify.ts"
import { companyMatcher, ladderRank, listCareerMoves, titleSeniority } from "./career-moves.ts"
import { db } from "./db.ts"

/**
 * Job changes Leader noticed when looking people up again: old and new job title and
 * employer, with the date it noticed, by person. Signals ranks them in the browser.
 */
export function listJobChanges() {
  const byKey = new Map<string, string>()
  for (const r of db.prepare("SELECT email, person_id FROM person_emails").all() as { email: string; person_id: string }[]) byKey.set(`e:${r.email}`, r.person_id)
  for (const r of db.prepare("SELECT id, linkedin FROM people WHERE linkedin != ''").all() as { id: string; linkedin: string }[]) byKey.set(`l:${r.linkedin}`, r.id)
  const seniorityOf = titleSeniority()
  const { companyOf, sameCompany } = companyMatcher()
  const rows = db.prepare("SELECT key, old_title, old_company, new_title, new_company, detected_at FROM enrichment_changes ORDER BY detected_at DESC, id DESC").all() as {
    key: string
    old_title: string
    old_company: string
    new_title: string
    new_company: string
    detected_at: string
  }[]
  const out = []
  for (const r of rows) {
    const personId = byKey.get(r.key)
    if (!personId) continue
    const before = r.old_title ? (seniorityOf.get(normalise(r.old_title)) ?? null) : null
    const after = r.new_title ? (seniorityOf.get(normalise(r.new_title)) ?? null) : null
    const newEmployer = !!r.new_company && !!r.old_company && !sameCompany(r.old_company, r.new_company)
    out.push({
      personId,
      oldTitle: r.old_title,
      oldCompany: r.old_company,
      newTitle: r.new_title,
      newCompany: r.new_company,
      // Merged names, for matching accounts.
      oldCompanyKey: companyOf(r.old_company),
      newCompanyKey: companyOf(r.new_company),
      detectedAt: r.detected_at,
      seniorityBefore: before,
      seniorityAfter: after,
      newEmployer,
      promoted: ladderRank(after) > ladderRank(before) && ladderRank(before) >= 0,
    })
  }
  return out
}

/**
 * Moves since registration: people whose current employer (from a lookup) differs from the
 * organisation they gave at their last registration. Leader can't date the move itself, so
 * it's dated by the lookup that found it. Signals uses these for champions only.
 */
export function listRegistrationMoves() {
  const { companyOf } = companyMatcher()
  return listCareerMoves().people.flatMap((p) => {
    const last = p.history.findLast((h) => h.organisation)
    if (!p.changedEmployer || !p.now || !last) return []
    return [
      {
        personId: p.id,
        oldTitle: last.role,
        oldCompany: last.organisation,
        newTitle: p.now.title,
        newCompany: p.now.company,
        oldCompanyKey: companyOf(last.organisation),
        newCompanyKey: companyOf(p.now.company),
        detectedAt: p.now.lookedUpAt,
        /** Date of the last event they gave the old employer at. */
        lastSeenAt: last.to,
        seniorityBefore: p.seniorityThen,
        seniorityAfter: p.seniorityNow,
        newEmployer: true,
        promoted: p.movedUp,
      },
    ]
  })
}
