/**
 * Minimal RFC 4180 CSV parser: handles quoted fields, escaped quotes ("")
 * and newlines inside quotes. Returns an array of rows (arrays of strings).
 */
export function parseCSV(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input // strip BOM

  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ",") {
      row.push(field)
      field = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++
      row.push(field)
      field = ""
      rows.push(row)
      row = []
    } else {
      field += c
    }
  }
  if (field !== "" || row.length) {
    row.push(field)
    rows.push(row)
  }

  // Drop fully blank lines (e.g. a trailing newline)
  return rows.filter((r) => !(r.length === 1 && r[0] === ""))
}

export function toCSV(header: string[], rows: string[][]): string {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [header, ...rows].map((r) => r.map((v) => esc(v ?? "")).join(",")).join("\r\n")
}

/** Event details found in lines above the header row, e.g. "Date: August 23, 2025". */
export interface EventMeta {
  title: string
  date: string | null // YYYY-MM-DD
  venue: string
  partners: string[]
}

export interface Dataset {
  fileName: string
  header: string[]
  rows: string[][]
  meta?: EventMeta
}

const filled = (r: string[]) => r.filter((c) => c.trim()).length

/** "August 23, 2025" / "Nov 15, 2025" / "2025-08-23" → "2025-08-23" */
export function toISODate(value: string): string | null {
  const v = value.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = Date.parse(v)
  if (Number.isNaN(t)) return null
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function parseMeta(lines: string[][]): EventMeta | undefined {
  const meta: EventMeta = { title: "", date: null, venue: "", partners: [] }
  for (const cells of lines) {
    const text = cells.map((c) => c.trim()).filter(Boolean).join(", ")
    if (!text) continue
    const m = /^(date|venue|location|partners?|topic|title)\s*:\s*(.*)$/i.exec(text)
    const key = m?.[1].toLowerCase()
    const value = m?.[2].trim() ?? ""
    if (key === "date") meta.date = toISODate(value)
    else if (key === "venue" || key === "location") meta.venue = value
    else if (key?.startsWith("partner")) {
      meta.partners = /^(nil|none|na|n\/a|-)$/i.test(value) ? [] : value.split(/\s*,\s*/).filter(Boolean)
    } else if (key === "topic" || key === "title") meta.title = value
    else if (!meta.title) meta.title = text
  }
  return meta.title || meta.date || meta.venue ? meta : undefined
}

/**
 * Parse a CSV into a header plus rows padded/trimmed to the header width.
 * Exports sometimes start with a few lines of event details before the header;
 * the header is the first row with 3+ filled cells, and anything above it is read as EventMeta.
 */
export function toDataset(fileName: string, text: string): Dataset {
  const data = parseCSV(text)
  if (data.length === 0 || data[0].length === 0) throw new Error("The file is empty.")
  const headerIndex = Math.max(0, data.findIndex((r) => filled(r) >= 3))
  const header = data[headerIndex].map((h) => h.trim())
  const width = header.length
  const rows = data
    .slice(headerIndex + 1)
    .filter((r) => filled(r) > 0)
    .map((r) => (r.length < width ? r.concat(Array(width - r.length).fill("")) : r.slice(0, width)))
  return { fileName, header, rows, meta: parseMeta(data.slice(0, headerIndex)) }
}

/** Save CSV text as a file (with a BOM so Excel reads UTF-8 names correctly). */
export function downloadCsv(fileName: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }))
  const a = document.createElement("a")
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
  logExport(fileName, Math.max(0, parseCSV(csv).length - 1))
}

/** Note a download in the privacy log (file name and row count only). Never blocks the download. */
export function logExport(file: string, rows: number) {
  void fetch("/api/privacy/exports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file, rows }) }).catch(() => {})
}
