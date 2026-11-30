# Leader

A small event manager. Create events and import guest exports (CSV) to browse them as a table. Everything is stored in a local SQLite database.

## Features

- **Sidebar navigation:** All events, Create event, People master list, Guest list, Analytics (Check-in, Email guests and Settings are placeholders marked "Soon")
- **Events:** create (with partners and topics), tag topics on existing events, list as Upcoming / Past / All with registrant counts, delete. Events can be undated (e.g. "Miscellaneous events").
- **Guest lists:** import a `.csv` and link it to an event. Event details written above the header row (title, `Date:`, `Venue:`, `Partner:`) are read automatically and pre-fill a new event. A list's event can be changed later.
- **People master list:** everyone across all guest lists.
  - People are matched by LinkedIn profile or any email they've used, so work and personal emails end up on one person.
  - Several rows for one person in one list (multiple passes) count as one registration, with a pass count.
  - Rows with status invited / declined are not counted as registrations.
  - Interests: the topics of the events each person registered for. Engines: what they said they work with on registration forms (e.g. Databricks, Snowflake).
  - Filter by organisation, role, event, topic and engine (searchable, multi-select, with counts), search, sort and export.
  - Click a person to see their interests and a timeline of every event they registered for.
- **Analytics:** registrations per event split into first-time and returning people, how many events people register for, interest by topic, engines people use, top organisations and roles, and the organisations with the most repeat attendees. Organisation and role filters apply to every chart, and each chart can be shown as a table.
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

Other scripts: `npm run build` (production build to `dist/`), `npm run lint`. Set `LEADER_DB` to use a different database file.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/events` | List events |
| POST | `/api/events` | Create an event |
| DELETE | `/api/events/:id` | Delete an event |
| GET | `/api/guest-lists` | List imported guest lists |
| POST | `/api/guest-lists` | Import `{ fileName, header, rows }` |
| GET | `/api/guest-lists/:id` | One list with all rows |
| DELETE | `/api/guest-lists/:id` | Delete a list and its guests |
| PATCH | `/api/events/:id` | Update an event |
| PATCH | `/api/guest-lists/:id` | Link a list to an event: `{ eventId }` (or `null`) |
| GET | `/api/people` | Master list of people with emails, LinkedIn and registrations |
