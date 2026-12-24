# Leader features

Every feature in Leader: what it does and where to find it. Keep this file up to date with every change to the app (see "Keeping this up to date" at the end).

Leader runs at http://localhost:5173 and opens on **Today**. "Sidebar → Insights → Turnout" means: open the Insights group in the sidebar and click Turnout. Groups open by themselves when you're on one of their pages.

## Daily pages (top of the sidebar)

| Feature | What it does | Where |
|---|---|---|
| **Today** | What to do now: four headline numbers, then Needs you now (follow-ups due, today's event, follow-ups to send after an event), Coming up this week, Fresh signals, Hot leads to pick up and Gone quiet. Act in place: add to the pipeline, update an account, open a person. Owner filter follows "Viewing as". | Sidebar → Today · `#/today` (the start page; the Leader logo goes here too) |
| **Leads** | Everyone scored 0–100 on fit with your ideal customer plus engagement with your events. Tiers Hot / Warm / Nurture and Sales-ready. Filter by tier, pipeline and engagement (champions, referrals, no-shows), search, export CSV, "Add N to pipeline". Click a row to open their profile in the side panel. | Sidebar → Leads · `#/leads` |
| **Ideal customer** | The seniorities, roles, organisation types and engines that count as a fit. Changes every score. | "Ideal customer" button on Leads and Accounts |
| **Accounts** | Companies ranked by how many of their people fit, how senior they are and how often they come. Expand a row for its people, champions, pipeline stage, "Ways in" (warm intros) and "How you know them" (a timeline of events, job moves and pipeline steps). Export CSV. | Sidebar → Accounts · `#/accounts` |
| **Follow-ups** | Your pipeline's to-do list: count per stage, Due now, Coming up this week, Gone quiet, and Hot leads nobody has picked up. Owner filter follows "Viewing as". | Sidebar → Follow-ups · `#/follow-ups` |
| **Signals** | Champions who moved company, job changes and promotions from repeat lookups, companies heating up (3+ people registered for an upcoming event) and new decision-makers. Filter by type and period; add the person or company to the pipeline. | Sidebar → Signals · `#/signals` |
| **Events** | All events as Upcoming / Past / All (opens on Past when nothing is coming up), with registrations, topics and partners. Create event (button), edit, delete. Warns about past events with no guest list. | Sidebar → Events · `#/events` |
| **Event page** | One event: registered / first-time / returning / to invite, headcount, topics, speakers, the attendee table (opens profiles), CSV export. Buttons: Luma page, Add / Edit guests, Check-in (today and upcoming), Playbook, Audience mix, Email guests, Smart approvals (upcoming). | Click an event on Events · `#/events/<id>` |

## Event tools (sidebar group)

| Feature | What it does | Where |
|---|---|---|
| **Check-in** | Check guests in at the door: pick the event, search, Enter checks in the only match. All / Not yet / Checked in / To meet filters, count against people with a place, a "Meet" badge and an arrival toast for people worth meeting. Luma check-ins from a re-imported list count too. | Sidebar → Event tools → Check-in · `#/checkin` or `#/checkin/<event id>`; Check-in button on today's and upcoming events |
| **Email guests (demo)** | Write an invite or reminder for an event's guests with fields filled per person, preview, send a test, send to everyone not yet emailed. Nothing is delivered: emails go to Leader's outbox. Replies come through Leader's own RSVP page. | Sidebar → Event tools → Email guests · `#/emails/<event id>`; Email guests button on an event |
| **RSVP page** | The Yes / No page a guest sees from an email's buttons. Answers show on Email guests and count as guests for check-in. | `#/rsvp/<email id>` (opened from an email in the outbox) |
| **Guests to invite** | Build an event's invite list from everyone: filter by past guest lists, interests ("Match this event's topics"), seniority and tags; export a CSV for Luma. | Add / Edit guests on an event, or when creating one |
| **Event playbook** | Before: companies worth briefing, who meets them, waitlisted Hot leads, briefing CSV. During: who to meet and who says hello. After: people by tier with a follow-up email per tier (demo outbox) and "Add N to pipeline". | Sidebar → Event tools → Event playbook · `#/playbook/<event id>`; Playbook button on an event |
| **Smart approvals** | For an oversubscribed upcoming event: rank everyone waiting for a seat on what you choose to favour (returning, topics, seniority, role, organisation limit), tick who to approve, export or copy emails for Luma. Nothing is saved to the database. | Smart approvals button on an upcoming event's page · `#/approvals/<event id>` (not in the sidebar) |
| **Guest lists** | Import a Luma or other CSV export and link it to an event; event details above the header row pre-fill a new event. Change a list's event, open its table view, delete it. After an import, Leader reviews changes and offers to look up the new people. | Sidebar → Event tools → Guest lists · `#/guests`; "Upload CSV" button |
| **Guest list table** | One list as a table: sort, search, status filter, show / hide columns, export the filtered view. | Open on a list in Guest lists |

## Insights (sidebar group)

| Feature | What it does | Where |
|---|---|---|
| **Event impact** | Per past event: who came, new people, Hot leads, decision-makers, new companies, and pipeline credit (meetings, opportunities, won, deal values) under Influenced / First touch / Last touch / Even split. Currency setting. CSV. | Sidebar → Insights → Event impact · `#/impact` |
| **Analytics** | Who registers for what: every person against every event, first-time vs returning, seniority, topics, engines, top organisations and roles. Organisation, role and seniority filters apply to every chart; each chart can be a table. | Sidebar → Insights → Analytics · `#/analytics` |
| **Audience mix** | Compare an event's registrants (everyone / with a place / waitlisted) with your last 6 past events: new or returning, seniority, role, organisation type, tools, biggest organisations, with "What stands out". | Sidebar → Insights → Audience mix · `#/mix` or `#/mix/<event id>`; Audience mix button on an event |
| **Turnout** | Typical show-up rate from headcounts or check-ins, expected turnout for upcoming events, and a table to type in past events' headcounts. | Sidebar → Insights → Turnout · `#/turnout`; pencil on an event's "Came (headcount)" card |
| **Topic demand** | Ideas for the next event: tools your people use that no talk has covered, and topics that drew well but haven't run for a while. | Sidebar → Insights → Topic demand · `#/topics` |
| **Organisations** | Everyone grouped by organisation, with spellings merged: people, came, regulars, first / last seen, trend. A company's page shows turnout per event, who they are, how the name was written, talks given; fix merges ("Not the same", "Merge…", Undo) and set the type. | Sidebar → Insights → Organisations · `#/organisations`, one company at `#/organisations/<name>`; company links on Accounts and Analytics |

## People (sidebar group)

| Feature | What it does | Where |
|---|---|---|
| **Everyone (master list)** | Everyone across all guest lists, matched by email or LinkedIn. Search, filters (organisation, role, seniority, org type, event, topic, engine, tag), one-line summary, export, tag the filtered list. | Sidebar → People → Everyone · `#/people` |
| **Speaker Scout** | Likely speakers ranked by seniority, returning and chosen topics; past speakers marked. Status (Asked, Said yes, Said no, Not a fit) and a note per person. "Who spoke on these topics" with web search links (topics and dates only). | Sidebar → People → Speaker Scout · `#/speakers` |
| **Win-back** | Regulars who stopped coming (came to N events, none of the last M). Filter, sort, export, invite them to an upcoming event. | Sidebar → People → Win-back · `#/win-back` |
| **Career moves** | What people told you at each event next to where they work now: new employer, new job title, moved up, changed between your events. | Sidebar → People → Career moves · `#/career-moves` |

## Team and data (sidebar group)

| Feature | What it does | Where |
|---|---|---|
| **My team** | Add members with a role. A card each: open entries, due now, won, gone quiet. Rename (moves their entries), remove, "Nobody owns these" with Assign, Hot accounts with no owner. | Sidebar → Team and data → My team · `#/team` |
| **Viewing as** | Pick a team member: Today and Follow-ups open on their list, and what you add to the pipeline is theirs. Not a login. | Top of the sidebar, under the logo ("Add your team →" when there's no team) |
| **Privacy** | Export log, sensitive columns that are stored but never used (blank them out), and how forgetting works. | Sidebar → Team and data → Privacy · `#/privacy` |
| **Recycle bin** | Removed people (the organiser and anyone binned) and removed lookups; restore or delete for good. | Sidebar → Team and data → Recycle bin · `#/recycle-bin` |

## Inside other pages

| Feature | What it does | Where |
|---|---|---|
| **Person profile panel** | A side panel (the page stays usable; click another row to switch, X or Escape closes). Job and contact, role and seniority (automatic or set by hand), tags and note, pipeline (stage, owner, follow-up date, deal value, history), current job lookup, engagement, who can introduce you, events, privacy actions. | Click a person on Leads, Everyone, Today, Accounts, an event's attendees, Speaker Scout, Win-back and other lists |
| **Pipeline** | Stages To contact → Contacted → Meeting → Opportunity, closed Won / Lost / Not now; owner, follow-up date (booked automatically), deal value, history. For people and companies. | Profile panel, Accounts' expanded row, Today, Follow-ups, "Add N to pipeline" on Leads |
| **Warm intros** | Up to 3 people who could introduce you to someone (who invited them, colleagues, ex-colleagues, people already in touch), and up to 5 ways into a company. | "Who can introduce you" in the profile panel; "Ways in" in Accounts' expanded row |
| **Engagement and champions** | How they found the event, who referred them, check-ins and no-shows, people they brought. A Champion badge (with the reason on hover) for people who brought someone or keep coming. | Profile panel's Engagement section; Champion badges on Leads, Accounts, Today |
| **Notes and tags** | Your own tags and a private note per person; search, filter and bulk-tag by them. Kept across re-imports. | Profile panel; tag filter on Everyone and the guest picker |
| **Person lookups (enrichment)** | Look up current job title, employer and location (from LinkedIn, or one email) at a cost per lookup: trial of 40, cost estimates, Stop, move results to the recycle bin. Tag someone `no-enrich` to skip them. | "Enrich" button on Everyone; Current job in the profile panel; offered after an import; progress in the sidebar |
| **Monthly refresh** | When Leader opens and lookups are 30+ days old, offers to refresh them (with the cost), or "Not now" for a week. Feeds Signals. | A popup when Leader opens |
| **Do not contact / Forget / Download their data** | Leave someone out of leads, emails, lookups and the pipeline; erase them for good; download everything held about them. | Profile panel's privacy section |
| **Light and dark mode** | Light by default; the choice is remembered. | Moon / sun button, top right |

## Changes

Newest first. One line per change that adds, removes, renames or moves a feature.

| Date | PR | Change |
|---|---|---|
| 2026-12-24 | #60 | Added this tracker (`docs/FEATURES.md`). |
| 2026-12-24 | #59 | Sidebar: daily pages at the top, the rest in folding groups (Event tools, Insights, People, Team and data). Leader opens on Today; Events opens on Past when nothing is upcoming. "Master list" is now "Everyone". |
| 2026-12-23 | #58 | Today in sections with headline numbers; the profile is a side panel; even rows on Everyone; one-line companies on Accounts. |
| 2026-12-23 | #57 | Petrol accent, warm neutrals, Paragraph-style pill buttons and softer cards. |

## Keeping this up to date

Every PR that adds, removes, renames or moves a feature, or changes where you find it, updates this file in the same PR: the feature's row and a line under Changes. Pure styling or internal changes only need a Changes line when you'd notice them.
