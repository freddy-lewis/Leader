import { db } from "./db.ts"

/**
 * People's current jobs from enrichment (treg). Once someone has been looked up,
 * their current job title and employer are what Leader shows and groups by
 * everywhere; what they typed at registration is only the fallback.
 */

/** Person id → current job title and company, for people enrichment found. Their LinkedIn lookup wins over an email one. */
export function currentJobs() {
  const rows = db
    .prepare(
      `SELECT p.id, e.title, e.company, 0 AS pref FROM people p JOIN enrichments e ON e.key = 'l:' || p.linkedin
         WHERE p.linkedin != '' AND e.state = 'found'
       UNION ALL
       SELECT pe.person_id AS id, e.title, e.company, 1 AS pref FROM person_emails pe JOIN enrichments e ON e.key = 'e:' || pe.email
         WHERE e.state = 'found'
       ORDER BY pref`,
    )
    .all() as { id: string; title: string; company: string }[]
  const jobs = new Map<string, { title: string; company: string }>()
  for (const r of rows) if (!jobs.has(r.id)) jobs.set(r.id, { title: r.title.trim(), company: r.company.trim() })
  return jobs
}

/** Each person's job title and organisation as Leader shows them: current where known, else from registration. */
export function currentProfiles() {
  const jobs = currentJobs()
  return (db.prepare("SELECT id, role, organisation FROM people").all() as { id: string; role: string; organisation: string }[]).map((p) => {
    const job = jobs.get(p.id)
    return { id: p.id, role: job?.title || p.role, organisation: job?.company || p.organisation }
  })
}
