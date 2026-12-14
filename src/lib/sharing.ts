/**
 * Worker sharing (C2): who sees each part of a worker's profile. Pure — no
 * database access (sharing-data.ts loads and saves).
 *
 * - Each part (four scorecard groups, availability, credentials) has one of
 *   three audiences. A worker with no saved choice gets DEFAULT_SHARING:
 *   organizations they applied to or accepted an invitation from, for every
 *   part, and not findable. That matches what organizations saw before C2.
 * - canSee() is the only place an audience is turned into yes or no. Every
 *   screen that shows a worker's numbers to someone else goes through it.
 * - Nothing here ranks or scores a worker; a hidden part is "not shared",
 *   never a zero.
 */
import type { Validated } from "@/lib/experience";
import { hasHiddenChars } from "@/lib/text-guard";

export type ShareAudience = "RELATIONSHIP" | "ANY_APPROVED_ORG" | "NOBODY";
export type ShareGroup = "output" | "quality" | "reliability" | "history";
export type SharePart = ShareGroup | "availability" | "credentials" | "volunteer";
export type WorkType = "PETITION" | "CANVASS";

export const SHARE_GROUPS: ShareGroup[] = ["output", "quality", "reliability", "history"];
export const SHARE_PARTS: SharePart[] = [...SHARE_GROUPS, "availability", "credentials", "volunteer"];

/** Who counts as "an organization you work with" (orgHasRelationship): one phrase, used everywhere. */
export const RELATIONSHIP_PHRASE = "apply to, claim a spot with or accept an invite from";

export const AUDIENCE_OPTIONS: Array<{ value: ShareAudience; label: string }> = [
  { value: "RELATIONSHIP", label: `Organizations I ${RELATIONSHIP_PHRASE}` },
  { value: "ANY_APPROVED_ORG", label: "Any organization Turfcut has approved" },
  { value: "NOBODY", label: "Nobody" },
];

/** What's in each part (approved as C2-Q1). */
export const PART_DETAILS: Record<SharePart, { label: string; covers: string }> = {
  output: { label: "Output rates", covers: "Doors per hour, doors per shift, signatures per hour" },
  quality: { label: "Quality", covers: "Signature acceptance rate, contact rate" },
  reliability: { label: "Reliability", covers: "Show rate" },
  // Experience records are campaigns, states and dates worked, so they go with this part (pending Caden's confirmation).
  history: { label: "Hours and history", covers: "Verified shifts, active hours, campaigns, states and dates worked, totals, and the experience you list" },
  availability: { label: "Availability", covers: "Your usual week, date exceptions and note" },
  credentials: { label: "Credentials", covers: "Name, verification level and expiry of each credential" },
  // Totals only: which campaigns someone volunteered for could say what they believe (working agreement 4).
  volunteer: { label: "Volunteer work", covers: "Totals of your verified volunteer shifts, hours, doors and contacts, and how many organizations; never which campaigns or organizations" },
};

/** The scorecard metric each average belongs to (C2-Q1). */
export const METRIC_GROUP: Record<string, ShareGroup> = {
  doorsPerActiveHour: "output",
  doorsPerCompletedShift: "output",
  signaturesPerActiveHour: "output",
  acceptanceRate: "quality",
  contactRate: "quality",
  showRate: "reliability",
};

export interface SharingChoices {
  audiences: Record<SharePart, ShareAudience>;
  readReceipts: boolean;
  findable: boolean;
  workTypes: WorkType[];
  /** The city or ZIP the worker typed. Never a location from the phone. */
  homeArea: string | null;
  travelMiles: number | null;
}

/**
 * The Who sees what page's own words, kept here so a test can pin them to
 * SHARING_TEXT_VERSION (with RELATIONSHIP_PHRASE, AUDIENCE_OPTIONS and
 * PART_DETAILS above): changing any of them is a wording change, so it bumps
 * the version and every worker is asked again. Layout changes never touch them.
 */
export const SHARING_COPY = {
  lead: 'Choose who sees each part of your profile. Anything you don\'t share shows as "not shared" to organizations, never as a zero, and is never used to rank you.',
  lastChanged: (date: string) => `You last changed these on ${date}. Earlier choices are kept on record, never overwritten.`,
  notChanged: `You haven't changed anything yet: organizations you ${RELATIONSHIP_PHRASE} see your profile, nobody else does, and nobody can find you.`,
  politicalFitHint: "Your political-fit answers have their own settings, under Political fit on your profile.",
  approvedHint:
    "\u201cAny organization Turfcut has approved\u201d matters when you let organizations find you (below): an approved organization you haven't applied to then sees those parts when you come up as a match for one of its jobs. Otherwise an organization sees your profile only after you apply, claim a spot or accept its invitation.",
  volunteerHint:
    "Nobody sees your volunteer work unless you choose otherwise, and it is never used to match or rank you, whoever sees it. An organization you volunteer for always sees the shifts it scheduled and reviewed. Signing up to volunteer counts as applying, for every setting on this page.",
  findableLabel: "Let organizations find me",
  workTypesLabel: "Work I want to be found for",
  workTypeLabels: { PETITION: "Petition", CANVASS: "Canvass" } satisfies Record<WorkType, string>,
  homeAreaLabel: "City or ZIP you'd travel from",
  /** With MAX_TRAVEL_MILES, which the test pins too: the limit is part of what the worker agrees to. */
  travelMilesLabel: (max: number) => `How far you'd travel (miles, up to ${max})`,
  findableHelp:
    "Off by default. When it's on, organizations Turfcut has approved can find you for the work you pick, on published jobs within the distance you set of the place you type, and invite you. They see your name, the distance rounded to 5 miles, the distance you'd travel, and the parts above you share with any approved organization. They never see the place you type. Turfcut never uses your phone's location. Turning it off clears the place and distance.",
} as const;

/**
 * The first-run setup's words (/profile/setup, C2.6). Done there records the
 * choices under SHARING_TEXT_VERSION too, so these are pinned with it in
 * sharing-copy.test.ts, like SHARING_COPY, with the step titles (SETUP_STEPS,
 * lib/setup-flow) and the button that confirms them.
 */
export const SETUP_COPY = {
  audienceShort: {
    RELATIONSHIP: `Organizations you ${RELATIONSHIP_PHRASE}`,
    ANY_APPROVED_ORG: "Any organization Turfcut has approved",
    NOBODY: "Nobody",
  } satisfies Record<ShareAudience, string>,
  workWords: { PETITION: "petition", CANVASS: "canvass" } satisfies Record<WorkType, string>,
  scorecardIntro: 'Each part of your scorecard has its own audience. Anything not shared shows as "not shared", never a zero.',
  volunteerIntro: (covers: string) => `Your unpaid work, kept apart from your paid scorecard and never used to match or rank you. It covers: ${covers.toLowerCase()}.`,
  availabilityIntro: (covers: string) => `When you're usually free, for schedulers. Never scored. It covers: ${covers.toLowerCase()}.`,
  credentialsIntro: (covers: string) => `Registrations, notary status and training. Organizations see the ${covers.toLowerCase()}, never the number.`,
  seenBy: (audience: string) => `Seen by: ${audience}.`,
  findableIntro:
    "Whether approved organizations can find you for work near you, and for which kind. They'd see your name, a rounded distance, how far you'd travel and what you share with any approved organization, never the place itself. Off unless you turn it on; it uses only a city or ZIP you type, never your phone's location.",
  findableOn: (work: string, miles: number | null, area: string | null) => `On: ${work} work, within ${miles} miles of ${area}.`,
  findableOff: "Off.",
  skipKeepsDefaults: `Skipping keeps the defaults: organizations you ${RELATIONSHIP_PHRASE} see your profile, and nobody can find you.`,
  skipKeepsCurrent: "Skipping keeps your current choices.",
  /** The act of agreeing: its words are part of what the worker confirms. */
  confirmLabel: "Done, keep these choices",
} as const;

/** A typed home area as it is saved: trimmed, inner runs of space made one. */
export const normalizeArea = (text: string) => text.trim().replace(/\s+/g, " ");

/** Findable, but the saved home area can't be placed (Matches can't use it): a status, not consent wording. */
export const unplacedAreaWarning = (area: string) =>
  `Turfcut can't place \u201c${area}\u201d, so organizations can't find you yet. Type a ZIP code, or a city with its state (\u201cAurora, CO\u201d).`;

/**
 * Bump when the sharing wording on the worker's screens (Who sees what, and
 * the setup) changes: every worker is asked again, on Today and on Profile.
 */
export const SHARING_TEXT_VERSION = "v5-2026-12-13";

/**
 * Lists the workers who dismissed the sharing note on Today, on this device.
 * Named for the wording, so a new wording brings the note back.
 */
export const SHARING_NOTE_COOKIE = `tc_sharing_note_${SHARING_TEXT_VERSION}`;
const NOTE_MAX_WORKERS = 8;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function noteDismissedBy(cookie: string | undefined, workerId: string): boolean {
  return !!cookie && cookie.split(".").includes(workerId);
}

/** The cookie value after this worker dismisses the note: ids only, newest last, at most 8. */
export function withDismissal(cookie: string | undefined, workerId: string): string {
  const ids = (cookie ?? "").split(".").filter((id) => UUID.test(id) && id !== workerId);
  return [...ids, workerId].slice(-NOTE_MAX_WORKERS).join(".");
}

export const DEFAULT_SHARING: SharingChoices = {
  // Volunteer work is seen by nobody until the worker chooses (VOLUNTEERS.md decision 3).
  audiences: { output: "RELATIONSHIP", quality: "RELATIONSHIP", reliability: "RELATIONSHIP", history: "RELATIONSHIP", availability: "RELATIONSHIP", credentials: "RELATIONSHIP", volunteer: "NOBODY" },
  readReceipts: false,
  findable: false,
  workTypes: [],
  homeArea: null,
  travelMiles: null,
};

/**
 * Who is looking. An organization counts only when Turfcut approved it;
 * "relationship" means the worker applied to, claimed or accepted one of its
 * jobs (RELATIONSHIP_STATUSES), never an invitation alone.
 */
export type Viewer =
  | { kind: "self" }
  | { kind: "org"; approved: boolean; relationship: boolean }
  | { kind: "public" };

/**
 * ANY_APPROVED_ORG is what Matches (C3.4) shows of a findable worker to an
 * approved organization they have no relationship with — and only when the
 * worker confirmed under the wording that says so (SHARING_TEXT_VERSION).
 */
export function canSee(audience: ShareAudience, viewer: Viewer): boolean {
  if (viewer.kind === "self") return true;
  if (viewer.kind !== "org" || !viewer.approved) return false;
  if (audience === "ANY_APPROVED_ORG") return true;
  if (audience === "RELATIONSHIP") return viewer.relationship;
  return false;
}

export function visibleParts(choices: SharingChoices, viewer: Viewer): Record<SharePart, boolean> {
  return Object.fromEntries(SHARE_PARTS.map((p) => [p, canSee(choices.audiences[p], viewer)])) as Record<SharePart, boolean>;
}

export const MAX_TRAVEL_MILES = 500;
const HOME_AREA_MAX = 80;
const AUDIENCES = AUDIENCE_OPTIONS.map((o) => o.value);
const WORK_TYPES: WorkType[] = ["PETITION", "CANVASS"];

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Checks a save from the worker's form (or anything posing as one). */
export function validateSharing(raw: unknown): Validated<SharingChoices> {
  const errors: Record<string, string> = {};
  const r = obj(raw) ?? {};
  const a = obj(r.audiences) ?? {};

  const audiences = {} as Record<SharePart, ShareAudience>;
  for (const part of SHARE_PARTS) {
    const v = a[part];
    if (typeof v === "string" && (AUDIENCES as string[]).includes(v)) audiences[part] = v as ShareAudience;
    else errors[part] = `Choose who can see your ${PART_DETAILS[part].label.toLowerCase()}.`;
  }
  if (Object.keys(a).some((k) => !(SHARE_PARTS as string[]).includes(k))) errors.audiences = "Unknown sharing choice.";

  const readReceipts = r.readReceipts === undefined ? false : r.readReceipts;
  if (typeof readReceipts !== "boolean") errors.readReceipts = "Read receipts are on or off.";
  const findable = r.findable === undefined ? false : r.findable;
  if (typeof findable !== "boolean") errors.findable = "Choose whether organizations can find you.";

  const rawTypes = r.workTypes === undefined ? [] : r.workTypes;
  const workTypes = Array.isArray(rawTypes) && rawTypes.every((t) => (WORK_TYPES as unknown[]).includes(t)) ? [...new Set(rawTypes as WorkType[])].sort() : null;
  if (!workTypes) errors.workTypes = "Pick petition, canvass or both.";

  const area = typeof r.homeArea === "string" ? normalizeArea(r.homeArea) : r.homeArea ?? null;
  let homeArea: string | null = null;
  if (area === null || area === "") homeArea = null;
  else if (typeof area === "string" && area.length <= HOME_AREA_MAX && !hasHiddenChars(area, true)) homeArea = area;
  else errors.homeArea = `Type a city or ZIP (up to ${HOME_AREA_MAX} characters).`;

  const miles =
    r.travelMiles === "" || r.travelMiles === undefined || r.travelMiles === null
      ? null
      : typeof r.travelMiles === "string"
        ? /^\d{1,3}$/.test(r.travelMiles.trim()) ? Number(r.travelMiles.trim()) : NaN
        : r.travelMiles;
  let travelMiles: number | null = null;
  if (miles === null) travelMiles = null;
  else if (typeof miles === "number" && Number.isInteger(miles) && miles >= 1 && miles <= MAX_TRAVEL_MILES) travelMiles = miles;
  else errors.travelMiles = `Travel distance is a whole number of miles, 1 to ${MAX_TRAVEL_MILES}.`;

  if (findable === true) {
    if (workTypes && workTypes.length === 0) errors.workTypes ??= "Pick the work you want to be found for.";
    if (homeArea === null && !errors.homeArea) errors.homeArea = "Type the city or ZIP you'd travel from.";
    if (travelMiles === null && !errors.travelMiles) errors.travelMiles = "Choose how far you'd travel.";
  } else {
    // Not findable: Turfcut keeps no home area, radius or work types.
    delete errors.workTypes;
    delete errors.homeArea;
    delete errors.travelMiles;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: findable
      ? { audiences, readReceipts: readReceipts as boolean, findable: true, workTypes: workTypes!, homeArea, travelMiles }
      : { audiences, readReceipts: readReceipts as boolean, findable: false, workTypes: [], homeArea: null, travelMiles: null },
  };
}

export function sameSharing(a: SharingChoices, b: SharingChoices): boolean {
  return (
    SHARE_PARTS.every((p) => a.audiences[p] === b.audiences[p]) &&
    a.readReceipts === b.readReceipts &&
    a.findable === b.findable &&
    a.workTypes.join() === b.workTypes.join() &&
    a.homeArea === b.homeArea &&
    a.travelMiles === b.travelMiles
  );
}

/** A stored WorkerSharing row as choices. */
export function sharingFromRow(row: {
  outputAudience: ShareAudience;
  qualityAudience: ShareAudience;
  reliabilityAudience: ShareAudience;
  historyAudience: ShareAudience;
  availabilityAudience: ShareAudience;
  credentialsAudience: ShareAudience;
  volunteerAudience: ShareAudience;
  readReceipts: boolean;
  findable: boolean;
  /** As stored (JobType[]). Only the types this page offers are kept; phone banking is not one yet. */
  workTypes: readonly string[];
  homeArea: string | null;
  travelMiles: number | null;
}): SharingChoices {
  return {
    audiences: {
      output: row.outputAudience,
      quality: row.qualityAudience,
      reliability: row.reliabilityAudience,
      history: row.historyAudience,
      availability: row.availabilityAudience,
      credentials: row.credentialsAudience,
      volunteer: row.volunteerAudience,
    },
    readReceipts: row.readReceipts,
    findable: row.findable,
    workTypes: row.workTypes.filter((t): t is WorkType => (WORK_TYPES as readonly string[]).includes(t)).sort(),
    homeArea: row.homeArea,
    travelMiles: row.travelMiles,
  };
}

/** Choices as WorkerSharing columns. */
export function sharingToRow(c: SharingChoices) {
  return {
    outputAudience: c.audiences.output,
    qualityAudience: c.audiences.quality,
    reliabilityAudience: c.audiences.reliability,
    historyAudience: c.audiences.history,
    availabilityAudience: c.audiences.availability,
    credentialsAudience: c.audiences.credentials,
    volunteerAudience: c.audiences.volunteer,
    readReceipts: c.readReceipts,
    findable: c.findable,
    workTypes: c.workTypes,
    homeArea: c.homeArea,
    travelMiles: c.travelMiles,
  };
}
