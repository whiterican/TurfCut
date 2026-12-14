/**
 * Jobs: validation, campaign disclosure, the publish gate, job-card answers
 * and worker-side exclusions. Pure functions — no database access.
 *
 * Rules (CLAUDE.md + spec pp. 7, 11, 13–15):
 * - Jurisdiction hard stop: a job cannot publish with an unknown, unapproved,
 *   superseded, not-yet-effective or expired rule profile. Every blocking
 *   reason is returned, in plain language — never a silent default.
 * - Compensation: hourly is always allowed; shift-rate only where the
 *   jurisdiction lists it; per-unit only where it is listed AND the profile
 *   explicitly allows per-unit pay.
 * - No job publishes until the organization is approved, has signed the
 *   contractor terms and has completed its classification review.
 * - Campaigns disclose affiliation, issues and message (spec p.14) using the
 *   same option lists workers answer with, so overlap is a direct comparison
 *   and nothing about a worker is ever inferred.
 */
import type { Prisma } from "@prisma/client";
import type { Validated } from "@/lib/experience";
import { hasLaunchFields, launchBlocker, launchToForm, readLaunch, validateLaunch, type JobLaunch } from "@/lib/job-launch";
import { PHONE_FIELDS, phoneToForm, readPhone, validatePhone, type PhoneSetup } from "@/lib/job-phone";
import { hasToolsFields, readTools, toolsToForm, validateTools, type JobTools } from "@/lib/job-tools";
import {
  boundaryText,
  CAMPAIGN_TYPES as FIT_CAMPAIGN_TYPES,
  ISSUES,
  PARTIES,
  type FitPreferences,
  type IssueKey,
} from "@/lib/political-fit";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export const JOB_TYPES = [
  { value: "PETITION", label: "Petition circulation" },
  { value: "CANVASS", label: "Door-to-door canvass" },
] as const;

export const COMPENSATION_METHODS = [
  { value: "HOURLY", label: "Hourly" },
  { value: "SHIFT_RATE", label: "Per shift" },
  { value: "PER_UNIT", label: "Per accepted unit" },
  // Unpaid (docs/product/VOLUNTEERS.md). Listed with the pay methods because a jurisdiction's rules allow or refuse it
  // the same way, and a job is one or the other; nothing about pay applies to it.
  { value: "VOLUNTEER", label: "Volunteer (unpaid)" },
] as const;

export const HIRING_MODES = [
  { value: "application", label: "Workers apply" },
  { value: "invite", label: "We invite workers" },
  { value: "instant_claim", label: "Instant claim (first come, up to headcount)" },
] as const;

/** Campaign affiliation a job discloses: a party, or none. */
export const AFFILIATIONS = ["nonpartisan", ...PARTIES] as const;

/**
 * How a job's work is counted. JOB_TYPES is what the forms and filters offer; PHONE (phone banking: calls made and
 * conversations reached) can't be stored until phone banking is switched on: no form offers it (JOB_TYPES),
 * checkTaxonomy has no live phone activity, and the database's "Job_activity_live" check refuses it.
 */
export type JobType = (typeof JOB_TYPES)[number]["value"] | "PHONE";
export type CompensationMethod = (typeof COMPENSATION_METHODS)[number]["value"];
/** The methods that pay. Everything about rates, pay lines and earnings is typed to these. */
export type PaidMethod = Exclude<CompensationMethod, "VOLUNTEER">;
export const PAID_METHODS = COMPENSATION_METHODS.filter((m) => m.value !== "VOLUNTEER") as readonly { value: PaidMethod; label: string }[];
/**
 * Whether volunteering is switched on (docs/product/VOLUNTEERS.md, "Switching it on"). On since its last slice
 * merged. It is still only half of the lock: a place allows volunteer work only once staff list it on that place's
 * rule profile, after counsel's word for that state.
 * TURFCUT_VOLUNTEERS=0 switches it off again, in any environment: an emergency stop that can only restrict. While
 * off, the server refuses to list it on a rule profile, to save a volunteer job and to publish one, whatever is
 * posted; volunteer jobs already published keep running.
 */
const VOLUNTEERING_LIVE = true;
/**
 * The stop is TURFCUT_VOLUNTEERS. It fails safe: unset or empty, or 1/on/true, means live; any other value
 * (0, off, false, "stop", a typo) stops new volunteer jobs. Published volunteer jobs keep running either way.
 */
export function volunteeringLive(): boolean {
  if (!VOLUNTEERING_LIVE) return false;
  const v = (process.env.TURFCUT_VOLUNTEERS ?? "").trim().toLowerCase();
  return v === "" || v === "1" || v === "on" || v === "true";
}
export const VOLUNTEERING_NOT_YET = "Volunteer jobs aren't available right now.";
/**
 * Whether phone banking is switched on (docs/product/PHONE_BANKING.md). Off until its last slice: while off, the
 * server refuses to save a phone job and to publish one, whatever is posted, no form or filter offers it, and the
 * database refuses one too ("Job_activity_live"). Tests and a local dev server switch it on with
 * TURFCUT_PHONE_BANKING=1, which a production build ignores.
 */
const PHONE_BANKING_LIVE = false;
export const phoneBankingLive = (): boolean => PHONE_BANKING_LIVE || (process.env.NODE_ENV !== "production" && process.env.TURFCUT_PHONE_BANKING === "1");
export const PHONE_BANKING_NOT_YET = "Phone banking isn't available yet.";
/** The job types the builder and the feed offer: phone banking only once it is switched on. */
export const offeredJobTypes = (phoneBanking: boolean): readonly { value: JobType; label: string }[] => (phoneBanking ? [...JOB_TYPES, { value: "PHONE", label: "Phone banking" }] : JOB_TYPES);
/** A volunteer job: unpaid by its nature, so no rate, no pay line, no earnings (docs/product/VOLUNTEERS.md). */
export const isVolunteer = (method: string | null | undefined): method is "VOLUNTEER" => method === "VOLUNTEER";
export type HiringMode = (typeof HIRING_MODES)[number]["value"];
export type Affiliation = (typeof AFFILIATIONS)[number];
export type CampaignType = (typeof FIT_CAMPAIGN_TYPES)[number]["value"];

export interface JobDisclosure {
  campaignType: CampaignType;
  affiliation: Affiliation;
  /** Candidate or measure name, if any. */
  campaignName: string | null;
  /** Positions the campaign takes publicly. */
  issues: Partial<Record<IssueKey, "support" | "oppose">>;
  message: string;
}

export interface SupportContacts {
  emergency: string;
  disputes: string;
  lostMaterials: string;
}

export interface JobRequirements {
  badge: boolean;
  registration: boolean;
  affidavit: boolean;
  training: string | null;
  script: string | null;
}

export interface JobInput {
  type: JobType;
  title: string;
  description: string | null;
  jurisdictionId: string;
  startsAt: Date;
  endsAt: Date;
  city: string;
  state: string;
  compensationMethod: CompensationMethod;
  /** Gross rate in cents; null on a volunteer job, which has none. */
  payRateCents: number | null;
  headcount: number;
  hiringModes: HiringMode[];
  requirements: JobRequirements;
  disclosure: JobDisclosure;
  supportContacts: SupportContacts;
  measureIds: string[];
  cancellationNoticeHours: number;
  /** Null when the submission said nothing about it (kept as stored; staged, set per shift, for a new job). */
  launch: JobLaunch | null;
  /** Null when the submission said nothing about it (kept as stored). */
  tools: JobTools | null;
  /** The organization provides training and badges on this job (PR #187). */
  providesTraining: boolean;
  /** A phone job's place of work and calling hours (lib/job-phone); null on any other job. */
  phone: PhoneSetup | null;
}

// ---------------------------------------------------------------------------
// Validation (form → JobInput)
// ---------------------------------------------------------------------------

const values = (xs: readonly { value: string }[]) => xs.map((x) => x.value) as readonly string[];
const ISSUE_KEYS = ISSUES.map((i) => i.key) as readonly string[];
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The form sends text (repeated keys as lists); POST /api/jobs sends JSON. A value
// in a shape its field doesn't take is refused, never replaced by a default.

/** A text field. Text only: String(n) could change a number (a long phone number, 1e+21). */
function text(raw: Record<string, unknown>, k: string): string {
  const v = raw[k];
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
}

/** A number field: the form's text, or a JSON number (headcount: 10). */
function numText(raw: Record<string, unknown>, k: string): string {
  const v = raw[k];
  return typeof v === "number" && Number.isFinite(v) ? String(v) : text(raw, k);
}

const sent = (v: unknown) => v !== undefined && v !== null && v !== "";
const notText = (raw: Record<string, unknown>, k: string) => sent(raw[k]) && typeof raw[k] !== "string";
const notNumber = (raw: Record<string, unknown>, k: string) => notText(raw, k) && typeof raw[k] !== "number";

/** A requirement flag: a ticked box ("on"), "true"/"false", or a JSON boolean. */
const FLAG_VALUES: unknown[] = [undefined, null, "", false, "false", true, "on", "true"];
const checked = (v: unknown) => v === true || v === "on" || v === "true";

/** Repeated values; null when one isn't text. */
function list(raw: Record<string, unknown>, k: string): string[] | null {
  const v = raw[k];
  if (Array.isArray(v)) return v.every((x) => typeof x === "string") ? (v as string[]) : null;
  return typeof v === "string" ? (v ? [v] : []) : sent(v) ? null : [];
}

/**
 * Validates the job builder's submission. `raw` is FormData flattened with
 * repeated keys as arrays (see formToObject). Issue positions arrive as
 * `issue_<key>` = "support" | "oppose" | "".
 */
export function validateJob(raw: Record<string, unknown>): Validated<JobInput> {
  const { errors, value } = parseJob(raw);
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/**
 * The builder's own check in the browser, which can't read the server's volunteer switch (volunteeringLive): the page
 * hands it over. For the browser only; the server always calls validateJob, so no request can turn the switch on.
 */
export function validateJobInBrowser(raw: Record<string, unknown>, volunteeringSwitch: boolean, phoneBankingSwitch = false): Validated<JobInput> {
  const { errors, value } = parseJob(raw, { volunteering: volunteeringSwitch, phoneBanking: phoneBankingSwitch });
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/**
 * The job builder's submission with the parts a draft can keep so far: the
 * title, type and rule profile the database needs, plus every other field
 * that has no problem. A field with a problem is left out (an invalid rate
 * is never saved as a draft), and the builder says so. Nothing here
 * publishes: the publish gate judges the stored draft as before.
 */
export type DraftInput = Pick<JobInput, "type" | "title" | "jurisdictionId"> &
  Partial<Omit<JobInput, "type" | "title" | "jurisdictionId">> & {
    /** A phone draft's place of work, chosen with its type (the database needs one on every phone job). */
    workMode?: PhoneSetup["mode"];
  };

export function validateDraft(raw: Record<string, unknown>): { ok: true; draft: DraftInput; dropped: string[] } | { ok: false; errors: Record<string, string> } {
  const { errors, value } = parseJob(raw);
  // A phone job's place of work is chosen with its type, in the same step: the row can't be stored without one.
  const must = ["title", "type", "jurisdictionId", ...(text(raw, "type") === "PHONE" ? ["workMode"] : [])].filter((k) => errors[k]);
  if (must.length) return { ok: false, errors: Object.fromEntries(must.map((k) => [k, errors[k]])) };
  const clean = (...keys: string[]) => keys.every((k) => !errors[k]);
  const draft: DraftInput = { type: value.type, title: value.title, jurisdictionId: value.jurisdictionId };
  if (value.type === "PHONE") draft.workMode = text(raw, "workMode") as PhoneSetup["mode"];
  if (clean("description")) draft.description = value.description;
  // Pairs are kept together: a start moved past the stored end would otherwise be saved on its own.
  if (clean("startsAt", "endsAt")) {
    draft.startsAt = value.startsAt;
    draft.endsAt = value.endsAt;
  }
  if (clean("city", "state")) {
    draft.city = value.city;
    draft.state = value.state;
  }
  if (clean("compensationMethod")) draft.compensationMethod = value.compensationMethod;
  // A volunteer draft's rate is null (it has none), which the draft writer stores as "no rate".
  if (clean("payRate")) draft.payRateCents = value.payRateCents;
  if (clean("headcount")) draft.headcount = value.headcount;
  if (clean("hiringModes")) draft.hiringModes = value.hiringModes;
  if (clean("providesTraining")) draft.providesTraining = value.providesTraining;
  // Flags and names are kept one by one: a training name that runs long doesn't drop the badge box.
  draft.requirements = {
    badge: clean("badge") && value.requirements.badge,
    registration: clean("registration") && value.requirements.registration,
    affidavit: clean("affidavit") && value.requirements.affidavit,
    training: clean("training") ? value.requirements.training : null,
    script: clean("script") ? value.requirements.script : null,
  };
  // A disclosure is its type, affiliation and message together (readDisclosure wants all three).
  if (clean("campaignType", "affiliation", "message")) {
    draft.disclosure = { ...value.disclosure, campaignName: clean("campaignName") ? value.disclosure.campaignName : null, issues: clean("issues") ? value.disclosure.issues : {} };
  }
  if (clean("contactEmergency", "contactDisputes", "contactLostMaterials")) draft.supportContacts = value.supportContacts;
  if (clean("measureIds")) draft.measureIds = value.measureIds;
  if (clean("cancellationNoticeHours")) draft.cancellationNoticeHours = value.cancellationNoticeHours;
  const launchKeys = Object.keys(errors).filter((k) => k === "launchMode" || k === "points" || k.startsWith("point_"));
  if (value.type !== "PHONE") {
    if (launchKeys.length === 0) draft.launch = value.launch;
    draft.phone = null;
  } else if (clean(...PHONE_FIELDS)) {
    // Kept whole or not at all (calling hours without their time zone say nothing), and the launch with it: the
    // phone setup lives in the launch, so writing one without the other would drop the stored setup.
    draft.launch = value.launch;
    draft.phone = value.phone;
  }
  if (clean("canvassApp", "toolList", "toolNotes")) draft.tools = value.tools;
  return { ok: true, draft, dropped: Object.keys(errors) };
}

/**
 * Reads every field, noting each problem under the field's key. `value`
 * holds what was read; a field under `errors` holds a placeholder there and
 * is only ever used through validateJob (all or nothing) or validateDraft
 * (which leaves such fields out).
 */
function parseJob(raw: Record<string, unknown>, opts: { volunteering?: boolean; phoneBanking?: boolean } = {}): { errors: Record<string, string>; value: JobInput } {
  const errors: Record<string, string> = {};
  const need = (k: string, label: string, max: number) => {
    const v = text(raw, k);
    if (!v) errors[k] = `${label} is required.`;
    else if (v.length > max) errors[k] = `${label}: keep it under ${max} characters.`;
    return v;
  };

  const type = text(raw, "type");
  const phoneBanking = opts.phoneBanking ?? phoneBankingLive();
  if (type === "PHONE" && !phoneBanking) errors.type = PHONE_BANKING_NOT_YET;
  else if (!values(offeredJobTypes(phoneBanking)).includes(type)) errors.type = phoneBanking ? "Pick petition, canvass or phone banking." : "Pick petition or canvass.";
  const title = need("title", "Title", 120);
  const description = text(raw, "description") || null;
  if (description && description.length > 2000) errors.description = "Keep the description under 2,000 characters.";
  const jurisdictionId = text(raw, "jurisdictionId");
  if (!UUID_RE.test(jurisdictionId)) errors.jurisdictionId = "Pick a jurisdiction.";

  const date = (k: string, label: string) => {
    const v = text(raw, k);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
      errors[k] = `${label} is required (YYYY-MM-DD).`;
      return null;
    }
    return d;
  };
  const startsAt = date("startsAt", "Start date");
  const endsAt = date("endsAt", "End date");
  if (startsAt && endsAt && endsAt < startsAt) errors.endsAt = "End date is before the start date.";

  const city = need("city", "City", 80);
  const state = text(raw, "state").toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) errors.state = "Use a two-letter state code.";

  const compensationMethod = text(raw, "compensationMethod");
  if (!values(COMPENSATION_METHODS).includes(compensationMethod)) errors.compensationMethod = "Pick how workers are paid.";
  const rate = numText(raw, "payRate");
  let payRateCents: number | null = 0;
  if (isVolunteer(compensationMethod)) {
    // Unpaid by its nature: a rate on it would read as pay somewhere. And door canvassing only: volunteer petition
    // circulation has its own state rules and is not offered.
    payRateCents = null;
    if (rate !== "" && Number(rate) !== 0) errors.payRate = "A volunteer job has no pay rate. Leave it empty.";
    if (!(opts.volunteering ?? volunteeringLive())) errors.compensationMethod = VOLUNTEERING_NOT_YET;
    else if (type !== "CANVASS") errors.compensationMethod = "Volunteer jobs are door-to-door canvassing only for now.";
  } else if (!/^\d+(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0 || Number(rate) > 10_000) {
    errors.payRate = "Enter the gross rate in dollars, e.g. 25 or 25.50.";
  } else payRateCents = Math.round(Number(rate) * 100);

  const headcountStr = numText(raw, "headcount");
  const headcount = Number(headcountStr);
  if (!/^\d+$/.test(headcountStr) || headcount < 1 || headcount > 10_000) errors.headcount = "Enter how many workers you need (1–10,000).";

  const modeList = list(raw, "hiringModes");
  const hiringModes = [...new Set(modeList ?? [])];
  if (!modeList || hiringModes.length === 0 || !hiringModes.every((m) => values(HIRING_MODES).includes(m))) {
    errors.hiringModes = "Pick at least one way to hire.";
  }

  const training = text(raw, "training") || null;
  const script = text(raw, "script") || null;
  if (training && training.length > 120) errors.training = "Keep the training name under 120 characters.";
  if (script && script.length > 4000) errors.script = "Keep the script under 4,000 characters.";

  // Disclosure
  const campaignType = text(raw, "campaignType");
  if (!values(FIT_CAMPAIGN_TYPES).includes(campaignType)) errors.campaignType = "Pick the campaign type.";
  const affiliation = text(raw, "affiliation");
  if (!(AFFILIATIONS as readonly string[]).includes(affiliation)) errors.affiliation = "Pick the campaign's affiliation.";
  const campaignName = text(raw, "campaignName") || null;
  if (campaignName && campaignName.length > 120) errors.campaignName = "Keep the name under 120 characters.";
  const issues: JobDisclosure["issues"] = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith("issue_") || v === "" || v === undefined) continue;
    const key = k.slice("issue_".length);
    if (!ISSUE_KEYS.includes(key) || (v !== "support" && v !== "oppose")) errors.issues = "Pick support or oppose for each disclosed issue.";
    else issues[key as IssueKey] = v;
  }
  const message = need("message", "Campaign message", 500);

  const supportContacts = {
    emergency: need("contactEmergency", "Emergency contact", 200),
    disputes: need("contactDisputes", "Disputes contact", 200),
    lostMaterials: need("contactLostMaterials", "Lost-materials contact", 200),
  };

  // Comma-separated from the form; a JSON client may send a list. Measure IDs feed
  // workers' "do not match me" answers, so a list is never quietly dropped.
  // A list item may itself be comma-separated ("I-305, I-12"): split it too.
  const measureList = list(raw, "measureIds");
  const measureIds = [
    ...new Set(
      (measureList ?? [])
        .flatMap((m) => m.split(","))
        .map((m) => m.trim().replace(/\s+/g, " "))
        .filter(Boolean)
    ),
  ];
  if (!measureList || measureIds.some((m) => m.length > 40) || measureIds.length > 20) {
    errors.measureIds = "Up to 20 measure IDs, comma-separated.";
  }

  if (notNumber(raw, "cancellationNoticeHours")) errors.cancellationNoticeHours = "Enter 0–168 hours.";
  const noticeStr = numText(raw, "cancellationNoticeHours") || "24";

  // Optional text that would otherwise be dropped quietly (campaignName feeds "do not match me").
  for (const k of ["description", "training", "script", "campaignName"]) if (notText(raw, k)) errors[k] = "Enter this as text.";
  for (const k of ["badge", "registration", "affidavit", "providesTraining"]) if (!FLAG_VALUES.includes(raw[k])) errors[k] = "Tick it or leave it blank.";
  const cancellationNoticeHours = Number(noticeStr);
  if (!/^\d+$/.test(noticeStr) || cancellationNoticeHours > 168) errors.cancellationNoticeHours = "Enter 0–168 hours.";

  // How the day starts (C4.2) and the canvassing app (C4.4); their errors keep their own keys.
  // A phone job starts itself (no staging points, never a location check); its place and hours are its own fields.
  const isPhone = type === "PHONE";
  const launch: ReturnType<typeof validateLaunch> = isPhone ? { ok: true, value: { mode: "SELF", points: [] } } : validateLaunch(raw);
  if (!launch.ok) Object.assign(errors, launch.errors);
  const phone = isPhone ? validatePhone(raw) : null;
  if (phone && !phone.ok) Object.assign(errors, phone.errors);
  const tools = validateTools(raw);
  if (!tools.ok) Object.assign(errors, tools.errors);

  return {
    errors,
    value: {
      type: type as JobType,
      title,
      description,
      jurisdictionId,
      // Placeholders when the date has a problem (see parseJob): never read through validateJob.
      startsAt: startsAt as Date,
      endsAt: endsAt as Date,
      city,
      state,
      compensationMethod: compensationMethod as CompensationMethod,
      payRateCents,
      headcount,
      hiringModes: hiringModes as HiringMode[],
      requirements: {
        // A checked form box ("on"), or true from a JSON client.
        badge: checked(raw.badge),
        registration: checked(raw.registration),
        affidavit: checked(raw.affidavit),
        training,
        script,
      },
      disclosure: {
        campaignType: campaignType as CampaignType,
        affiliation: affiliation as Affiliation,
        campaignName,
        issues,
        message,
      },
      supportContacts,
      measureIds,
      cancellationNoticeHours,
      launch: launch.ok && (isPhone || hasLaunchFields(raw)) ? launch.value : null,
      tools: hasToolsFields(raw) && tools.ok ? tools.value : null,
      providesTraining: checked(raw.providesTraining),
      phone: phone?.ok ? phone.value : null,
    },
  };
}

/** FormData → plain object; repeated keys become arrays. */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string") continue;
    if (k in out) out[k] = ([] as unknown[]).concat(out[k], v);
    else out[k] = v;
  }
  for (const k of ["hiringModes"]) if (typeof out[k] === "string") out[k] = [out[k]];
  return out;
}

// ---------------------------------------------------------------------------
// Reading stored JSON (tolerant of M0 seed shapes; never invents values)
// ---------------------------------------------------------------------------

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

export function readDisclosure(v: unknown): JobDisclosure | null {
  const o = obj(v);
  if (!str(o.campaignType) || !str(o.affiliation) || !str(o.message)) return null;
  const issues: JobDisclosure["issues"] = {};
  for (const [k, side] of Object.entries(obj(o.issues))) {
    if (ISSUE_KEYS.includes(k) && (side === "support" || side === "oppose")) issues[k as IssueKey] = side;
  }
  return {
    campaignType: o.campaignType as CampaignType,
    affiliation: o.affiliation as Affiliation,
    campaignName: str(o.campaignName),
    issues,
    message: o.message as string,
  };
}

export function readSupportContacts(v: unknown): SupportContacts | null {
  const o = obj(v);
  const e = str(o.emergency), d = str(o.disputes), l = str(o.lostMaterials);
  return e && d && l ? { emergency: e, disputes: d, lostMaterials: l } : null;
}

export function readRequirements(v: unknown): JobRequirements {
  const o = obj(v);
  return {
    badge: o.badge === true,
    registration: o.registration === true,
    affidavit: o.affidavit === true,
    training: str(o.training),
    script: str(o.script),
  };
}

/** M0 seed stored `{ mode: "application" }`; M2 stores `{ modes: [...] }`. */
export function readHiringModes(v: unknown): HiringMode[] {
  const o = obj(v);
  const raw = Array.isArray(o.modes) ? o.modes : typeof o.mode === "string" ? [o.mode] : [];
  return raw.filter((m): m is HiringMode => values(HIRING_MODES).includes(m as string));
}

// ---------------------------------------------------------------------------
// Jurisdiction + publish gate
// ---------------------------------------------------------------------------

export interface JurisdictionFacts {
  state: string;
  locality: string | null;
  version: number;
  approved: boolean;
  isCurrent: boolean;
  effectiveFrom: Date | null;
  approvalExpiresAt: Date | null;
  rules: unknown;
}

export function jurisdictionLabel(j: Pick<JurisdictionFacts, "state" | "locality" | "version">): string {
  return `${j.locality ? `${j.locality}, ` : ""}${j.state} (rules v${j.version})`;
}

const samePlace = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The rules line on a job (card, facts, page head): the job's own place and
 * which profile it runs under. A city profile on a job in that city reads as
 * before ("Denver, CO (rules v1)"); a statewide profile names the job's city
 * ("Aurora, CO (statewide rules v1)"); a job filed under another city's
 * profile says so ("Aurora, CO · filed under Denver rules v1") rather than
 * passing as that city.
 */
export function jobRulesLabel(geography: unknown, j: Pick<JurisdictionFacts, "state" | "locality" | "version">): string {
  const geo = obj(geography);
  const city = str(geo.city);
  const state = (str(geo.state) ?? j.state).toUpperCase();
  if (!city) return jurisdictionLabel(j);
  // A profile from another state never reads as this state's rules.
  if (state !== j.state.toUpperCase()) return `${city}, ${state} · filed under ${jurisdictionLabel(j).replace(/ \(rules (v\d+)\)$/, " rules $1")}`;
  if (!j.locality) return `${city}, ${state} (statewide rules v${j.version})`;
  if (samePlace(city, j.locality)) return jurisdictionLabel(j);
  return `${city}, ${state} · filed under ${j.locality} rules v${j.version}`;
}

/**
 * A city profile covers that city only: a job elsewhere in the state is
 * filed under its own city's profile or a statewide one, never under another
 * city's rules (demo audit finding 4). A statewide profile covers every city.
 */
export function jurisdictionLocalityProblem(jobCity: string | null, j: Pick<JurisdictionFacts, "state" | "locality">): string | null {
  const city = jobCity?.trim().replace(/\s+/g, " ") ?? "";
  if (!city) return "The job doesn't name a city. Name the city it's in.";
  if (!j.locality) return null;
  return samePlace(city, j.locality)
    ? null
    : `The job is in ${city}, but the rule profile is for ${j.locality}, ${j.state}. Pick ${city}'s profile or a statewide ${j.state} one.`;
}

/**
 * Every reason a rule profile fails the gate, with who clears it: the
 * organization (pick a profile, or file under the current version) or
 * counsel (Turfcut staff approve rule profiles).
 */
export function jurisdictionProblemList(j: JurisdictionFacts | null, now: Date = new Date()): { text: string; fixer: "job" | "counsel" }[] {
  if (!j) return [{ text: "The jurisdiction rule profile is unknown. Pick an approved jurisdiction.", fixer: "job" }];
  const label = jurisdictionLabel(j);
  const out: { text: string; fixer: "job" | "counsel" }[] = [];
  if (!j.approved) out.push({ text: `${label} hasn't been approved by counsel.`, fixer: "counsel" });
  if (!j.isCurrent) out.push({ text: `${label} has been superseded by a newer version; the organization has to file the job under the current rules.`, fixer: "job" });
  if (j.effectiveFrom && j.effectiveFrom > now) out.push({ text: `${label} isn't effective until ${j.effectiveFrom.toISOString().slice(0, 10)}.`, fixer: "counsel" });
  if (j.approvalExpiresAt && j.approvalExpiresAt <= now) out.push({ text: `Counsel approval for ${label} expired on ${j.approvalExpiresAt.toISOString().slice(0, 10)}.`, fixer: "counsel" });
  if (!Array.isArray(obj(j.rules).compensationAllowed)) out.push({ text: `${label} has no compensation rules on file.`, fixer: "counsel" });
  return out;
}

/** Why a jurisdiction rule profile can't be used right now (empty = usable). */
export function jurisdictionProblems(j: JurisdictionFacts | null, now: Date = new Date()): string[] {
  return jurisdictionProblemList(j, now).map((p) => p.text);
}

/**
 * Why a published job can't take anyone new right now (demo audit finding
 * 5): Turfcut has withdrawn the organization's approval, or the rule profile
 * the job is filed under fails the gate (lapsed, unapproved, superseded, not
 * yet effective). Such a job is left out of the feed, and applying,
 * claiming, inviting, offering and accepting are refused with these reasons;
 * people already hired keep their place (scheduling has its own freeze,
 * canScheduleShift). Empty = hiring is open.
 */
export function hiringPausedReasons(org: { approved: boolean }, j: JurisdictionFacts | null, now: Date = new Date()): string[] {
  return [...(org.approved ? [] : ["Turfcut's approval of this organization is on hold."]), ...jurisdictionProblems(j, now)];
}

/**
 * hiringPausedReasons as a query filter, for lists that count or pick jobs in
 * the database ("hiring now", the directory's count, the home page's job):
 * the organization is approved, and the rule profile is approved, current,
 * in effect, not expired and has compensation rules (jurisdictionProblemList,
 * line for line). Keep the two in step; the hp acceptance checks compare
 * them.
 */
export function hiringOpenWhere(now: Date = new Date()): Prisma.JobWhereInput {
  return {
    org: { approved: true },
    jurisdiction: {
      approved: true,
      isCurrent: true,
      AND: [
        { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }] },
        { OR: [{ approvalExpiresAt: null }, { approvalExpiresAt: { gt: now } }] },
        // Array.isArray(rules.compensationAllowed): any array, empty included.
        { rules: { path: ["compensationAllowed"], array_contains: [] } },
      ],
    },
  };
}

/** What a worker or organization is told when hiring is paused on a job. */
export const hiringPausedMessage = (reasons: string[]) => `Hiring is paused on this job: ${reasons.join(" ")}`;

/**
 * Spec p.13: a rule change freezes new shifts until the profile is
 * re-approved. Shift scheduling arrives with shift operations; it must call
 * this before creating a shift.
 */
export function canScheduleShift(j: JurisdictionFacts | null, now: Date = new Date()): { ok: boolean; reasons: string[] } {
  const reasons = jurisdictionProblems(j, now);
  return { ok: reasons.length === 0, reasons };
}

/**
 * Why an organization can't add shifts or seats to a published job right
 * now (M10.3): the profile it is filed under fails the gate, or the place's
 * current version no longer allows its pay method. Empty = nothing is frozen.
 */
export function jobFreezeReasons(job: { compensationMethod: CompensationMethod; jurisdictionId: string }, filed: JurisdictionFacts, current: { id: string; rules: unknown } | null, now: Date = new Date()): string[] {
  const out = jurisdictionProblems(filed, now);
  if (current && current.id !== job.jurisdictionId) {
    const c = compensationProblem(job.compensationMethod, current.rules);
    if (c) out.push(`Under the current rules: ${c}`);
  }
  return out;
}

export function compensationProblem(method: CompensationMethod, rules: unknown): string | null {
  if (method === "HOURLY") return null; // default; always allowed
  const r = obj(rules);
  const allowed = Array.isArray(r.compensationAllowed) ? (r.compensationAllowed as unknown[]) : [];
  // Volunteer work is allowed only where the rule profile says so, like any method but hourly: no silent default.
  // Rules only, never the stop: this decides which version a live job moves to and whether it freezes, and a
  // stop must not strand jobs already running. The stop is checked where jobs are saved and published.
  if (isVolunteer(method)) {
    return allowed.includes(method) ? null : "This jurisdiction's rules don't cover volunteer work yet. Counsel has to add it to the rule profile before a volunteer job can be published here.";
  }
  const label = COMPENSATION_METHODS.find((m) => m.value === method)!.label.toLowerCase();
  if (!allowed.includes(method)) return `This jurisdiction doesn't allow ${label} pay. Use hourly, or a method its rules list.`;
  if (method === "PER_UNIT" && r.perUnitAllowed !== true) return "Per-unit pay needs the jurisdiction's explicit per-unit approval, which isn't on file.";
  return null;
}

export interface PublishFacts {
  job: {
    status: "DRAFT" | "PUBLISHED" | "PAUSED" | "CLOSED";
    compensationMethod: CompensationMethod;
    payRateCents: number | null;
    /** How the work is counted, when the caller has it: a volunteer job must be a canvass. */
    type?: JobType;
    headcount: number | null;
    startsAt: Date | null;
    endsAt: Date | null;
    campaignDisclosure: unknown;
    supportContacts: unknown;
    hiringMethod: unknown;
    geography: unknown;
    launch?: unknown;
    /** A phone job's place of work column, which must agree with its stored setup. */
    workMode?: string;
  };
  jurisdiction: JurisdictionFacts | null;
  org: { approved: boolean; contractorTermsSignedAt: Date | null; classificationReviewedAt: Date | null };
}

/**
 * The rule profile must be for the state the job is in — picking any
 * approved profile can't stand in for the job's own jurisdiction.
 */
export function jurisdictionStateProblem(jobState: string | null, profileState: string): string | null {
  if (!jobState) return "Set the job's state.";
  return jobState.toUpperCase() === profileState.toUpperCase()
    ? null
    : `The job is in ${jobState.toUpperCase()} but the rule profile is for ${profileState}. Pick a ${jobState.toUpperCase()} profile.`;
}

/**
 * Job dates are calendar days (stored as midnight UTC). The end date is
 * over only once that day has ended everywhere in the US — Hawaii, UTC−10,
 * is last — not at midnight UTC, which is the evening before in the US.
 */
const END_DAY_MS = (24 + 10) * 3_600_000;
export const jobEndPassed = (endsAt: Date, now: Date) => now.getTime() >= endsAt.getTime() + END_DAY_MS;
/** Jobs whose stored end date is at or after this are still open. */
export const openJobsEndAfter = (now: Date) => new Date(now.getTime() - END_DAY_MS);

/**
 * Who can clear a publish blocker: the job's own builder, organization
 * settings, or counsel (Turfcut staff approve rule profiles).
 */
export type PublishFixer = "job" | "settings" | "counsel";

export interface PublishBlocker {
  text: string;
  fixer: PublishFixer;
  /** The builder field that fixes it (fixer "job" only), for a step label. */
  field?: string;
}

/** Every reason this job can't publish right now, with who can fix each (empty = it can). */
export function publishBlockerList(f: PublishFacts, now: Date = new Date()): PublishBlocker[] {
  const out: PublishBlocker[] = [];
  const job = (text: string, field?: string) => out.push({ text, fixer: "job", field });
  if (f.job.status !== "DRAFT" && f.job.status !== "PAUSED") job("Only draft or paused jobs can be published.");
  if (!f.org.approved) out.push({ text: "Your organization is awaiting Turfcut approval.", fixer: "settings" });
  if (!f.org.contractorTermsSignedAt) out.push({ text: "Sign the contractor terms in organization settings.", fixer: "settings" });
  if (!f.org.classificationReviewedAt) out.push({ text: "Complete the worker-classification review in organization settings.", fixer: "settings" });
  // Picking a profile, or refiling under the current version, is the job's own step 1; approving one is counsel's.
  for (const p of jurisdictionProblemList(f.jurisdiction, now)) out.push(p.fixer === "job" ? { text: p.text, fixer: "job", field: "jurisdictionId" } : { text: p.text, fixer: "counsel" });
  if (f.jurisdiction) {
    const c = compensationProblem(f.job.compensationMethod, f.jurisdiction.rules);
    if (c) job(c, "compensationMethod");
    const s = jurisdictionStateProblem(str(obj(f.job.geography).state), f.jurisdiction.state);
    // No state is set in step 2; a state that doesn't match is fixed by picking its profile in step 1.
    if (s) job(s, str(obj(f.job.geography).state) ? "jurisdictionId" : "state");
    else {
      const city = str(obj(f.job.geography).city);
      const l = jurisdictionLocalityProblem(city, f.jurisdiction);
      // No city is fixed in step 2 (the city field); a city that doesn't match is fixed by picking its profile in step 1.
      if (l) job(l, city ? "jurisdictionId" : "city");
    }
  }
  if (f.job.type === "PHONE") {
    // Refused by the database too until phone banking's last slice ("Job_activity_live", prisma/p3-sectors.sql).
    if (!phoneBankingLive()) job(PHONE_BANKING_NOT_YET, "type");
    else {
      const p = readPhone(f.job.launch);
      // The hours are in step 2; the place of work is chosen with the type in step 1.
      if (!p) job("Say where the calls are made and the calling hours.", f.job.workMode === "REMOTE" || f.job.workMode === "ONSITE" ? "callFrom" : "workMode");
      // A place of work changed without its setup (an office with no address yet) would show workers two places.
      else if (f.job.workMode !== undefined && p.mode !== f.job.workMode) job(f.job.workMode === "ONSITE" ? "Finish the office details: the address and calling hours." : "Finish the remote details: what a caller needs and the calling hours.", "callFrom");
    }
  }
  if (isVolunteer(f.job.compensationMethod)) {
    if (!volunteeringLive()) job(VOLUNTEERING_NOT_YET, "compensationMethod");
    // Unpaid by its nature, and door canvassing only (the database refuses both too: prisma/v1-volunteers.sql).
    if (f.job.payRateCents) job("A volunteer job has no pay rate. Remove it.", "payRate");
    if (f.job.type !== "CANVASS") job("Volunteer jobs are door-to-door canvassing only for now.", "compensationMethod");
  } else if (!f.job.payRateCents || f.job.payRateCents <= 0) job("Set the gross pay rate.", "payRate");
  if (!f.job.headcount || f.job.headcount < 1) job("Set the headcount.", "headcount");
  if (!f.job.startsAt || !f.job.endsAt) job("Set the start and end dates.", "startsAt");
  else if (f.job.endsAt < f.job.startsAt) job("The end date is before the start date.", "endsAt");
  else if (jobEndPassed(f.job.endsAt, now)) job("The job's end date has passed.", "endsAt");
  if (!readDisclosure(f.job.campaignDisclosure)) {
    // Point at the step that has what is missing: the type is in step 1, the affiliation and message in step 5.
    const d = obj(f.job.campaignDisclosure);
    const has = (k: string) => typeof d[k] === "string" && (d[k] as string).trim() !== "";
    job("Disclose the campaign's type, affiliation and message.", !has("campaignType") ? "campaignType" : !has("affiliation") ? "affiliation" : "message");
  }
  if (!readSupportContacts(f.job.supportContacts)) job("Name who handles emergencies, disputes and lost materials.", "contactEmergency");
  if (readHiringModes(f.job.hiringMethod).length === 0) job("Pick at least one way to hire.", "hiringModes");
  // A job that says how its days start has to say it fully; one from before C4 (no launch) stays as it was: staging set per shift.
  const launchProblem = f.job.launch == null ? null : launchBlocker(readLaunch(f.job.launch));
  if (launchProblem) job(launchProblem, "launchMode");
  return out;
}

/** Every reason this job can't publish right now (empty = it can). */
export function publishBlockers(f: PublishFacts, now: Date = new Date()): string[] {
  return publishBlockerList(f, now).map((b) => b.text);
}

// ---------------------------------------------------------------------------
// Job card — the five questions every card must answer (spec p.7)
// ---------------------------------------------------------------------------

export function payText(method: CompensationMethod, cents: number | null): string {
  if (isVolunteer(method)) return "Volunteer (unpaid)";
  if (!cents) return "Rate not set";
  const d = `$${(cents / 100).toFixed(2)}`;
  return method === "HOURLY" ? `${d} / hour (gross)` : method === "SHIFT_RATE" ? `${d} / completed shift (gross)` : `${d} / accepted unit (gross)`;
}

/**
 * Compact pay for cards — "$28/hr", "$120/completed shift", "$1.50/accepted
 * signature" — keeping what's actually paid for. Always gross: show that
 * label nearby.
 */
export function payShort(method: CompensationMethod, cents: number | null, type: JobType = "PETITION"): string {
  if (isVolunteer(method)) return "Volunteer (unpaid)";
  const p = payParts(method, cents, type);
  return p ? `${p.amount}/${p.short}` : "Rate not set";
}

/** Pay split for big displays: "$28" + "hour" (short "hr"), "$1.50" + "accepted signature". */
export function payParts(method: CompensationMethod, cents: number | null, type: JobType = "PETITION"): { amount: string; unit: string; short: string } | null {
  // A volunteer job has no amount to split, whatever is stored.
  if (!cents || isVolunteer(method)) return null;
  const amount = `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
  if (method === "HOURLY") return { amount, unit: "hour", short: "hr" };
  if (method === "SHIFT_RATE") return { amount, unit: "completed shift", short: "completed shift" };
  const unit = type === "PHONE" ? "verified conversation" : `accepted ${type === "PETITION" ? "signature" : "contact"}`;
  return { amount, unit, short: unit };
}

export interface FitReason {
  /** "yes" = a check; "info" = worth knowing, not a mark against you. */
  kind: "yes" | "info";
  title: string;
  detail: string;
}

/**
 * Why a job fits — shown to the worker only, built from their own verified
 * record and the job's published rules. Never a score or a percentage, and
 * nothing here reads political-fit answers beyond the worker's own
 * "do not match me" boundaries (which already passed, or the job would be
 * hidden).
 */
export function fitReasons(f: {
  /** false: invitation only, so the worker can't apply or claim. */
  canJoin?: boolean;
  type: JobType;
  state: string;
  verifiedShiftsOfType: number;
  statesWorked: string[];
  credentials: string[];
  noExtraCredentials: boolean;
  spotsLeft: number | null;
  hasBoundaries: boolean;
}): FitReason[] {
  const work = f.type === "PETITION" ? "Petition" : "Canvass";
  const out: FitReason[] = [];
  out.push(
    f.verifiedShiftsOfType > 0
      ? { kind: "yes", title: `${work} experience`, detail: `${f.verifiedShiftsOfType} verified ${f.verifiedShiftsOfType === 1 ? "shift" : "shifts"} on your scorecard` }
      : { kind: "info", title: `New to ${work.toLowerCase()} work`, detail: "Onboarding covers the basics — your first verified shift starts your record" }
  );
  out.push(
    f.statesWorked.includes(f.state)
      ? { kind: "yes", title: `Worked in ${f.state} before`, detail: "You know this jurisdiction's rules" }
      : { kind: "info", title: `First job in ${f.state}`, detail: "Check the credentials below before you start" }
  );
  out.push(
    f.noExtraCredentials
      ? { kind: "yes", title: "No extra credentials", detail: "Nothing beyond the job's onboarding" }
      : { kind: "info", title: "Credentials needed", detail: f.credentials.join(" · ") }
  );
  if (f.spotsLeft !== null) {
    out.push(
      f.spotsLeft > 0
        ? { kind: "yes", title: `${f.spotsLeft} ${f.spotsLeft === 1 ? "spot" : "spots"} open`, detail: f.canJoin === false ? "Filled by invitation" : "Apply or claim while there's room" }
        : { kind: "info", title: "Every spot is filled", detail: "Check back — spots open when plans change" }
    );
  }
  if (f.hasBoundaries) out.push({ kind: "yes", title: "Within your boundaries", detail: "None of your “do not match me” answers apply" });
  return out;
}

/**
 * The credentials a job needs: what the organization asked for, plus the
 * jurisdiction's circulator rules (registration, badge, affidavit). Those
 * rules govern petition circulation, so they apply to petition jobs only — a
 * canvass job needs just what its organization asks for. The job card and
 * the feed's "No credentials" filter both use this list, so they agree.
 */
export function jobCredentials(job: { type: JobType; requirements: unknown; jurisdictionRules: unknown }): string[] {
  return jobCredentialNeeds(job).map((n) => n.label);
}

/** One credential a job needs, as jobCredentials lists it; `need` says which, for the hiring check (job-credentials.ts). */
export type JobCredentialNeed =
  | { need: "registration"; label: "Circulator registration" }
  | { need: "badge"; label: "Badge" }
  | { need: "affidavit"; label: "Signed affidavit" }
  | { need: "training"; label: string; course: string };

/** jobCredentials, keeping which credential each line is. Same rules, same order. */
export function jobCredentialNeeds(job: { type: JobType; requirements: unknown; jurisdictionRules: unknown }): JobCredentialNeed[] {
  const req = readRequirements(job.requirements);
  const rules = obj(job.jurisdictionRules);
  const circulating = job.type === "PETITION";
  const out: JobCredentialNeed[] = [];
  if (req.registration || (circulating && rules.workerRegistrationRequired === true)) out.push({ need: "registration", label: "Circulator registration" });
  if (req.badge || (circulating && rules.badgeRequired === true)) out.push({ need: "badge", label: "Badge" });
  if (req.affidavit || (circulating && rules.affidavitRequired === true)) out.push({ need: "affidavit", label: "Signed affidavit" });
  if (req.training) out.push({ need: "training", label: `Training: ${req.training}`, course: req.training });
  return out;
}

export function jobCardAnswers(job: {
  type: JobType;
  compensationMethod: CompensationMethod;
  payRateCents: number | null;
  requirements: unknown;
  supportContacts: unknown;
  orgName: string;
  jurisdictionRules: unknown;
}) {
  const creds = jobCredentials(job);
  const contacts = readSupportContacts(job.supportContacts);
  const unit = job.type === "PETITION" ? "signature" : job.type === "PHONE" ? "conversation" : "completed contact";
  return {
    who: job.orgName,
    paidFor: payText(job.compensationMethod, job.payRateCents),
    payable: isVolunteer(job.compensationMethod)
      ? "Nothing: this is volunteer work, and nobody is paid. Your doors are still reviewed and verified."
      : job.compensationMethod === "HOURLY"
        ? "Hours between check-in and check-out on shifts a supervisor approves."
        : job.compensationMethod === "SHIFT_RATE"
          ? "Each completed shift a supervisor approves."
          : `Each ${unit} accepted at supervisor review.`,
    credentials: creds.length ? creds : ["None beyond the job's onboarding"],
    contacts,
  };
}

// ---------------------------------------------------------------------------
// Worker-side exclusions — explicit "do not match me" boundaries only
// ---------------------------------------------------------------------------

/**
 * Why this job is hidden from the worker (empty = shown). Uses only the
 * worker's own "do not match me" answers under a current consent; PRIVATE
 * preferences are never used for anything. Nothing is inferred.
 */
export function exclusionReasons(
  pref: FitPreferences | null,
  job: { disclosure: JobDisclosure | null; orgName: string; measureIds: string[] }
): string[] {
  if (!pref || pref.visibilityMode === "PRIVATE") return [];
  const d = job.disclosure;
  // "Do not match me with this organization" needs no disclosure; the other boundaries are about the campaign.
  if (!d) {
    return (pref.campaignBoundaries ?? [])
      .filter((b) => b.stance === "do_not_match" && b.kind === "organization" && job.orgName.trim().toLowerCase() === b.target.trim().toLowerCase())
      .map((b) => `You asked not to be matched — ${boundaryText(b).replace(/^Do not match me: /, "")}`);
  }
  const eq = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();
  return (pref.campaignBoundaries ?? [])
    .filter((b) => b.stance === "do_not_match")
    .filter((b) => {
      switch (b.kind) {
        case "campaign_type":
          return b.target === d.campaignType;
        case "party":
          return b.target === d.affiliation;
        case "issue":
          return b.target in d.issues;
        case "organization":
          return eq(job.orgName, b.target);
        case "candidate":
          return eq(d.campaignName, b.target);
        case "measure":
          return eq(d.campaignName, b.target) || job.measureIds.some((m) => eq(m, b.target));
      }
    })
    .map((b) => `You asked not to be matched — ${boundaryText(b).replace(/^Do not match me: /, "")}`);
}

// ---------------------------------------------------------------------------
// Display + form round-trip
// ---------------------------------------------------------------------------

/** Display field activity and campaign category using only disclosed information. */
export function jobDiscoveryLabel(type: JobType, disclosure: unknown, workMode?: string | null): string {
  return discoveryLabelFor(type, readDisclosure(disclosure)?.campaignType, workMode);
}

/**
 * The same label from a work type and a campaign category on their own: what
 * the builder shows while the category is still being chosen. "Candidate
 * campaign canvassing" means CANVASS in the candidate category; every other
 * pair keeps its own accurate name, and an unknown or missing category is
 * shown neutrally, never guessed.
 */
export function discoveryLabelFor(type: JobType, category: string | null | undefined, workMode?: string | null): string {
  if (type === "PETITION") return "Petition circulation";
  // Remote and office phone banking are told apart wherever the job is named (docs/product/PHONE_BANKING.md).
  if (type === "PHONE") return workMode === "REMOTE" ? "Phone banking · Work from home" : workMode === "ONSITE" ? "Phone banking · Office" : "Phone banking";
  if (category === "candidate") return "Candidate campaign canvassing";
  if (category === "ballot_measure") return "Ballot initiative canvassing";
  if (category === "nonpartisan_civic") return "Nonpartisan civic canvassing";
  if (category === "issue_advocacy") return "Issue advocacy canvassing";
  if (category === "party_committee") return "Party committee canvassing";
  return "Door-to-door canvassing";
}

export function affiliationLabel(a: string): string {
  return a === "nonpartisan" ? "Nonpartisan" : `${a[0].toUpperCase()}${a.slice(1)} party`;
}

/**
 * The affiliation a job card is coloured by: only what the campaign itself
 * disclosed, never inferred. Null when the job has no readable disclosure
 * (the card then shows a plain chip). The chip names the affiliation too, so
 * colour is never the only cue.
 */
export function cardAffiliation(campaignDisclosure: unknown): { affiliation: Affiliation; label: string } | null {
  const a = readDisclosure(campaignDisclosure)?.affiliation;
  return a && (AFFILIATIONS as readonly string[]).includes(a) ? { affiliation: a, label: affiliationLabel(a) } : null;
}

/** A stored job back into the builder's form fields (inverse of validateJob). */
export function jobToForm(job: {
  type: string;
  title: string;
  description: string | null;
  jurisdictionId: string;
  startsAt: Date | null;
  endsAt: Date | null;
  geography: unknown;
  compensationMethod: string;
  payRateCents: number | null;
  headcount: number | null;
  hiringMethod: unknown;
  requirements: unknown;
  campaignDisclosure: unknown;
  supportContacts: unknown;
  measureIds: string[];
  cancellationNoticeHours: number;
  launch?: unknown;
  tools?: unknown;
  providesTraining?: boolean;
  workMode?: string;
}): Record<string, unknown> {
  const geo = obj(job.geography);
  const req = readRequirements(job.requirements);
  const d = readDisclosure(job.campaignDisclosure);
  const c = readSupportContacts(job.supportContacts);
  const day = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
  return {
    type: job.type,
    title: job.title,
    description: job.description ?? "",
    jurisdictionId: job.jurisdictionId,
    startsAt: day(job.startsAt),
    endsAt: day(job.endsAt),
    city: str(geo.city) ?? "",
    state: str(geo.state) ?? "",
    compensationMethod: job.compensationMethod,
    payRate: job.payRateCents ? (job.payRateCents / 100).toFixed(2) : "",
    headcount: job.headcount ? String(job.headcount) : "",
    hiringModes: readHiringModes(job.hiringMethod),
    ...(req.badge ? { badge: "on" } : {}),
    ...(req.registration ? { registration: "on" } : {}),
    ...(req.affidavit ? { affidavit: "on" } : {}),
    ...(job.providesTraining ? { providesTraining: "on" } : {}),
    training: req.training ?? "",
    script: req.script ?? "",
    campaignType: d?.campaignType ?? "",
    affiliation: d?.affiliation ?? "",
    campaignName: d?.campaignName ?? "",
    ...Object.fromEntries(Object.entries(d?.issues ?? {}).map(([k, v]) => [`issue_${k}`, v])),
    message: d?.message ?? "",
    contactEmergency: c?.emergency ?? "",
    contactDisputes: c?.disputes ?? "",
    contactLostMaterials: c?.lostMaterials ?? "",
    measureIds: job.measureIds.join(", "),
    cancellationNoticeHours: String(job.cancellationNoticeHours),
    // A job that says nothing about its launch gives the builder no launch fields: an API edit round-trips, and the
    // builder (whose radio always picks a mode) makes the choice explicit on its next save.
    ...(job.launch == null ? {} : launchToForm(readLaunch(job.launch))),
    // A phone draft saved before its hours were complete still has the place of work it was given.
    ...(job.type === "PHONE" ? (readPhone(job.launch) ? phoneToForm(readPhone(job.launch)) : job.workMode === "REMOTE" || job.workMode === "ONSITE" ? { workMode: job.workMode } : {}) : {}),
    ...(job.tools == null ? {} : toolsToForm(readTools(job.tools))),
  };
}

export interface FeedFilters {
  type?: JobType;
  /** The campaign's own disclosed category ("candidate", "ballot_measure", ...). Intersects with every other filter; jobs with no readable disclosure drop out of a filtered list, never out of an unfiltered one. */
  campaign?: CampaignType;
  minRateCents?: number;
  startsBefore?: Date;
  noCredentials?: boolean;
  /** Words to find in a job's title or its organization's name (#111, screen 2). */
  q?: string;
  /** Volunteer opportunities only, or paid jobs only (docs/product/VOLUNTEERS.md, slice 2). */
  pay?: "volunteer" | "paid";
  /** Phone banking from home or at an office (with type PHONE only; docs/product/PHONE_BANKING.md). */
  mode?: "REMOTE" | "ONSITE";
}

/** The longest search the feed accepts; longer is cut, never refused. */
export const FEED_QUERY_MAX = 80;

/** Worker feed filters from a query string. Unknown or malformed values are ignored. */
export function parseFeedFilters(p: URLSearchParams, now = new Date()): FeedFilters {
  const f: FeedFilters = {};
  const type = p.get("type");
  if (type && values(offeredJobTypes(phoneBankingLive())).includes(type)) f.type = type as JobType;
  // The place of work narrows phone banking only; chosen on its own, it means phone banking there.
  const mode = p.get("mode");
  if ((mode === "REMOTE" || mode === "ONSITE") && phoneBankingLive() && (!f.type || f.type === "PHONE")) {
    f.type = "PHONE";
    f.mode = mode;
  }
  const campaign = p.get("campaign");
  if (campaign && values(FIT_CAMPAIGN_TYPES).includes(campaign)) f.campaign = campaign as CampaignType;
  const rate = p.get("minRate");
  if (rate && /^\d+(\.\d{1,2})?$/.test(rate)) f.minRateCents = Math.round(Number(rate) * 100);
  const before = p.get("startsBefore");
  if (before && /^\d{4}-\d{2}-\d{2}$/.test(before) && !Number.isNaN(Date.parse(before))) f.startsBefore = new Date(`${before}T23:59:59Z`);
  if (p.get("noCredentials") === "1" || p.get("noCredentials") === "on") f.noCredentials = true;
  // "This week" quick filter: starting within the next 7 days.
  // A date typed in "More filters" wins over the chip.
  if (p.get("week") === "1" && !f.startsBefore) f.startsBefore = new Date(now.getTime() + 7 * 86_400_000);
  // The search box: whitespace collapsed, cut to a sensible length; empty means no search.
  // (The LIKE wildcards % and _ would match everything; nobody searches for them, so they go.)
  const q = (p.get("q") ?? "").replace(/[%_]/g, "").replace(/\s+/g, " ").trim().slice(0, FEED_QUERY_MAX);
  if (q) f.q = q;
  const pay = p.get("pay");
  if (pay === "volunteer" || pay === "paid") f.pay = pay;
  return f;
}
