import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

const DB_PATH = process.env.LEADER_DB ?? path.join(import.meta.dirname, "..", "data", "leader.db")

if (DB_PATH !== ":memory:") mkdirSync(path.dirname(DB_PATH), { recursive: true })

export const db = new DatabaseSync(DB_PATH)
export const dbPath = DB_PATH

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
`)

// Schema migrations, applied in order and tracked with SQLite's user_version.
const migrations: string[] = [
  `
  CREATE TABLE events (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    date        TEXT NOT NULL,              -- YYYY-MM-DD
    start_time  TEXT NOT NULL DEFAULT '',   -- HH:MM or ''
    end_time    TEXT NOT NULL DEFAULT '',
    location    TEXT NOT NULL DEFAULT '',
    capacity    INTEGER,
    description TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
  );
  CREATE INDEX events_date ON events (date);

  -- One row per imported CSV file. Columns are kept as the file had them.
  CREATE TABLE guest_lists (
    id          TEXT PRIMARY KEY,
    file_name   TEXT NOT NULL,
    columns     TEXT NOT NULL,              -- JSON array of header names
    row_count   INTEGER NOT NULL,
    created_at  TEXT NOT NULL
  );

  -- One row per guest; values is a JSON array aligned with guest_lists.columns.
  CREATE TABLE guests (
    list_id     TEXT NOT NULL REFERENCES guest_lists (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    "values"    TEXT NOT NULL,
    PRIMARY KEY (list_id, position)
  );
  `,
  `
  -- Master list: one row per unique person across all imported guest lists.
  -- Identity is the lowercased email, or "name:<lowercased name>" when there's no email.
  CREATE TABLE people (
    id            TEXT PRIMARY KEY,
    identity      TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL DEFAULT '',
    email         TEXT NOT NULL DEFAULT '',
    organisation  TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT '',
    first_seen_at TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  -- Which guest-list rows each person came from.
  CREATE TABLE person_appearances (
    person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
    list_id   TEXT NOT NULL REFERENCES guest_lists (id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    PRIMARY KEY (list_id, position)
  );
  CREATE INDEX person_appearances_person ON person_appearances (person_id);
  `,
  `
  -- Events: date becomes optional (e.g. "Miscellaneous events"), and partners are recorded.
  CREATE TABLE events_v3 (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    date        TEXT,                       -- YYYY-MM-DD, NULL when undated
    start_time  TEXT NOT NULL DEFAULT '',
    end_time    TEXT NOT NULL DEFAULT '',
    location    TEXT NOT NULL DEFAULT '',
    partners    TEXT NOT NULL DEFAULT '',   -- comma-separated
    capacity    INTEGER,
    description TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
  );
  INSERT INTO events_v3 (id, name, date, start_time, end_time, location, capacity, description, created_at)
    SELECT id, name, date, start_time, end_time, location, capacity, description, created_at FROM events;
  DROP TABLE events;
  ALTER TABLE events_v3 RENAME TO events;
  CREATE INDEX events_date ON events (date);

  -- Each imported guest list can belong to an event.
  ALTER TABLE guest_lists ADD COLUMN event_id TEXT REFERENCES events (id) ON DELETE SET NULL;

  -- The people tables are derived from guest lists and rebuilt by server/people.ts,
  -- so they are recreated here rather than migrated.
  DROP TABLE person_appearances;
  DROP TABLE people;

  CREATE TABLE people (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL DEFAULT '',
    email         TEXT NOT NULL DEFAULT '',   -- most recently used email
    linkedin      TEXT NOT NULL DEFAULT '',   -- linkedin.com/in/<slug>, lowercased slug
    organisation  TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT '',
    first_seen_at TEXT NOT NULL
  );
  CREATE INDEX people_linkedin ON people (linkedin);

  -- Every email a person has registered with (work and personal).
  CREATE TABLE person_emails (
    email     TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE
  );

  -- One row per person per guest list, however many passes they bought.
  CREATE TABLE registrations (
    person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
    list_id   TEXT NOT NULL REFERENCES guest_lists (id) ON DELETE CASCADE,
    status    TEXT NOT NULL DEFAULT 'registered',
    passes    INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (person_id, list_id)
  );
  CREATE INDEX registrations_list ON registrations (list_id);
  `,

  // v4: topic tags on events (comma-separated, like partners) and the engines /
  // warehouses people said they use on registration forms (JSON array).
  `
  ALTER TABLE events ADD COLUMN topics TEXT NOT NULL DEFAULT '';
  ALTER TABLE people ADD COLUMN engines TEXT NOT NULL DEFAULT '[]';
  `,

  // v5: cached classifications of free-text values (job titles, organisation
  // names) into fixed groups. One row per distinct normalised value, so each is
  // sent to the classifier once; manual overrides are never replaced.
  `
  CREATE TABLE classifications (
    kind          TEXT NOT NULL,             -- 'role' | 'org'
    input         TEXT NOT NULL,             -- normalised value, e.g. 'sr. data engineer'
    label         TEXT NOT NULL,
    confidence    REAL,                      -- 0..1, NULL for manual
    source        TEXT NOT NULL,             -- 'jev' | 'manual'
    model         TEXT NOT NULL DEFAULT '',
    classified_at TEXT NOT NULL,
    PRIMARY KEY (kind, input)
  );
  `,

  // v6: people removed from the master list (e.g. organisers). Keys are the
  // same identity keys rebuildPeople uses ('e:<email>', 'l:<linkedin slug>'),
  // so they stay out on every rebuild and re-import. Guest rows are untouched.
  `
  CREATE TABLE excluded_people (
    key         TEXT PRIMARY KEY,
    name        TEXT NOT NULL DEFAULT '',
    excluded_at TEXT NOT NULL
  );
  `,

  // v7: recycle bin. Removing a person saves a snapshot of their details here,
  // and links their excluded identity keys to it so restoring brings them back.
  `
  CREATE TABLE removed_people (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    snapshot   TEXT NOT NULL,           -- the person as listed when removed (JSON)
    removed_at TEXT NOT NULL
  );
  ALTER TABLE excluded_people ADD COLUMN removed_id TEXT REFERENCES removed_people (id) ON DELETE CASCADE;
  `,

  // v8: values set by hand for one person (e.g. their seniority), keyed by the
  // same identity keys the people rebuild uses so they survive rebuilds.
  `
  CREATE TABLE person_overrides (
    key        TEXT NOT NULL,   -- 'e:<email>' or 'l:<linkedin slug>'
    field      TEXT NOT NULL,   -- 'seniority'
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (key, field)
  );
  `,

  // v9: extra registration-form answers per person (years in data, role area),
  // used as context when classifying seniority.
  `
  ALTER TABLE people ADD COLUMN experience TEXT NOT NULL DEFAULT '';
  ALTER TABLE people ADD COLUMN role_area TEXT NOT NULL DEFAULT '';
  `,

  // v10: people picked to invite to an event. Stored by the same identity keys
  // as person_overrides ('e:<email>', 'l:<linkedin slug>'), so a pick survives
  // people rebuilds and merges; a person is invited if any of their keys is here.
  `
  CREATE TABLE event_invites (
    event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    key      TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (event_id, key)
  );
  `,

  // v11: people confirmed by hand to be the same person (e.g. during an import
  // review, when a new email has the same name as someone on the master list).
  // Each row joins two identity keys; rebuildPeople merges them.
  `
  CREATE TABLE person_links (
    key_a      TEXT NOT NULL,
    key_b      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (key_a, key_b)
  );
  `,

  // v12: an event's Luma page and its speakers
  // (JSON array of { name, role, organisation, talk }).
  `
  ALTER TABLE events ADD COLUMN luma_url TEXT NOT NULL DEFAULT '';
  ALTER TABLE events ADD COLUMN speakers TEXT NOT NULL DEFAULT '[]';
  `,

  // v13: guest emails. Demo only: emails are kept here as an outbox, never
  // delivered. A send is one press of Send (invite, reminder or test); each
  // message is one email in it, and its id doubles as the RSVP link token.
  // RSVP answers are per event and identity key, so the latest answer wins
  // whichever email it came from. Test messages use the key 'test:<email>'.
  `
  CREATE TABLE email_sends (
    id              TEXT PRIMARY KEY,
    event_id        TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    kind            TEXT NOT NULL,          -- 'invite' | 'reminder' | 'test'
    subject         TEXT NOT NULL,          -- template, before fields are filled in
    body            TEXT NOT NULL,
    recipient_count INTEGER NOT NULL,
    sent_at         TEXT NOT NULL
  );
  CREATE TABLE email_messages (
    id       TEXT PRIMARY KEY,
    send_id  TEXT NOT NULL REFERENCES email_sends (id) ON DELETE CASCADE,
    event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    key      TEXT NOT NULL,
    name     TEXT NOT NULL,
    email    TEXT NOT NULL,
    subject  TEXT NOT NULL,                 -- as sent, fields filled in
    body     TEXT NOT NULL,
    sent_at  TEXT NOT NULL
  );
  CREATE INDEX email_messages_event ON email_messages (event_id, key);
  CREATE TABLE event_rsvps (
    event_id    TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    key         TEXT NOT NULL,
    answer      TEXT NOT NULL,              -- 'yes' | 'no'
    answered_at TEXT NOT NULL,
    PRIMARY KEY (event_id, key)
  );
  `,

  // v14: organisation names that are the same company. Names are grouped locally
  // first (case, punctuation, "Pvt Ltd"…); likely pairs of groups are then asked
  // to Jev once and cached here by their group keys. org_overrides holds choices
  // made by hand: a name kept on its own ('' in joins) is never merged.
  `
  CREATE TABLE org_matches (
    a          TEXT NOT NULL,      -- group key; a < b
    b          TEXT NOT NULL,
    same       REAL NOT NULL,      -- Jev's probability that they're the same organisation
    model      TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    PRIMARY KEY (a, b)
  );
  CREATE TABLE org_overrides (
    name       TEXT PRIMARY KEY,   -- organisation as typed, normalised (case, spacing, trailing punctuation)
    joins      TEXT NOT NULL,      -- '' = keep this name on its own
    updated_at TEXT NOT NULL
  );
  `,

  // v15: how many people actually turned up, counted by the organiser (NULL = not counted).
  // Used for show-up rates and turnout forecasts until check-ins are recorded.
  `
  ALTER TABLE events ADD COLUMN headcount INTEGER;
  `,

  // v16: check-ins recorded in Leader at the door, keyed by the person's identity keys
  // (e:<email>, l:<linkedin>, or p:<person id> for someone with neither) so they survive
  // rebuilds of the master list. Check-ins from Luma exports come from the guest list itself.
  `
  CREATE TABLE checkins (
    event_id      TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    key           TEXT NOT NULL,
    checked_in_at TEXT NOT NULL,
    PRIMARY KEY (event_id, key)
  );
  `,

  // v17: the guest's ticket from a Luma export (the pk in qr_code_url), filled in when
  // the master list is rebuilt. Kept for QR check-in, which is shelved for now (it's
  // meant for a phone or iPad app); nothing reads it yet.
  `
  ALTER TABLE registrations ADD COLUMN ticket TEXT NOT NULL DEFAULT '';
  CREATE INDEX registrations_ticket ON registrations (ticket) WHERE ticket != '';
  `,

  // v18: people enriched with treg (current job title, employer, seniority, location),
  // keyed by the identity key the lookup was made with (l:<slug> or e:<email>) so
  // they survive rebuilds. Kept apart from registration answers, never merged in.
  `
  CREATE TABLE enrichments (
    key         TEXT PRIMARY KEY,
    state       TEXT NOT NULL,              -- 'found' | 'missing' | 'error'
    title       TEXT NOT NULL DEFAULT '',
    company     TEXT NOT NULL DEFAULT '',
    seniority   TEXT NOT NULL DEFAULT '',
    location    TEXT NOT NULL DEFAULT '',
    linkedin    TEXT NOT NULL DEFAULT '',
    provider    TEXT NOT NULL DEFAULT '',   -- which data provider treg used
    cost_micro  INTEGER NOT NULL DEFAULT 0, -- what treg charged, in millionths of a dollar
    error       TEXT NOT NULL DEFAULT '',
    enriched_at TEXT NOT NULL
  );
  `,

  // v19: enrichment in the background. The current run is saved so it carries on
  // after Leader restarts, and deleted enrichments go to the recycle bin
  // (one batch per delete, with its rows) instead of being lost.
  `
  CREATE TABLE enrichment_runs (
    id          INTEGER PRIMARY KEY,
    queue       TEXT NOT NULL,              -- JSON: the lookups planned, [{personId, key, body}]
    total       INTEGER NOT NULL,
    done        INTEGER NOT NULL DEFAULT 0,
    found       INTEGER NOT NULL DEFAULT 0,
    missing     INTEGER NOT NULL DEFAULT 0,
    failed      INTEGER NOT NULL DEFAULT 0,
    spent_micro INTEGER NOT NULL DEFAULT 0,
    last_error  TEXT,
    stopped     TEXT,                       -- why it stopped early, if it did
    started_at  TEXT NOT NULL,
    finished_at TEXT                        -- NULL while running (or cut off by a restart)
  );
  CREATE TABLE removed_enrichments (
    id         TEXT PRIMARY KEY,
    label      TEXT NOT NULL,               -- "All enriched data" or the person's name
    removed_at TEXT NOT NULL
  );
  CREATE TABLE removed_enrichment_rows (
    removed_id  TEXT NOT NULL REFERENCES removed_enrichments (id) ON DELETE CASCADE,
    key         TEXT NOT NULL,
    state       TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    company     TEXT NOT NULL DEFAULT '',
    seniority   TEXT NOT NULL DEFAULT '',
    location    TEXT NOT NULL DEFAULT '',
    linkedin    TEXT NOT NULL DEFAULT '',
    provider    TEXT NOT NULL DEFAULT '',
    cost_micro  INTEGER NOT NULL DEFAULT 0,
    error       TEXT NOT NULL DEFAULT '',
    enriched_at TEXT NOT NULL
  );
  CREATE INDEX removed_enrichment_rows_key ON removed_enrichment_rows (key);
  `,

  // v20: what each person typed at each event (organisation and job title), kept per
  // registration for the Career moves page (career history). Filled in by rebuildPeople().
  `
  ALTER TABLE registrations ADD COLUMN organisation TEXT NOT NULL DEFAULT '';
  ALTER TABLE registrations ADD COLUMN role TEXT NOT NULL DEFAULT '';
  `,

  // v21: the organiser's own settings, as JSON per key (e.g. 'icp': the ideal customer
  // profile that lead and account scoring use).
  `
  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,

  // v22: the sales pipeline. A person's current stage, owner and follow-up date are
  // a person_overrides field ('pipeline', JSON) so they survive rebuilds; accounts
  // (companies) have their own row. Every change is also logged with its date, for
  // follow-up reminders now and crediting events with meetings and deals later.
  `
  CREATE TABLE account_pipeline (
    key        TEXT PRIMARY KEY,   -- company name, lower case
    company    TEXT NOT NULL,      -- as shown
    stage      TEXT NOT NULL,
    owner      TEXT NOT NULL DEFAULT '',
    follow_up  TEXT,               -- YYYY-MM-DD
    updated_at TEXT NOT NULL
  );
  CREATE TABLE pipeline_history (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    subject   TEXT NOT NULL,       -- a person's identity key ('e:' / 'l:'), or 'a:<company key>'
    stage     TEXT,                -- null: taken out of the pipeline
    owner     TEXT NOT NULL DEFAULT '',
    follow_up TEXT,
    note      TEXT NOT NULL DEFAULT '',
    at        TEXT NOT NULL
  );
  CREATE INDEX pipeline_history_subject ON pipeline_history (subject);
  `,

  // v23: what a deal is worth (in the organiser's currency setting), for opportunities and
  // won deals, so Event impact can credit events with pipeline value. A person's value is in
  // their pipeline JSON; accounts and the history get a column.
  `
  ALTER TABLE account_pipeline ADD COLUMN value REAL;
  ALTER TABLE pipeline_history ADD COLUMN value REAL;
  `,

  // v24: job changes. When a repeat lookup finds a different job title or employer, the old
  // and new are kept with the date Leader noticed, for Signals. checked_at is when someone
  // was last looked up (a refresh that finds nothing keeps their last answer but still counts).
  `
  CREATE TABLE enrichment_changes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    key         TEXT NOT NULL,      -- identity key looked up ('l:' / 'e:')
    old_title   TEXT NOT NULL,
    old_company TEXT NOT NULL,
    new_title   TEXT NOT NULL,
    new_company TEXT NOT NULL,
    detected_at TEXT NOT NULL
  );
  CREATE INDEX enrichment_changes_key ON enrichment_changes (key);
  ALTER TABLE enrichments ADD COLUMN checked_at TEXT;
  UPDATE enrichments SET checked_at = enriched_at;
  `,

  // v25: engagement beyond registering, read from the stored guest rows on rebuild: how they
  // found the event (utm_source / referrer / lead source), who referred them (Luma's
  // referred_by, an email), "attended before?" answers and Luma's feedback rating.
  `
  ALTER TABLE registrations ADD COLUMN source TEXT NOT NULL DEFAULT '';
  ALTER TABLE registrations ADD COLUMN referred_by TEXT NOT NULL DEFAULT '';
  ALTER TABLE registrations ADD COLUMN attended_before TEXT NOT NULL DEFAULT '';
  ALTER TABLE registrations ADD COLUMN rating INTEGER;
  `,

  // v26: privacy. People forgotten for good leave only a one-way fingerprint (sha-256) of each
  // identity key, so a re-uploaded list skips them without Leader keeping who they were.
  // privacy_log records forgets, permanent deletes, stripped columns and every export,
  // never with names or emails.
  `
  CREATE TABLE forgotten (
    fingerprint  TEXT PRIMARY KEY,
    forgotten_at TEXT NOT NULL
  );
  CREATE TABLE privacy_log (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    kind   TEXT NOT NULL,              -- 'export' | 'forget' | 'purge' | 'strip' | 'access'
    detail TEXT NOT NULL DEFAULT '',   -- file name, page, or columns; never a name or email
    count  INTEGER NOT NULL DEFAULT 0, -- rows exported, people forgotten, values removed
    at     TEXT NOT NULL
  );
  `,
]

const { user_version: current } = db.prepare("PRAGMA user_version").get() as { user_version: number }
for (let v = current; v < migrations.length; v++) {
  db.exec("BEGIN")
  try {
    db.exec(migrations[v])
    db.exec(`PRAGMA user_version = ${v + 1}`)
    db.exec("COMMIT")
  } catch (err) {
    db.exec("ROLLBACK")
    throw err
  }
}

/** Run fn inside a transaction. */
export function tx<T>(fn: () => T): T {
  db.exec("BEGIN")
  try {
    const result = fn()
    db.exec("COMMIT")
    return result
  } catch (err) {
    db.exec("ROLLBACK")
    throw err
  }
}
