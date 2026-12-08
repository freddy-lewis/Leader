/**
 * Search links for finding speakers on the web. They open in the organiser's
 * own browser and carry only the chosen topics and dates: nothing about guests
 * ever goes into them. Leader doesn't fetch or read the results.
 */

export const WINDOWS = [
  { months: 1, label: "Last month" },
  { months: 3, label: "Last 3 months" },
  { months: 6, label: "Last 6 months" },
  { months: 12, label: "Last year" },
] as const

const pad = (n: number) => String(n).padStart(2, "0")

/** The local date `months` ago, as YYYY-MM-DD. */
export function monthsAgoISO(months: number, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth() - months, from.getDate())
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** `"Apache Iceberg" OR "AI agents"`, grouped when there's more than one. */
function anyOf(topics: string[]) {
  const quoted = topics.map((t) => `"${t.replace(/"/g, "")}"`)
  return quoted.length > 1 ? `(${quoted.join(" OR ")})` : quoted[0]
}

const TALK_WORDS = '(talk OR speaker OR speaking OR "spoke at")'

/** Google's custom date range: tbs=cdr:1,cd_min:M/D/YYYY,cd_max:M/D/YYYY. */
function googleRange(months: number) {
  const us = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number)
    return `${m}/${d}/${y}`
  }
  return `cdr:1,cd_min:${us(monthsAgoISO(months))},cd_max:${us(monthsAgoISO(0))}`
}

const google = (q: string, months: number) =>
  `https://www.google.com/search?${new URLSearchParams({ q, tbs: googleRange(months) })}`

export interface SearchLink {
  label: string
  href: string
  /** What the link searches, and any limit on the time window. */
  hint: string
}

export function speakerSearchLinks(topics: string[], months: number): SearchLink[] {
  if (!topics.length) return []
  const linkedin = new URLSearchParams({ keywords: `${anyOf(topics)} AND ${TALK_WORDS}`, sortBy: '"date_posted"' })
  if (months === 1) linkedin.set("datePosted", '"past-month"')
  return [
    {
      label: "LinkedIn posts",
      href: `https://www.linkedin.com/search/results/content/?${linkedin}`,
      hint:
        months === 1
          ? "Posts about talks on these topics from the last month, newest first, in LinkedIn’s own search."
          : "Posts about talks on these topics, newest first. LinkedIn’s search only filters by the last month, so check the dates as you go.",
    },
    {
      label: "LinkedIn via Google",
      href: google(`site:linkedin.com ${anyOf(topics)} ${TALK_WORDS}`, months),
      hint: "LinkedIn posts and profiles that mention a talk on these topics, limited to the time window.",
    },
    {
      label: "Event pages via Google",
      href: google(
        `(site:lu.ma OR site:luma.com OR site:meetup.com OR site:sessionize.com OR site:konfhub.com) ${anyOf(topics)} ${TALK_WORDS}`,
        months,
      ),
      hint: "Talks on these topics listed on Luma, Meetup, Sessionize and KonfHub, limited to the time window. Speaker names there usually lead to their LinkedIn.",
    },
  ]
}
