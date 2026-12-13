/**
 * Volunteers, slice 3 (docs/product/VOLUNTEERS.md): the words for "paid or volunteer, never both, per organization".
 * Pure: the rule itself is read under the hiring locks in engagements-data.ts.
 */

/** Why a volunteer place is refused to someone who has had paid work with the organization. */
export function paidVolunteerMessage(actor: "worker" | "org"): string {
  return actor === "worker"
    ? "You've applied to, been invited to or worked a paid job with this organization, so you can't volunteer for it. A person is either paid by an organization or volunteers for it, never both."
    : "This worker has applied to, been invited to or worked a paid job with your organization, so they can't volunteer for it. A person is either paid by an organization or volunteers for it, never both.";
}

/** The history line on each volunteer sign-up a paid hire ends (the worker reads it). */
export const HIRED_FOR_PAY_NOTE = "Ended when you were hired for pay by this organization: a person is either paid by an organization or volunteers for it, never both.";

/** The reason on each unstarted volunteer shift a paid hire cancels (shown on the shift; excused on the scorecard). */
export const HIRED_FOR_PAY_REASON = "Hired for pay by this organization";

/** A paid hire waits while one of the worker's volunteer shifts with the organization is under way. */
export const VOLUNTEER_SHIFT_UNDER_WAY = "Check out of your volunteer shift with this organization first. Taking a paid job with it ends your volunteer sign-ups there.";

/** The join buttons' words on a volunteer job. */
export function joinLabels(volunteer: boolean) {
  return volunteer
    ? { apply: "Sign up to volunteer", applying: "Signing up…", claim: "Volunteer for a spot", claiming: "Signing up…" }
    : { apply: "Apply for This Job", applying: "Applying…", claim: "Claim a spot", claiming: "Claiming…" };
}
