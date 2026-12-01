/**
 * People search.
 *
 * - Each word you type is matched on its own, in any order, so "Shubham Baldava"
 *   finds "Shubham Satish Baldava" and "baldava shubham" does too.
 * - A typed word matches the start of a word: "Harsha" finds "Harsha" and
 *   "Harshavardhan", but not "Barsha", "Darshan" or "Sudarshan".
 * - Case, accents and punctuation are ignored ("jose" finds "José").
 * - Close spellings ("Baldawa" for "Baldava") are only used when nothing
 *   matches exactly: see `mode`.
 */

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents
    .toLowerCase()

/** Split into words; dots, @, hyphens, slashes etc. separate words. */
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** True if a and b differ by at most one insertion, deletion or substitution. */
function withinOneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
      continue
    }
    if (++edits > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else {
      i++
      j++
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

export interface SearchIndex {
  words: string[]
}

export function buildIndex(fields: string[]): SearchIndex {
  return { words: [...new Set(fields.flatMap(words))] }
}

/** Parse a query once; returns null for an empty query (matches everything). */
export function parseQuery(q: string) {
  const terms = words(q)
  return terms.length ? terms : null
}

/**
 * "exact": every typed word is the start of one of the person's words.
 * "close": the same, allowing one typo in typed words of 5+ letters.
 */
export function matches(index: SearchIndex, terms: string[] | null, mode: "exact" | "close" = "exact") {
  if (!terms) return true
  return terms.every((t) =>
    index.words.some(
      (w) =>
        w.startsWith(t) ||
        // One substitution, missing or extra letter against the start of the word.
        (mode === "close" && t.length >= 5 && [t.length - 1, t.length, t.length + 1].some((n) => withinOneEdit(t, w.slice(0, n)))),
    ),
  )
}
