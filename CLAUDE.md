# Leader

A local event and guest manager for community events: Vite + React web app, small Node API on SQLite (`node:sqlite`). It runs only on the organiser's own computer and nothing is hosted. The only outside service is Jev (TypeSafe), for classifying job titles. For features, stack, scripts and the API, see [README.md](README.md).

## Rules

- **Never commit** `.env`, any `.csv`, or anything in `data/`. They hold the API key and guests' personal details. `.gitignore` covers them; keep it that way.
- **Never send guest details** (names, emails, LinkedIn) to any outside service. Jev only receives job title, years in data, organisation and role area.
- **The organiser is excluded from the people data.** They're removed through the recycle bin (`excluded_people`) and must stay out of the master list, counts and analytics.
- **Ask before committing or pushing.** Work on a `feat/…` branch from an up-to-date `main`, one PR per feature. Before pushing more commits to a PR branch, check the PR is still open; merged PRs need a new branch and PR. Commit messages are short and plain ("Put back buttons top left on every sub-page").

## Running it

- `npm run dev` starts the API on port 3001 and the web app on http://localhost:5173. Run only one copy at a time; a second one fails with "address already in use".
- The API reads `PORT`, and the Claude desktop browser pane sets `PORT=5173`. That's why `.claude/launch.json` starts it with `PORT=3001 npm run dev`.
- `npm run sandbox` serves http://localhost:5174 on `data/sandbox.db` for risky changes. The sandbox API doesn't reload server code, so restart it after editing `server/`.
- The API prints the people count on start ("People master list: 2365 people…"), which makes a quick sanity check easy.
- Don't keep the project in an iCloud-synced folder (Documents, Desktop): syncing a live SQLite database creates conflict copies like `data 2/`.

## Jev classification

Kinds in `server/classify.ts`. Each distinct normalised value is sent once and cached in `classifications`. Answers below 0.6 confidence count as "Unclear", and labels set by hand are never replaced.

- `person` and `role`: seniority (whole-person answer first, title-only answer as fallback).
- `roleGroup`: job titles deduplicated into a type of work (Software engineering, Data engineering, …), ignoring seniority. Shown as **Role** in the UI. The raw title is shown as **Job title**.
- `org`: organisation type.
- Run one with `POST /api/classifications/run {"kind": "…"}` (`"sample": 40` for a dry run, `"rerun": true` after changing the groups). Once a kind has been run, new values are classified automatically after each import.
- Seniority and role can be set by hand per person (`PATCH /api/people/:id` with `seniority` or `roleGroup`). Keep display orders in `src/lib/people.ts` in step with the labels.
- **Organisation deduplication** (`server/organisations.ts`): Jev can only pick labels or answer yes/no, so it can't name a company. Names are grouped locally first (case, punctuation, legal suffixes, a trailing "India", websites). Likely pairs of groups (acronym, same distinctive first word, first word one letter apart, one the start of the other) are asked "same organisation?" once with `noul` and cached in `org_matches`; at least 0.8 merges. An acronym merges only if everything it matched is one company ("MT" matched five different "M… Technologies"). Run with `POST /api/organisations/dedupe` (`"sample": 40` for a dry run); after the first run, new pairs are checked after each import. Splits by hand go in `org_overrides` (`PUT /api/organisations/override`). People get a `company` field (the merged name, most common spelling); group and count by `company`, show `organisation` as typed.

## Decisions already made

- **Email guests is a demo.** Emails are saved to an outbox in the database and never delivered. RSVPs happen on Leader's own page (`#/rsvp/<message id>`). Brevo was considered and dropped. Don't add real sending or other external services unless asked.
- **Not a Luma copy.** Luma handles public event pages and registration. Leader is the organiser's own view of guests across events: who keeps coming, who to invite, seniority, roles, interests.
- **People are matched** by any email they've used or their LinkedIn profile. Hand-made choices (same person, seniority and role overrides, invites, RSVPs) are keyed by `e:<email>` / `l:<linkedin>` so they survive rebuilds of the master list.
- **Schema changes** go in `server/db.ts` as a new migration at the end of the list (tracked with `PRAGMA user_version`). Never edit an existing migration.
- **Navigation:** the sidebar has no Create event item (it's a button on All events). Sub-pages have a back button at the top left, above the title (`PageHeader`'s `back` prop, or `BackButton`, in `src/pages/events-page.tsx`).
- **Guest list upload** is a small "Upload CSV" button in the page header, not a large drop zone.
- **Win-back** (`src/pages/win-back-page.tsx`): computed in the browser from `/api/people` and events. Only past dated events count. A regular came to at least N of them (waitlisted doesn't count); lapsed means no registration of any kind for the last M past events and none for an upcoming event.
- **Smart approvals** (`src/pages/approvals-page.tsx`, `#/approvals/<event id>`): upcoming events only (date today or later), reached from the button on the event's page and deliberately not in the sidebar. Browser-only: nothing is written to the database. Approved / checked-in statuses hold a seat, and everyone else registered is a candidate. Points: returning +2 per past event (max +6), topic overlap +1 each (max +3), favoured seniority +3, favoured role +3. The organisation limit counts people already approved. Manual ticks are kept in `localStorage` (`leader-approvals-<event id>`). Approving still happens in Luma.
- **Audience mix** (`src/pages/audience-mix-page.tsx`, `src/lib/audience-mix.ts`; under Insights after Analytics at `#/mix`, with an event picker that starts on the next upcoming event, else the latest; `#/mix/<event id>` picks one, and the "Audience mix" button on an event's page links there). Browser-only. Compares the event's registrants (everyone / with a place / waitlisted, when there's a waitlist) with everyone registered for the last 6 past events before it, pooled per event. Shares count only known values (no title and "Unclear" are left out). "What stands out": differences of 5+ points where both sides have 30+ people, a label said once. Organisations: the top 8 here and how much of the room the 5 biggest take, against the per-event average.
- **Speaker Scout** (`src/pages/speakers-page.tsx`, `#/speakers`, in the sidebar under People): ranked in the browser. Candidates came to at least one past event (waitlisted doesn't count), or have a speaker status, or have spoken. Points: seniority (+3 Executive/Founder or Senior/Lead engineer, +2 Manager or Product/DevRel, +1 Engineer), returning +1 per past event (max +4), +2 per chosen topic in their interests (max +6). Past speakers come from events' `speakers`, matched by name key; when two people share a name the speaker's organisation decides, otherwise no match. Status (`asked` / `yes` / `no` / `notFit`) and note are saved in `person_overrides` as `speakerStatus` / `speakerNote` via `PATCH /api/people/:id`. "Who spoke on these topics": a talk matches when its title mentions a topic ("Apache " prefix optional), or, for an untitled talk, when its event is tagged with it. Web search links are built in `src/lib/speaker-search.ts` from topics and dates only (never guest details) and open in the organiser's browser; Leader never fetches or scrapes LinkedIn. LinkedIn's own date filter only goes back a month, so longer windows rely on Google's date range.
- **People page layout:** no stat cards. Search and Export on one row, filters on the next, then a one-line summary above the table ("139 of 2,365 people · 138 organisations · 1 role"). The Organisation and Role filter lists are A–Z.

- **Organisations** (`src/pages/organisations-page.tsx`, `#/organisations`, under Insights; one company at `#/organisations/<name>`): computed in the browser from `/api/people`. Answers like "Student" or "Freelance" aren't organisations (`isOrganisation` in `src/lib/people.ts`). Trend compares people registered for the last 3 past events with the 3 before. Analytics' organisation charts link to the company pages; the Type column only appears once the `org` kind has been classified.

- **Turnout** (`src/lib/turnout.ts`): Luma check-ins weren't used, so the organiser enters a headcount per past event (`events.headcount`, `PUT /api/events/:id/headcount {"headcount": n | null}`, the pencil on the event page's "Came (headcount)" card). Show-up rate = headcount ÷ people with a place (registered, not waitlisted: `placeCount`). Upcoming events show "Expected turnout" = places × median show-up rate of counted past events; the range is the middle half of rates with 4+ counted events, lowest to highest before that. The **Turnout** page (`src/pages/turnout-page.tsx`, `#/turnout`, under Insights between Analytics and Organisations) has the typical rate, forecasts for every upcoming event, and a table of past events where headcounts are typed in place. Pages that say someone "came" (Win-back, Speaker Scout, Organisations) still mean registered and not waitlisted.

- **Topic demand** (`src/pages/topics-page.tsx`, `src/lib/topic-demand.ts`, `#/topics`, under Insights after Turnout): computed in the browser. Event "interests" are only the topics of events people registered for, so they can't show demand; the signals are the engines/warehouses people named on registration forms (a tool is covered when a talk title or speaker's organisation mentions it, or an event is tagged with it; "Presto / Trino" matches either name) and how topics drew. "vs nearby" = an event's registrations ÷ the median of the 4 past events closest in date (events grew a lot, so a global average flatters recent topics), averaged per topic; registrations include the waitlist. Ideas: up to 3 uncovered tools used by 10%+ of those asked, then topics at 0% or better that haven't run for 6+ months and aren't on an upcoming event.

## Open threads

- Check-in and Settings in the sidebar are placeholders marked "Soon".
