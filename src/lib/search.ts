/**
 * Forgiving people search.
 *
 * - Each word you type is matched on its own, in any order, so "Shubham Baldava"
 *   finds "Shubham Satish Baldava" and "baldava shubham" does too.
 * - Case, accents and punctuation are ignored ("jose" finds "José", "o'brien" finds "OBrien").
 * - Words of 5+ letters tolerate one typo ("Baldawa" finds "Baldava").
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
  /** Folded text with punctuation removed, for substring matches across word boundaries. */
  text: string
  words: string[]
}

export function buildIndex(fields: string[]): SearchIndex {
  const w = fields.flatMap(words)
  return { text: w.join(" "), words: [...new Set(w)] }
}

/** Parse a query once; returns null for an empty query (matches everything). */
export function parseQuery(q: string) {
  const terms = words(q)
  return terms.length ? terms : null
}

export function matches(index: SearchIndex, terms: string[] | null) {
  if (!terms) return true
  return terms.every(
    (t) =>
      index.text.includes(t) ||
      (t.length >= 5 && index.words.some((w) => withinOneEdit(t, w) || (w.length > t.length && withinOneEdit(t, w.slice(0, t.length))))),
  )
}
