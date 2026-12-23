# Leader

A small event manager. Create events and import guest exports (CSV) to browse them as a table. Everything is stored in a local SQLite database.

## Features

- **Sidebar navigation:** All events, People master list, Recycle bin, Guest list, Email guests, Analytics (Check-in and Settings are placeholders marked "Soon"). Create event is a button on All events.
- **Events:** create (with partners and topics), tag topics on existing events, list as Upcoming / Past / All with registrant counts, delete. Events can be undated (e.g. "Miscellaneous events").
- **Event page:** click an event to see its details, Luma link, topics, speakers (grouped by talk, editable, with the Luma link) and attendees: registered, first-time and returning counts, a status breakdown, a searchable attendee table that opens each person's panel, and CSV export.
- **Guests to invite:** when creating an event, or from an event's menu (Add / Edit guests), build an invite list from the People master list. Filter by the guest lists people were on, their interests (with a one-click "Match this event's topics"), and seniority; filters of different kinds narrow each other, and several values in one filter widen it. Add the matches, remove anyone one by one, and export the list as a CSV for Luma. Picks are stored by email and LinkedIn, so they survive people rebuilds. People with neither can't be picked.
- **Email guests (demo):** write an invite for an event's guests to invite, with fields filled in per guest (`{first_name}`, `{event_name}`, `{event_date}`, `{event_time}`, `{location}`) and a live preview. Send a test to any address, then send to everyone not yet emailed about the event. A reminder goes once to each guest who was emailed but hasn't replied or registered. **Nothing is delivered:** every email is saved to the event's outbox in the database, where it can be opened. Each email has Yes / No buttons that open Leader's own RSVP page (`#/rsvp/<email id>`), and the answers show on the Email guests page (Going, Can't go, waiting). Answers to test emails aren't counted. Open it from the sidebar or an event's Email guests button.
- **Guest lists:** import a `.csv` and link it to an event. Event details written above the header row (title, `Date:`, `Venue:`, `Partner:`) are read automatically and pre-fill a new event. A list's event can be changed later.
  - **Import review:** before a list is saved, Leader shows how it matches the master list: people already on it (by email or LinkedIn), new people, and people in the recycle bin (skipped). It flags *possible duplicates* (same first and last name as someone on the list, but a different email or LinkedIn) for you to mark as the same person or different people, and *changed details* (a new organisation or job title, when this event is the person's latest) to accept or keep as they are. Nothing is saved until you choose Save. "Same person" is remembered (`person_links`), and "Keep current" holds that value until a later import's review accepts a new one.
- **People master list:** everyone across all guest lists.
  - People are matched by LinkedIn profile or any email they've used, so work and personal emails end up on one person.
  - Several rows for one person in one list (multiple passes) count as one registration, with a pass count.
  - Rows with status invited / declined are not counted as registrations.
  - Interests: the topics of the events each person registered for. Engines: what they said they work with on registration forms (e.g. Databricks, Snowflake).
  - Seniority: job titles grouped (Student, Engineer, Senior/Lead engineer, Manager, Executive/Founder, Product/DevRel, Non-technical) by [Jev](https://typesafe.ai), TypeSafe's classification model. Optional; see below.
  - Role: job titles deduplicated by Jev into types of work (Software engineering, Data engineering, AI/ML engineering, …), whatever the seniority, so "SDE1", "SWE" and "Staff Software Engineer" are one role. The raw title is shown as Job title. Role can also be set by hand for one person.
  - Search matches the start of each word you type, in any order ("Shubham Baldava" finds "Shubham Satish Baldava"; "Harsha" finds "Sri Harsha" but not "Barsha" or "Darshan"). Case, accents and punctuation are ignored, and every email and the LinkedIn handle are searched. Close spellings are shown only when nothing matches exactly.
  - Filter by organisation, role, seniority, event, topic and engine (searchable, multi-select, with counts), search, sort and export.
  - Seniority can be set by hand for one person from their panel (e.g. when their job title is misleading). It applies to that person only, survives rebuilds, and is never overwritten by Jev.
  - Remove someone (e.g. an organiser) with "Move to recycle bin" in their panel. The **Recycle bin** page lists removed people with all their details and can restore them, or delete them permanently (which also deletes their rows in the stored guest lists). Until then their guest-list rows are kept.
  - Click a person to see their interests and a timeline of every event they registered for.
- **Win-back:** regulars who have stopped coming. Choose how many events makes a regular (default 3) and how many recent events they've missed (default 3). Each person shows how many events they came to, the last one, how long they've been away and the topics they usually came for. Filter by role, seniority and topic, sort by most events or longest away, export a CSV, or add everyone shown to an upcoming event's invite list.
- **Smart approvals:** for an oversubscribed upcoming event, rank everyone waiting for a seat (waitlist or pending) and pick who to approve. Points come only from what you choose to favour: returning guests, interest in the event's topics, seniority and role, with a limit on people from one organisation. Each person shows their score and why. The top of the list is ticked to fill the seats; tick or untick anyone (remembered in this browser), then export a CSV or copy the emails to approve in Luma. It's for upcoming events only: open it with the Smart approvals button on an upcoming event's page (it isn't in the sidebar).
- **Notes and tags:** add your own tags (Volunteer, Potential sponsor, Met at Gurgaon…) and a private note to anyone from their profile. Search and filter the master list by them, tag everyone in a filtered list at once, and pick guests to invite by tag. They're kept when guest lists are re-imported.
- **Audience mix:** under Insights (or from an event's page), pick an event and compare who registered with who usually comes (your last 6 past events): new or returning, seniority, role, organisation type, tools and the biggest organisations, with the biggest differences called out. With a waitlist, compare those with a place and those waitlisted to balance the room.
- **Speaker Scout:** likely speakers among the people who come to your events, best matches first. Points for seniority, how many past events they came to and interest in the topics you pick (your next event's topics to start with); each person shows their score and why. Anyone who has spoken at one of your events is marked, matched by name from the event's speakers. Keep track of who you've asked with a status (Asked, Said yes, Said no, Not a fit) and a short note per person, filter by status, role and seniority, and export a CSV. **Who spoke on these topics** shows, for a time window (last month, 3 months, 6 months or year), the talks at your own events whose titles mention the topics, with an option to narrow the list to those speakers. It also has search links for LinkedIn posts, LinkedIn via Google and event pages via Google. The links open in your browser and contain only the topics and dates.
- **Analytics:** registrations per event split into first-time and returning people, how many events people register for, people by seniority, a seniority-by-event highlight table, interest by topic, engines people use, top organisations and roles, and the organisations with the most repeat attendees. Organisation, role and seniority filters apply to every chart, and each chart can be shown as a table.
- **Topic demand:** ideas for your next event: tools your people say they use that no talk has covered, and topics that drew well but haven't run for a while, with each topic's registrations compared with the events around it.
- **Enrich people:** look up guests' current job title, employer, seniority and location through [treg](https://treg.to), from their LinkedIn (or one email). Optional and started by hand from the People page: try 40 first, see the cost, delete it all at any time. Tag someone `no-enrich` to keep them out. Needs `TREG_TOKEN` in `.env`.
- **Check-in:** check guests in at the door from the sidebar or an event's page: search a name and press Enter. Works for upcoming events, including guests who RSVP'd in Leader. Shows how many of the people with a place are in. Luma check-ins from a re-imported guest list count too. Check-ins count as real attendance on the event page and in Turnout.
- **Turnout:** add a headcount to each past event (Luma check-ins weren't used) to see its show-up rate. Upcoming events get an expected turnout with a range, and the Turnout page (under Insights) lets you type in every past event's headcount in one table and shows forecasts for all upcoming events.
- **Organisations:** everyone grouped by where they work or study, with different spellings merged ("IBM India Pvt Ltd" and "IBM ISDL" count as IBM, "TCS" as Tata Consultancy Services). Only organisation names are checked by Jev. Each organisation shows its people, how many came, its regulars, when it first and last showed up, and a trend (New, Growing, Steady, Shrinking, Gone quiet). Filter, sort and export. An organisation's own page shows turnout at each event, its people, their seniority and roles, how its name was written and any talks it gave. Split a spelling off with "Not the same". Analytics' organisation charts link to these pages. On an organisation's page you can fix mistakes: split off a spelling that's a different organisation, merge in one that was missed (with Undo), and set its type by hand.
- **Table view** of each guest list: sortable columns, search, status filter and counts, show/hide columns, pagination, export of the filtered view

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
