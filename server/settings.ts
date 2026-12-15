import { HttpError } from "./api.ts"
import { db } from "./db.ts"

/** Settings the organiser can save. Values are JSON objects; unknown keys are refused. */
const KEYS = new Set(["icp", "team", "currency", "refreshSnooze"])

function check(key: string) {
  if (!KEYS.has(key)) throw new HttpError(404, `No setting called “${key}”.`)
}

/** A saved setting, or null when it hasn't been saved yet (the app then uses its defaults). */
export function getSetting(key: string) {
  check(key)
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined
  return { key, value: row ? (JSON.parse(row.value) as unknown) : null }
}

/** Save a setting: body { value } (an object), or { value: null } to go back to the defaults. */
export function putSetting(key: string, body: Record<string, unknown>) {
  check(key)
  const value = body.value
  if (value === null) {
    db.prepare("DELETE FROM settings WHERE key = ?").run(key)
    return { key, value: null }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "value must be an object, or null.")
  const json = JSON.stringify(value)
  if (json.length > 20_000) throw new HttpError(400, "That setting is too large.")
  db.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).run(key, json, new Date().toISOString())
  return { key, value }
}
