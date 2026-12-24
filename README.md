# Leader

A small event manager. Create events and import guest exports (CSV) to browse them as a table. Everything is stored in a local SQLite database.

## Features

See [docs/FEATURES.md](docs/FEATURES.md) for every feature, what it does and where to find it in the app. It's updated with every change.

## Stack

- **Frontend:** React + TypeScript (Vite), Tailwind CSS v4, shadcn/ui, TanStack Table
- **Backend:** a small Node HTTP API (`server/`) using Node's built-in SQLite (`node:sqlite`), so there are no native packages to install. Requires Node 22.13+.

Events and imported guest lists are stored in `data/leader.db`. That file is git-ignored because it holds guests' personal details, and the API only listens on `127.0.0.1`.

## Run it

```bash
npm install
npm run dev
```

This starts the API on port 3001 and the web app on http://localhost:5173 (Vite forwards `/api` requests to the API).

### Seniority classification (optional)

Seniority is set by [Jev](https://typesafe.ai). To turn it on, copy `.env.example` to `.env`, add your TypeSafe key as `TYPESAFE_API_KEY`, and restart. `.env` is git-ignored.

- Each person is classified from their job title, years in data, organisation and role area together (`kind: "person"`). Their name, email and LinkedIn are never sent.
- Job titles are also classified on their own (`kind: "role"`) as a fallback. The whole-person answer is used when Jev is confident and places them in a real group; otherwise the title-only answer is used. People with no job title need a very confident answer, and otherwise stay "Not specified".
- A value set by hand for one person always wins.
- Answers are cached in the `classifications` table, so each distinct value or set of answers is sent once. Answers below 0.6 confidence count as "Unclear".
- Roles (`kind: "roleGroup"`) are classified from the job title alone, ignoring seniority.
- Start a run with `POST /api/classifications/run { "kind": "person" }` (or `"role"`, `"roleGroup"`). Add `"sample": 50` for a dry run, or `"rerun": true` after changing the groups. Once a kind has been run, new people are classified automatically after each import.

### Sandbox

`npm run sandbox` runs a second copy of the app at http://localhost:5174 on `data/sandbox.db` (make it with `sqlite3 data/leader.db ".backup 'data/sandbox.db'"`). It shows a "Sandbox copy" banner and never loads `.env`, so you can try deleting or importing without touching real data.

Other scripts: `npm run build` (production build to `dist/`), `npm run lint`. Set `LEADER_DB` to use a different database file.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/events` | List events |
| POST | `/api/events` | Create an event |
| DELETE | `/api/events/:id` | Delete an event |
| GET | `/api/events/:id/guests` | Ids of the people on an event's invite list |
| PUT | `/api/events/:id/guests` | Replace an event's invite list: `{ guestIds }` (also accepted by `POST /api/events`) |
| PUT | `/api/events/:id/headcount` | How many people turned up, counted by hand: `{ headcount }` (a whole number, or `null` to clear) |
| GET | `/api/enrichment` | Person enrichment: counts, cost so far and the current run |
| POST | `/api/enrichment/run` | Start enrichment: `{ sample?, ids?, retry?, refresh?, staleDays?, only?: "linkedin" }` |
| GET | `/api/enrichment/refresh-offer` | People whose lookups are 30+ days old, by LinkedIn and email, with costs (spends nothing) |
| GET | `/api/signals/job-changes` | Job changes noticed on repeat lookups, newest first |
| GET | `/api/signals/registration-moves` | People whose current employer differs from their last registration, dated by the lookup |
| POST | `/api/enrichment/stop` | Stop the enrichment run going now |
| DELETE | `/api/enrichment` | Move all enriched data to the recycle bin (`/api/enrichment/:personId` for one person) |
| PUT | `/api/pipeline/people/:id` | Set a person's pipeline stage, owner, follow-up date, or log a note (`stage: null` removes them) |
| GET | `/api/pipeline/history` | Every pipeline change by person and by account, oldest first (Event impact) |
| GET | `/api/pipeline/people/:id/history` | A person's pipeline changes, newest first |
| POST | `/api/pipeline/people` | Add many people to the pipeline (`{ids, stage?, owner?}`) |
| GET / PUT | `/api/pipeline/accounts` | Accounts in the pipeline with their history; set one with `{company, stage?, owner?, followUp?, note?}` |
| GET / PUT | `/api/settings/team` | Team members who can own leads (`{value: {members}}`) |
| GET / PUT | `/api/settings/icp` | The ideal customer profile used by Leads and Accounts (`{value}`, `null` for the defaults) |
| GET | `/api/career-moves` | Each person's answers at every event next to their current job (career history) |
| GET | `/api/guest-lists/:id/lookup-offer` | Who on an imported list hasn't been looked up (by LinkedIn and by email), with costs so far; spends nothing |
| GET | `/api/recycle-bin/enrichment` | Enriched data in the recycle bin |
| POST | `/api/recycle-bin/enrichment/:id/restore` | Put enriched data back (newer lookups are kept) |
| DELETE | `/api/recycle-bin/enrichment/:id` | Delete enriched data in the recycle bin for good |
| GET | `/api/privacy` | What Leader holds, Do not contact list, unused sensitive columns, and the export / deletion log |
| POST | `/api/privacy/exports` | Log a CSV download: `{ file, rows }` |
| POST | `/api/privacy/strip` | Blank unused sensitive columns in stored lists: `{ columns }` |
| GET | `/api/people/:id/data` | Everything held about one person (access request) |
| POST | `/api/people/:id/forget` | Forget a person for good (deletion request) |
| GET | `/api/people/:id` | One person |
| POST | `/api/events/:id/checkins` | Check someone in at the door: `{ personId }` → `{ personId, name, checkedInAt, already, luma }` |
| GET | `/api/events/:id/rsvp-guests` | People who said yes on Leader's RSVP page, with their check-in time |
| DELETE | `/api/events/:id/checkins/:personId` | Undo a check-in made in Leader |
| GET | `/api/events/:id/emails` | Email status of each guest to invite, counts, and the event's outbox |
| POST | `/api/events/:id/emails` | "Send" (save to the outbox) `{ kind: invite \| reminder \| test, subject, body, to? }`; `to` is for tests |
| POST | `/api/events/:id/emails/preview` | Fill in a draft for the first recipient: `{ kind, subject, body }` |
| GET | `/api/events/:id/emails/:sendId` | Every email in one send, with RSVP answers |
| GET | `/api/events/:id/follow-ups` | Follow-ups sent after an event: count per tier and who has had one |
| POST | `/api/events/:id/follow-ups` | "Send" a follow-up to one tier (saved to the outbox): `{ tier: hot \| warm \| nurture, ids, subject, body }`; skips Do not contact and anyone already followed up |
| GET | `/api/emails/:id` | One email with its event and RSVP answer |
| POST | `/api/emails/:id/rsvp` | Record an answer: `{ answer: yes \| no }` |
| GET | `/api/guest-lists` | List imported guest lists |
| POST | `/api/guest-lists` | Import `{ fileName, header, rows, eventId?, review? }`; `review` holds the import review's decisions: `{ merges: [{ key, personId }], keep / accept: [{ personId, field }] }` |
| POST | `/api/guest-lists/preview` | Review a list before importing (saves nothing): `{ header, rows, eventId? \| eventDate? }` |
| GET | `/api/guest-lists/:id` | One list with all rows |
| DELETE | `/api/guest-lists/:id` | Delete a list and its guests |
| PATCH | `/api/events/:id` | Update an event (`lumaUrl` and `speakers: [{ name, role, organisation, talk }]` are kept as they are when left out) |
| PATCH | `/api/guest-lists/:id` | Link a list to an event: `{ eventId }` (or `null`) |
| GET | `/api/people` | Master list of people with emails, LinkedIn, registrations, engines and seniority |
| DELETE | `/api/people/:id` | Move a person to the recycle bin |
| PATCH | `/api/people/:id` | Set one person's values by hand: `{ seniority }` or `{ roleGroup }` (`null` for automatic), `{ speakerStatus }`, `{ speakerNote }`, `{ tags: [...] }` or `{ note }` |
| POST | `/api/people/tags` | Add or remove tags for many people: `{ ids, add?: [...], remove?: [...] }` → `{ changed }` |
| POST | `/api/organisations/merge` | Merge one organisation into another: `{ from, into }` → `{ merged, company, undo }` |
| PUT | `/api/organisations/type` | Set an organisation's type by hand for all its spellings: `{ company, label }` (`null` = automatic) |
| GET | `/api/recycle-bin` | People in the recycle bin, with their details |
| POST | `/api/recycle-bin/:id/restore` | Put a person back on the master list |
| DELETE | `/api/recycle-bin/:id` | Permanently delete a person in the bin, including their guest-list rows |
| GET | `/api/classifications?kind=role` | Every distinct job title (or `org`) with its group, confidence and people count |
| POST | `/api/classifications/run` | Classify unclassified values: `{ kind, sample?, rerun? }` |
| GET | `/api/classifications/run` | Progress of the current run |
| PATCH | `/api/classifications` | Set a group by hand: `{ kind, input, label }` |
