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
        Job titles are grouped by <strong>Jev</strong>, TypeSafe’s AI classifier, into types of work, whatever the seniority.
        “SDE1”, “SWE” and “Staff Software Engineer” are all <strong>Software engineering</strong>.
      </p>
      <p>Only the job title is sent to Jev, never names or emails. Each title is classified once and remembered.</p>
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
        Grouped by <strong>Jev</strong> from a person’s job title, years in data, organisation and role area together: Student,
        Engineer, Senior/Lead engineer, Manager, Executive/Founder, Product/DevRel or Non-technical.
      </p>
      <p>When Jev isn’t confident about the whole picture it uses the job title alone, and below 60% confidence it shows Unclear.</p>
      <p>Set anyone’s seniority by hand from their panel; your choice is never overwritten.</p>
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
