/**
 * A worker's profile as one organization sees it (C2.6). Pure. The
 * organization's worker page and the worker's own preview both build the
 * page here and draw it with <OrgProfileSections>, so the preview can't
 * drift from the real view.
 *
 * - Scorecard, availability and credentials: only the parts the worker
 *   shares with this viewer (visibleParts). A withheld part is "not shared",
 *   never a zero.
 * - Experience records are hours and history (campaigns, states and dates
 *   worked), so they follow that part's audience. References are
 *   third-party contact details: an organization learns only that one
 *   exists.
 * - Political fit: employerFitView, so only what the worker authorized, and
 *   expired or outdated consent authorizes nothing.
 * - An unapproved organization or the public (a closed account reads as
 *   the public, orgViewer) gets no part of the profile and no name. Only
 *   the kinds of work (petition, canvass) stay, as on every view, each
 *   marked "not shared".
 */
import { orgAvailabilityView, type Availability } from "@/lib/availability";
import { expiryToday, orgCredentialView, type CredentialRow } from "@/lib/credentials";
import { effectivePreference, employerFitView } from "@/lib/political-fit";
import type { Period, Scorecard, VolunteerRecord } from "@/lib/scorecard";
import { shareScorecardPeriodsForOrg } from "@/lib/shared-scorecard";
import { visibleParts, type SharingChoices, type Viewer } from "@/lib/sharing";

/** Everything about the worker that the view may draw from. */
export interface ProfileSource<E extends { referenceContact: string | null }> {
  displayName: string;
  sharing: SharingChoices;
  periods: Record<Period, Scorecard>;
  availability: Availability;
  /** The current wallet (currentCredentials). */
  credentials: CredentialRow[];
  experience: E[];
  preference: Parameters<typeof effectivePreference>[0];
  /** Volunteer work, apart from the paid scorecard (loadVolunteerRecord); null = none. */
  volunteer: VolunteerRecord | null;
}

/**
 * What an organization sees of volunteer work: totals only. Which campaigns or
 * organizations someone volunteered for could say what they believe (working
 * agreement 4), so neither is ever shown to an organization.
 */
export interface SharedVolunteer {
  verifiedShifts: number;
  activeHours: number;
  doorsAttempted: number;
  contacts: number;
  organizationsCount: number;
}

export function shareVolunteer(record: VolunteerRecord | null, shared: boolean): SharedVolunteer | null | "withheld" {
  if (!shared) return "withheld";
  if (!record || record.verifiedShifts === 0) return null;
  const { verifiedShifts, activeHours, doorsAttempted, contacts, organizationsCount } = record;
  return { verifiedShifts, activeHours, doorsAttempted, contacts, organizationsCount };
}

export type OrgOrPublic = Exclude<Viewer, { kind: "self" }>;

/**
 * `fitRelationship`: whether this organization's relationship counts for political fit, which is paid work only
 * (orgHasFitRelationship). Required, so no organization-facing caller can forget it and show fit answers through a
 * volunteer sign-up.
 */
export function orgProfileView<E extends { referenceContact: string | null }>(src: ProfileSource<E>, viewer: OrgOrPublic, now: Date, fitRelationship: boolean) {
  const parts = visibleParts(src.sharing, viewer);
  const approvedOrg = viewer.kind === "org" && viewer.approved;
  return {
    displayName: approvedOrg ? src.displayName : null,
    scorecard: shareScorecardPeriodsForOrg(src.periods, parts),
    availability: orgAvailabilityView(src.availability, parts.availability, now.toISOString().slice(0, 10)),
    credentials: orgCredentialView(src.credentials, parts.credentials),
    /** Its own audience, Nobody by default; never part of the scorecard, Matches or ranking. */
    volunteer: shareVolunteer(src.volunteer, parts.volunteer),
    /** "Today" for credential expiry (expiryToday). */
    today: expiryToday(now),
    experience: parts.history
      ? src.experience.map(({ referenceContact, ...r }) => ({ ...r, hasReference: referenceContact !== null }))
      : ("withheld" as const),
    // Issue overlap is per campaign, so this job-independent view never shows
    // it; it appears on each applicant's hiring snapshot. The full
    // questionnaire is never shown.
    fit: employerFitView(effectivePreference(src.preference, now), { orgHasRelationship: approvedOrg && viewer.relationship && fitRelationship, campaign: null }),
  };
}
