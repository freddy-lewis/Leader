import type { ReactNode } from "react"

/** Explanations shown by the "i" buttons (InfoTip), kept in one place so they stay consistent. */
export interface FeatureInfo {
  title: string
  body: ReactNode
}

export const ROLE_INFO: FeatureInfo = {
  title: "Role",
  body: (
    <>
      <p>
        The type of work someone does, whatever their seniority. “SDE1”, “SWE” and “Staff Software Engineer” are all{" "}
        <strong>Software engineering</strong>. Their exact title is under Job title.
      </p>
      <p>
        Once someone’s current job has been looked up (Enrich), their current job title decides their role. What they typed at
        registration is only used when there’s no current title or it’s too vague to place.
      </p>
      <p>
        <strong>Unclear</strong> means the title was too vague to place. Change anyone’s role from their panel; your choice is never
        overwritten.
      </p>
    </>
  ),
}

export const SENIORITY_INFO: FeatureInfo = {
  title: "Seniority",
  body: (
    <>
      <p>
        How senior someone is, judged from their job title, years in data, organisation and role area together: Student, Engineer,
        Senior/Lead engineer, Manager, Executive/Founder, Product/DevRel or Non-technical.
      </p>
      <p>
        Once someone’s current job has been looked up (Enrich), their current job title decides instead. Registration answers are only
        used when there’s no current title or it’s too vague to place.
      </p>
      <p>
        <strong>Unclear</strong> means there wasn’t enough to go on. Set anyone’s seniority by hand from their panel; your choice is
        never overwritten.
      </p>
    </>
  ),
}

export const LEADS_INFO: FeatureInfo = {
  title: "Leads",
  body: (
    <>
      <p>
        Everyone gets a score out of 100. <strong>Fit</strong> (up to 50): seniority +15, role +15, organisation type +10 and naming one
        of your engines +10, for each part that matches your <strong>Ideal customer</strong>. Seniority, role and organisation come from
        their current job once they’ve been looked up.
      </p>
      <p>
        <strong>Engagement</strong> (up to 50): +6 per past event they had a place at (up to 18), +6 if they’ve ever checked in, +12 if
        they registered in the last 3 months (+6 in the last 6), +8 if they’re registered for an upcoming event, +6 if they’re speaking,
        +6 per person they brought through their invite link (up to 12), and −4 per no-show (up to −8).
      </p>
      <p>
        A <strong>Champion</strong> brought someone through their invite link, was checked in at 2 or more events, or had a place at 4
        or more past events and never missed one where check-ins were reliable (most places checked in). Hover the badge to see why
        someone is one. Champions open doors: they’re suggested first for warm intros, and a champion changing jobs is a signal.
      </p>
      <p>
        <strong>Hot</strong> is 65 or more, <strong>Warm</strong> 40 or more, the rest <strong>Nurture</strong>.{" "}
        <strong>Sales-ready</strong> is Hot, or Warm with a fit of 40 or more. Everything is worked out on this computer.
      </p>
    </>
  ),
}

export const ACCOUNTS_INFO: FeatureInfo = {
  title: "Accounts",
  body: (
    <>
      <p>
        People grouped by the company they work at now (merged spellings), and scored out of 100: +10 per person whose fit is 30 or more
        (up to 30), +10 per Manager or Executive/Founder (up to 20), +4 per past event anyone from there came to (up to 20), a fifth of
        their best person’s score, and +10 if someone registered in the last 3 months or is coming to an upcoming event.
      </p>
      <p>
        <strong>Hot</strong> is 65 or more, <strong>Warm</strong> 40 or more. Open a company to see everyone there; the best contact is
        the person with the highest lead score. Students, freelancers and the like aren’t counted as companies.
      </p>
      <p>
        <strong>How you know them</strong> is the company’s timeline, newest first: each of your events with everyone from there who
        registered (checked in, waitlisted, who invited them), the first one marked, people joining or leaving (dated when a repeat lookup
        noticed it; moves found by comparing a lookup with the last registration are grouped, since the move itself isn’t dated), and
        pipeline steps for the company and its people.
      </p>
      <p>
        A <strong>Champion</strong> brought someone through their invite link, was checked in at 2 or more events, or had a place at 4
        or more past events and never missed one where check-ins were reliable. Each adds 5 to the company’s score (up to 10), and they’re
        listed first. Hover the badge to see why someone is one.
      </p>
      <p>
        <strong>Who can introduce you</strong>: people there who keep coming or are champions, people who used to work there, and
        people from elsewhere who invited its people through their invite link. Each person’s profile has the same for them: who
        invited them, who they invited, and colleagues. Going to the same events only strengthens a link, since a big meetup doesn’t
        mean two people met.
      </p>
    </>
  ),
}

export const PLAYBOOK_INFO: FeatureInfo = {
  title: "Event playbook",
  body: (
    <>
      <p>
        <strong>Before</strong>: a briefing for sales on one event. Companies are listed when they’re a Hot or Warm account, someone Hot is
        coming, or they’re in the pipeline; Hot accounts first. Pick who meets each company (it becomes the account’s pipeline owner).
        Waitlisted Hot leads are flagged so you can approve them first in Smart approvals.
      </p>
      <p>
        <strong>During</strong>: who to meet, meaning Hot leads, people from Hot accounts and anyone in the pipeline, with who should say
        hello. The Check-in page flags them as they arrive.
      </p>
      <p>
        <strong>After</strong>: everyone who had a place, by lead tier, with a follow-up email for each tier (saved to the demo outbox, never
        delivered; nobody gets two) and Hot attendees into the pipeline. Do not contact people are left out.
      </p>
    </>
  ),
}

export const PRIVACY_INFO: FeatureInfo = {
  title: "Privacy",
  body: (
    <>
      <p>
        Leader stores every column of every guest list you upload, on this computer. This page shows what it holds, where details go, and
        a log of every CSV export and deletion (the log never records who).
      </p>
      <p>
        <strong>When someone asks:</strong> open their profile. <em>Do not contact</em> keeps them out of guest emails, Leads and Accounts,
        the pipeline, Signals and lookups. <em>Download their data</em> gives everything Leader holds on them.{" "}
        <em>Forget permanently</em> deletes it all and keeps only a one-way fingerprint of their email and LinkedIn, so later uploads skip
        them.
      </p>
      <p>
        <strong>Stored but never used:</strong> phone and WhatsApp numbers, payment amounts, wallet addresses and ad-click ids that came in
        with Luma exports or sheets. Removing them blanks Leader’s copy only.
      </p>
    </>
  ),
}

export const SIGNALS_INFO: FeatureInfo = {
  title: "Signals",
  body: (
    <>
      <p>
        <strong>Champion moved</strong>: someone who brought people through their invite link, was checked in at 2 or more events, or had
        a place at 4 or more with no no-shows, and now works at a different company. Found on a repeat lookup, or by comparing their
        current job with the organisation they gave at their last registration (dated by the lookup). Add the person and their new
        company to the pipeline from the signal.
      </p>
      <p>
        <strong>Job changes</strong> come from looking people up again. When a lookup finds a different job title or employer, Leader
        keeps the old one and notes the date. Each change shows once, as the most useful of: joined a Hot account, promoted (up the ladder
        Student, Engineer, Senior/Lead engineer, Manager, Executive/Founder), left an account in your pipeline, new employer, new job
        title. Spellings of one company count as the same company.
      </p>
      <p>
        <strong>Upcoming events</strong>: an account heats up when 3 or more of its people register for one event; a new decision-maker is
        a Manager or Executive/Founder registered who hasn’t come to a past event.
      </p>
      <p>
        Once lookups are {30} days old, Leader offers to refresh them when it opens (by LinkedIn, about $0.002 each). A refresh that finds
        nothing keeps the last answer. Nothing is spent unless you say yes.
      </p>
    </>
  ),
}

export const IMPACT_INFO: FeatureInfo = {
  title: "Event impact",
  body: (
    <>
      <p>
        <strong>Reach</strong>, for each past event: people who came (a place, not waitlisted), how many it was their first event, Hot
        leads and decision-makers (Manager or Executive/Founder) among them, and companies in the room, with how many came for the first
        time.
      </p>
      <p>
        <strong>Pipeline</strong>: when a person or company first reaches Meeting, Opportunity or Won, the step is credited to events.{" "}
        Pick how the credit is shared: <strong>Influenced</strong> gives every event they came to in the chosen window before the step full
        credit, so one deal can count for several events. <strong>First touch</strong> gives it only to the first event that person (or
        anyone from that company) came to, the one that sourced it. <strong>Last touch</strong> gives it to the latest event before the
        step. <strong>Even split</strong> shares it equally among those events (with the first one), so the events add up to the deals.
        The summary line counts each deal once. If the models disagree, the answer depends on how you count. Values come from the deal value on Opportunity and Won. If a company is in the pipeline as an account, its people’s
        steps fold into it so a deal isn’t counted twice.
      </p>
    </>
  ),
}

export const FOLLOW_UPS_INFO: FeatureInfo = {
  title: "Follow-ups",
  body: (
    <>
      <p>
        Leader keeps your sales pipeline: every person or company you hand to the team gets a stage (To contact, Contacted, Meeting,
        Opportunity, then Won, Lost or Not now), an owner from your <strong>Team</strong> and a next follow-up date. Set them in anyone’s
        profile, on a company in Accounts, or add a whole filtered list from Leads.
      </p>
      <p>
        A new stage books the next follow-up for you: 2 days for To contact, 7 after Contacted, 3 after a Meeting, 14 for an Opportunity;
        change the date whenever you like. <strong>Gone quiet</strong> lists anything open for {21} days or more since its last change with
        nothing booked this week. Every change is kept with its date, so later Leader can show which events led to meetings and deals.
      </p>
    </>
  ),
}

export const CAREER_MOVES_INFO: FeatureInfo = {
  title: "Career moves",
  body: (
    <>
      <p>
        The older data: the organisation and job title each person typed at every event they registered for, oldest first, with
        repeats folded together. Next to it, their current job once they’ve been looked up with Enrich.
      </p>
      <p>
        <strong>New employer</strong> and <strong>New job title</strong> compare their current job with their last registration
        (different spellings of one company count as the same). <strong>Moved up</strong> compares the seniority of the two job
        titles: Student, Engineer, Senior/Lead engineer, Manager, Executive/Founder. <strong>Changed between your events</strong> means
        their own answers changed from one registration to the next.
      </p>
    </>
  ),
}

export const WIN_BACK_INFO: FeatureInfo = {
  title: "Win-back",
  body: (
    <>
      <p>Regulars who have stopped coming, so you can invite them back before they drift away for good.</p>
      <p>
        <strong>Who’s listed:</strong> people who came to at least the first number of past events, but haven’t registered for any of
        the last events in the second number. Being waitlisted doesn’t count as coming, anyone registered for an upcoming event is left
        out, and undated lists are ignored.
      </p>
      <p>
        <strong>What you can do:</strong> filter and sort, click a person to see their history, export a CSV, or add everyone shown to
        an upcoming event’s invite list.
      </p>
    </>
  ),
}

export const APPROVALS_INFO: FeatureInfo = {
  title: "Smart approvals",
  body: (
    <>
      <p>
        For an <strong>upcoming</strong> event with more registrations than seats. It ranks everyone still waiting (waitlist or pending
        approval) so you can decide who gets a seat.
      </p>
      <p>The top of the list is ticked to fill the seats. Tick or untick anyone; your changes are remembered in this browser.</p>
      <p>
        Leader doesn’t approve anyone itself: export the list or copy the emails, then approve them in Luma. Nothing here changes your
        data.
      </p>
    </>
  ),
}

export const SCORING_INFO: FeatureInfo = {
  title: "How the score works",
  body: (
    <>
      <p>Points come only from what you choose to favour, and each one appears under Why:</p>
      <ul className="list-disc pl-4">
        <li><strong>Returning guests:</strong> +2 per past event they came to, up to +6</li>
        <li><strong>Interest in this event’s topics:</strong> +1 per matching topic, up to +3</li>
        <li><strong>Seniority</strong> you pick: +3</li>
        <li><strong>Role</strong> you pick: +3</li>
      </ul>
      <p>
        <strong>At most N per organisation</strong> skips people once that many from their organisation have a seat, counting those
        already approved. Ties go to whoever came to more events.
      </p>
    </>
  ),
}

export const SPEAKERS_INFO: FeatureInfo = {
  title: "Speaker Scout",
  body: (
    <>
      <p>
        Likely speakers from your own audience: everyone who has come to a past event, best matches first. People you’ve asked or who
        have spoken stay listed too.
      </p>
      <p>
        <strong>Spoke at</strong> comes from the speakers on each event’s page, matched to people by name. If two people share a name,
        the speaker’s organisation decides.
      </p>
      <p>
        <strong>Status</strong> and the <strong>note</strong> are yours to keep track of who you’ve asked and what they said. They’re
        saved and kept through re-imports.
      </p>
    </>
  ),
}

export const SPEAKER_SCORE_INFO: FeatureInfo = {
  title: "How the score works",
  body: (
    <>
      <p>Each point appears under Why:</p>
      <ul className="list-disc pl-4">
        <li><strong>Seniority:</strong> +3 Executive/Founder or Senior/Lead engineer, +2 Manager or Product/DevRel, +1 Engineer</li>
        <li><strong>Returning:</strong> +1 per past event they came to, up to +4 (waitlisted doesn’t count)</li>
        <li><strong>Topics:</strong> +2 per topic here that they’ve shown interest in, up to +6</li>
      </ul>
      <p>The topics start as your next event’s. Change them to scout for a different talk. Ties go to whoever came to more events.</p>
    </>
  ),
}

export const SPEAKER_RECENT_INFO: FeatureInfo = {
  title: "Who spoke on these topics",
  body: (
    <>
      <p>
        <strong>At your events:</strong> speakers from your events’ pages whose talk title mentions one of the topics, within the time
        window. A talk without a title counts if its event was tagged with the topic. <strong>Only them in the list</strong> narrows the list below to those who are on
        your master list.
      </p>
      <p>
        <strong>On the web:</strong> searches that open in your own browser. LinkedIn’s own search can only limit dates to the last month;
        the Google searches cover the whole window. Only the topics and dates go into them, never anything about your guests, and Leader
        doesn’t read the results.
      </p>
    </>
  ),
}

export const ORGS_INFO: FeatureInfo = {
  title: "Organisations",
  body: (
    <>
      <p>
        Everyone on your master list grouped by where they work or study. Click one to see its turnout at each event, its people, its
        regulars and any talks it gave.
      </p>
      <p>
        <strong>Different spellings are merged</strong> automatically: “IBM India Pvt Ltd” and “IBM ISDL” count as IBM, “TCS” as Tata
        Consultancy Services. Only organisation names are checked, never anything about your guests. If two got merged by mistake, split
        them on the organisation’s page.
      </p>
      <p>
        <strong>Came</strong> counts people who got a place at a past event (waitlisted doesn’t count). <strong>Regulars</strong> came to
        3 or more. Answers like “Student” or “Freelance” aren’t organisations and are left out.
      </p>
    </>
  ),
}

export const ORG_TREND_INFO: FeatureInfo = {
  title: "Trend",
  body: (
    <>
      <p>How many of an organisation’s people registered for your last 3 past events, compared with the 3 before:</p>
      <ul className="list-disc pl-4">
        <li><strong>New:</strong> first showed up in the last 3 events (or only for an upcoming one)</li>
        <li><strong>Growing</strong> or <strong>Shrinking:</strong> more or fewer people than before</li>
        <li><strong>Steady:</strong> the same number</li>
        <li><strong>Gone quiet:</strong> came before, but no one in the last 3 events</li>
      </ul>
    </>
  ),
}

export const ORG_SPELLINGS_INFO: FeatureInfo = {
  title: "Written as",
  body: (
    <>
      <p>
        The ways this organisation is written, merged into one: as people typed it, or as their current employer (once they’ve been
        looked up with Enrich). The most common spelling is used as its name.
      </p>
      <p>
        If one of them is really a different organisation, hover it and choose <strong>Not the same</strong>. It becomes its own
        organisation, and that choice is kept through re-imports.
      </p>
    </>
  ),
}

export const TURNOUT_INFO: FeatureInfo = {
  title: "Turnout",
  body: (
    <>
      <p>
        How many actually came: your <strong>headcount</strong> (your best count of people in the room) if you’ve added one, otherwise the
        people <strong>checked in</strong> at the door on the Check-in page or in Luma. A headcount wins because it also covers walk-ins
        and anyone not checked in.
      </p>
      <p>
        The <strong>show-up rate</strong> is that number out of the people who had a place (registered, not waitlisted).
      </p>
      <p>
        <strong>Expected turnout</strong> for an upcoming event is its people with a place × the typical show-up rate of past events.
        The range covers the middle half of those rates once 4 or more events are counted (the lowest to the highest before that). It
        gets better with every event you count.
      </p>
    </>
  ),
}

export const TOPICS_INFO: FeatureInfo = {
  title: "Topic demand",
  body: (
    <>
      <p>Helps choose what your next event is about, from two signals:</p>
      <p>
        <strong>Tools people use:</strong> what they said on registration forms (“which engines / warehouses are you working with?”),
        compared with the talks you’ve had. A popular tool no talk has covered is unmet demand.
      </p>
      <p>
        <strong>Topics you’ve run:</strong> how many registered for events tagged with each topic, compared with a typical event, and
        how long ago it last ran.
      </p>
      <p>Only topics and tools are counted; nothing about individual people is shown here.</p>
    </>
  ),
}

export const TOPIC_DRAW_INFO: FeatureInfo = {
  title: "vs nearby",
  body: (
    <>
      <p>
        Registrations at each event with this topic, against the middle of the 4 events closest to it in date, averaged. +40% means its
        events drew 40% more people than the events around them.
      </p>
      <p>
        Comparing with nearby events rather than all of them allows for your events growing over time. Most events have several topics,
        though, so a topic shares the credit with the others on the same event.
      </p>
    </>
  ),
}

export const MIX_INFO: FeatureInfo = {
  title: "Audience mix",
  body: (
    <>
      <p>
        Who registered for this event, against who usually comes: everyone registered (waitlist included) for your last 6 past events
        before it, counted once per event.
      </p>
      <p>
        Shares count only people with a known value. Someone with no job title, or one that couldn’t be grouped, is left out of
        seniority and role. <strong>What stands out</strong> lists differences of 5 points or more where both sides have at least 30
        people.
      </p>
      <p>
        For an upcoming event with a waitlist, compare everyone registered, those with a place and those waitlisted, to see who to
        approve to balance the room. Approving still happens in Luma.
      </p>
    </>
  ),
}

export const CHECKIN_INFO: FeatureInfo = {
  title: "Check-in",
  body: (
    <>
      <p>
        Check people in at the door. Type part of a name, email or organisation; when only one person is left, press <strong>Enter</strong>{" "}
        to check them in and the box clears for the next guest.
      </p>
      <p>
        Everyone registered for the event is listed, waitlisted people included (marked), and so is anyone who said yes on Leader’s
        RSVP page. Upcoming events are listed even before their guest list is imported. Check-ins are saved on this computer and
        count as real attendance: on the event page, and in Turnout instead of a headcount.
      </p>
      <p>
        If you check people in with Luma instead, re-import the guest list afterwards: Luma’s check-in times are read too, and show as
        “Checked in (Luma)”.
      </p>
    </>
  ),
}

export const TEAM_INFO: FeatureInfo = {
  title: "My team",
  body: (
    <>
      <p>
        The people who follow up leads and accounts. Each card shows what they own (open entries by stage), what’s due today or overdue,
        what they’ve won, value in opportunities, entries gone quiet for 21+ days, and when they last updated anything. Renaming someone
        moves everything they own to the new name; removing someone keeps their name on their entries until you move them.
      </p>
      <p>
        <strong>Viewing as</strong> (in the sidebar) says who’s using Leader in this browser. Today and Follow-ups open on their list, and
        people and companies they add to the pipeline get them as owner. It isn’t a login: Leader runs on this computer and team members
        don’t get emails.
      </p>
      <p>
        <strong>Assign</strong> shares out open pipeline entries with no owner: someone at a company a teammate already owns goes to that
        teammate, and the rest go in turn to whoever has least on their plate. <strong>Hot accounts with no owner</strong> lists the
        companies worth covering; picking an owner adds the company at To contact.
      </p>
    </>
  ),
}

export const TODAY_INFO: FeatureInfo = {
  title: "Today",
  body: (
    <>
      <p>
        One list of what to do now, most urgent first: follow-ups due today or overdue, today’s event (check-in and who to meet), events in
        the next 7 days (brief sales), events in the last 7 days whose guests haven’t all had a follow-up, signals from the last 14 days
        nobody has picked up (champion moved, joined a Hot account, account heating up, new decision-maker, promoted, left an account),
        the 5 best Hot leads not in the pipeline, and pipeline entries with no change for 21 days and nothing booked this week.
      </p>
      <p>
        Each person or company appears once, at its most urgent. Filter by owner to see one person’s list; events, signals and leads have
        no owner yet. Act from the list: add to the pipeline, update a stage, or open the briefing or check-in.
      </p>
    </>
  ),
}
