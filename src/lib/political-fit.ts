/**
 * Political-fit preferences: worker-controlled, never inferred (CLAUDE.md #4,
 * spec p.8 "Workers report political fit explicitly, one field at a time").
 *
 * - Every stored value is an explicit worker answer: a choice from the option
 *   lists below, or free text the worker typed where the spec allows it
 *   (identity "other", named organizations/candidates/measures). Nothing is
 *   pre-selected or derived from any other data. `null` = not answered.
 * - Party relationship is the worker's own description of their relationship
 *   to a party. It is deliberately NOT voter-registration data.
 * - Sharing is opt-in per answer: an answer reaches an organization only if
 *   the worker marked it `shared`, the visibility mode allows it, and (for
 *   issues) it matches a position the campaign disclosed. The full issue
 *   questionnaire is never shown to anyone but the worker.
 * - Consent versioning: saving writes a NEW PoliticalPreference row with the
 *   next consentVersion. The latest version is authoritative.
 * - Every not-shared outcome looks identical to the employer, and the
 *   visibility mode is never exposed: withholding is never a signal.
 */
import type { Validated } from "@/lib/experience";
import { hasHiddenChars } from "@/lib/text-guard";

// ---------------------------------------------------------------------------
// Options (spec p.8). Wording needs counsel review before the pilot.
// ---------------------------------------------------------------------------

export type VisibilityMode = "PRIVATE" | "MATCHING_ONLY" | "APPLIED_TO" | "APPROVED_RECRUITERS";

export const VISIBILITY_OPTIONS: Array<{ value: VisibilityMode; label: string; description: string }> = [
  {
    value: "PRIVATE",
    label: "Private",
    description: "Never used for matching and never shown to any organization.",
  },
  {
    value: "MATCHING_ONLY",
    label: "Matching only",
    description:
      "Used only to keep you out of work you've ruled out and to find good fits. Organizations never see your answers — they see \"not shared\".",
  },
  {
    value: "APPLIED_TO",
    label: "Organizations I work with",
    description:
      "Used for matching. Answers you choose to share are shown to organizations you apply to, claim a spot with or accept an invitation from. Everyone else sees \"not shared\".",
  },
  {
    value: "APPROVED_RECRUITERS",
    label: "Recruiters I approve",
    description:
      "Used for matching, and shown only to recruiters you approve one by one. Approving recruiters isn't available yet, so for now everyone sees \"not shared\".",
  },
];

/** Modes under which a `shared` answer can ever reach an organization. */
export const SHARING_MODES: VisibilityMode[] = ["APPLIED_TO", "APPROVED_RECRUITERS"];

export const IDENTITY_LABELS = [
  "progressive",
  "liberal",
  "moderate",
  "conservative",
  "libertarian",
  "independent",
  "nonpartisan",
  "other",
] as const;

export const RELATIONSHIPS = [
  { value: "member_supporter", label: "Member / supporter of", needsParty: true },
  { value: "leans_toward", label: "Lean toward", needsParty: true },
  { value: "no_affiliation", label: "No party affiliation", needsParty: false },
  { value: "cross_partisan", label: "Cross-partisan", needsParty: false },
  { value: "other", label: "Other", needsParty: false },
] as const;

export const PARTIES = ["democratic", "republican", "libertarian", "green", "other"] as const;

/**
 * Listed issues, grouped for the questionnaire. Faith and identity are here as
 * issues a worker takes a stance on, never as a worker's own religion, race,
 * gender or orientation, which Turfcut does not ask (Caden, Dec 15 2026: a
 * hiring platform showing those invites discrimination claims). Keys are
 * stored in answers and job disclosures: never rename or remove one.
 */
export const ISSUE_GROUPS = [
  { key: "economy", label: "Economy and work" },
  { key: "rights", label: "Rights, faith and identity" },
  { key: "safety", label: "Safety and justice" },
  { key: "government", label: "Government and democracy" },
  { key: "family", label: "Health, education and family" },
  { key: "environment", label: "Environment and land" },
  { key: "world", label: "The world" },
] as const;

export const ISSUES = [
  { key: "housing_affordability", label: "Housing affordability", group: "economy" },
  { key: "renewable_energy", label: "Renewable energy", group: "environment" },
  { key: "minimum_wage", label: "Minimum wage", group: "economy" },
  { key: "labor_unions", label: "Labor unions / right to organize", group: "economy" },
  { key: "abortion_access", label: "Abortion access", group: "rights" },
  { key: "gun_rights", label: "Gun rights", group: "rights" },
  { key: "immigration", label: "Immigration", group: "world" },
  { key: "tax_policy", label: "Tax increases", group: "economy" },
  { key: "criminal_justice_reform", label: "Criminal-justice reform", group: "safety" },
  { key: "voting_access", label: "Voting access", group: "government" },
  { key: "school_choice", label: "School choice", group: "family" },
  { key: "healthcare_access", label: "Healthcare access", group: "family" },
  // Added Dec 15 2026.
  { key: "cost_of_living", label: "Cost of living", group: "economy" },
  { key: "government_spending", label: "Cutting government spending and debt", group: "economy" },
  { key: "trade_tariffs", label: "Tariffs on imports", group: "economy" },
  { key: "student_debt_relief", label: "Student-debt relief", group: "economy" },
  { key: "social_security_medicare", label: "Protecting Social Security and Medicare", group: "economy" },
  { key: "religious_liberty", label: "Religious liberty", group: "rights" },
  { key: "faith_in_public_life", label: "Faith in public life", group: "rights" },
  { key: "lgbtq_rights", label: "LGBTQ+ rights", group: "rights" },
  { key: "racial_justice", label: "Racial justice", group: "rights" },
  { key: "gender_equality", label: "Women's rights and gender equality", group: "rights" },
  { key: "disability_rights", label: "Disability rights", group: "rights" },
  { key: "free_speech", label: "Free speech", group: "rights" },
  { key: "privacy_big_tech", label: "Privacy and big tech", group: "rights" },
  { key: "police_funding", label: "Police funding", group: "safety" },
  { key: "drug_legalization", label: "Drug legalization", group: "safety" },
  { key: "election_integrity", label: "Election security and voter ID", group: "government" },
  { key: "campaign_finance_reform", label: "Campaign-finance reform", group: "government" },
  { key: "term_limits", label: "Term limits", group: "government" },
  { key: "public_school_funding", label: "Public-school funding", group: "family" },
  { key: "parental_rights", label: "Parental rights in education", group: "family" },
  { key: "child_care", label: "Child care", group: "family" },
  { key: "climate_action", label: "Climate action", group: "environment" },
  { key: "farming_rural", label: "Farm and rural support", group: "environment" },
  { key: "military_spending", label: "Military spending", group: "world" },
  { key: "foreign_aid", label: "Foreign aid", group: "world" },
  { key: "veterans_services", label: "Veterans' services", group: "world" },
] as const satisfies ReadonlyArray<{ key: string; label: string; group: (typeof ISSUE_GROUPS)[number]["key"] }>;

/**
 * Broad ideology scales: where the worker puts themselves between two ends,
 * in their own estimation. Stored in the issuePositions column under
 * SCALES_KEY (no new column; Caden, Dec 15 2026).
 */
export const IDEOLOGY_SCALES = [
  { key: "economic", label: "Economic views", a: "Left", b: "Right" },
  { key: "social", label: "Social views", a: "Progressive", b: "Traditional" },
  { key: "government", label: "Role of government", a: "Do more", b: "Do less" },
  { key: "foreign", label: "Foreign policy", a: "Engaged abroad", b: "Restraint abroad" },
] as const;

export const SCALE_POINTS = ["a", "lean_a", "middle", "lean_b", "b"] as const;

/** Issues a worker adds in their own words: at most this many, each at most CUSTOM_ISSUE_MAX characters. */
export const MAX_CUSTOM_ISSUES = 10;
export const CUSTOM_ISSUE_MAX = 80;
/** Where scales and custom issues sit inside the stored issuePositions object (not issue keys: no issue key starts with "_"). */
export const SCALES_KEY = "_scales";
export const CUSTOM_KEY = "_custom";

export const POSITIONS = [
  { value: "support", label: "Support" },
  { value: "lean_support", label: "Lean support" },
  { value: "neutral", label: "Neutral" },
  { value: "lean_oppose", label: "Lean oppose" },
  { value: "oppose", label: "Oppose" },
  { value: "unsure", label: "Unsure" },
  { value: "private", label: "Private" },
] as const;

export const IMPORTANCE = ["high", "medium", "low"] as const;

export const CAMPAIGN_TYPES = [
  { value: "candidate", label: "Candidate campaigns" },
  { value: "ballot_measure", label: "Ballot measures" },
  { value: "issue_advocacy", label: "Issue advocacy" },
  { value: "party_committee", label: "Party committees" },
  { value: "nonpartisan_civic", label: "Nonpartisan civic work (voter registration, GOTV)" },
  { value: "faith_based", label: "Faith-based organizing" },
] as const;

export const STANCES = [
  { value: "actively_interested", label: "Actively interested" },
  { value: "open_to", label: "Open to" },
  { value: "ask_me_first", label: "Ask me first" },
  { value: "do_not_match", label: "Do not match me" },
] as const;

export const BOUNDARY_KINDS = ["campaign_type", "party", "issue", "organization", "candidate", "measure"] as const;
/** Kinds whose target is free text the worker typed. */
export const FREE_TEXT_KINDS = ["organization", "candidate", "measure"] as const;

export type IdentityLabel = (typeof IDENTITY_LABELS)[number];
export type Relationship = (typeof RELATIONSHIPS)[number]["value"];
export type Party = (typeof PARTIES)[number];
export type IssueKey = (typeof ISSUES)[number]["key"];
export type Position = (typeof POSITIONS)[number]["value"];
export type Importance = (typeof IMPORTANCE)[number];
export type Stance = (typeof STANCES)[number]["value"];
export type BoundaryKind = (typeof BOUNDARY_KINDS)[number];
export type ScaleKey = (typeof IDEOLOGY_SCALES)[number]["key"];
export type ScalePoint = (typeof SCALE_POINTS)[number];

export interface IdentityAnswer {
  label: IdentityLabel;
  /** Required for "other": the worker's own words. */
  text?: string;
  shared?: boolean;
}

export interface PartyAnswer {
  relationship: Relationship;
  party?: Party;
  /** Worker's own words for relationship "other" or party "other". */
  text?: string;
  shared?: boolean;
}

export interface IssueAnswer {
  position: Position;
  importance?: Importance;
  shared?: boolean;
}

export interface ScaleAnswer {
  point: ScalePoint;
  shared?: boolean;
}

export interface CustomIssue {
  /** The worker's own words for the issue. */
  text: string;
  position: Position;
  importance?: Importance;
  shared?: boolean;
}

export interface Boundary {
  kind: BoundaryKind;
  /** Option value for campaign_type/party/issue; worker's text otherwise. */
  target: string;
  stance: Stance;
  shared?: boolean;
}

export interface FitPreferences {
  visibilityMode: VisibilityMode;
  identityLabels: IdentityAnswer[] | null;
  partyRelationship: PartyAnswer | null;
  issuePositions: Partial<Record<IssueKey, IssueAnswer>> | null;
  campaignBoundaries: Boundary[] | null;
  ideologyScales: Partial<Record<ScaleKey, ScaleAnswer>> | null;
  customIssues: CustomIssue[] | null;
}

/** The flow's steps, in the required order. */
export const FLOW_STEPS = ["visibility", "identity", "party", "issues", "boundaries", "review"] as const;

// ---------------------------------------------------------------------------
// Consent wording, expiry and reconfirmation (spec p.8 step 6, p.17)
// ---------------------------------------------------------------------------

/**
 * Identifies the consent wording below. Bump it whenever the wording changes
 * materially: every earlier consent then needs reconfirming.
 */
export const CONSENT_TEXT_VERSION = "m1-2026-10-09"; // claiming a spot named (2026-10-09)

export const CONSENT_TEXT =
  "These answers are my own choices. Turfcut may use them only as my visibility setting describes, until the expiry I chose. " +
  "I can change or withdraw them at any time; each change is saved as a new version and the latest one applies.";

/** The worker's explicit expiry choice. There is no default. */
export type ExpiryChoice =
  | { kind: "months"; months: 6 | 12 }
  | { kind: "date"; date: string } // YYYY-MM-DD
  | { kind: "none" };

export const EXPIRY_OPTIONS = [
  { value: "6", label: "Ask me again in 6 months" },
  { value: "12", label: "Ask me again in 12 months" },
  { value: "date", label: "On a date I choose" },
  { value: "none", label: "No expiry — keep until I change it" },
] as const;

const MAX_EXPIRY_DAYS = 3 * 366;

function addMonthsUtc(d: Date, months: number): Date {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

/** Turns the worker's expiry choice into a timestamp (null = no expiry). */
export function resolveExpiry(raw: unknown, now: Date = new Date()): Validated<Date | null> {
  const o = obj(raw);
  if (o?.kind === "none" && onlyKeys(o, ["kind"])) return { ok: true, value: null };
  if (o?.kind === "months" && (o.months === 6 || o.months === 12) && onlyKeys(o, ["kind", "months"])) {
    return { ok: true, value: addMonthsUtc(now, o.months) };
  }
  if (o?.kind === "date" && typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && onlyKeys(o, ["kind", "date"])) {
    // Expires at the end of the chosen day (UTC).
    const d = new Date(`${o.date}T23:59:59.999Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === o.date) {
      if (d <= now) return { ok: false, errors: { expiry: "Pick a date in the future." } };
      if (d.getTime() - now.getTime() > MAX_EXPIRY_DAYS * 86_400_000) {
        return { ok: false, errors: { expiry: "Pick a date within the next 3 years, or choose no expiry." } };
      }
      return { ok: true, value: d };
    }
  }
  return { ok: false, errors: { expiry: "Choose when your consent should expire." } };
}

export type ConsentStatus =
  | { state: "current"; expiresAt: Date | null }
  | { state: "expired"; expiredAt: Date }
  | { state: "reconfirm"; reason: "consent wording changed" | "consent wording not recorded" };

/** Whether a stored consent still authorizes anything. */
export function consentStatus(
  row: { expiresAt: Date | null; consentTextVersion: string | null },
  now: Date = new Date()
): ConsentStatus {
  if (row.consentTextVersion === null) return { state: "reconfirm", reason: "consent wording not recorded" };
  if (row.consentTextVersion !== CONSENT_TEXT_VERSION) return { state: "reconfirm", reason: "consent wording changed" };
  if (row.expiresAt && row.expiresAt <= now) return { state: "expired", expiredAt: row.expiresAt };
  return { state: "current", expiresAt: row.expiresAt };
}

/**
 * The preferences that may be used for sharing right now: the latest version
 * if its consent is current, otherwise null — which every consumer treats
 * exactly like "no answers" (not shared, not used). Nothing is assumed on the
 * worker's behalf while a reconfirmation is pending.
 */
export function effectivePreference(
  latest: (FitPreferences & { expiresAt: Date | null; consentTextVersion: string | null }) | null,
  now: Date = new Date()
): FitPreferences | null {
  if (!latest || consentStatus(latest, now).state !== "current") return null;
  return {
    visibilityMode: latest.visibilityMode,
    identityLabels: latest.identityLabels,
    partyRelationship: latest.partyRelationship,
    issuePositions: latest.issuePositions,
    campaignBoundaries: latest.campaignBoundaries,
    ideologyScales: latest.ideologyScales,
    customIssues: latest.customIssues,
  };
}

// ---------------------------------------------------------------------------
// Validation — strict whitelist; nothing is coerced into an answer.
// ---------------------------------------------------------------------------

const values = <T extends { value: string }>(xs: readonly T[]) => xs.map((x) => x.value) as readonly string[];
const ISSUE_KEYS = ISSUES.map((i) => i.key) as readonly string[];
const SCALE_KEYS = IDEOLOGY_SCALES.map((x) => x.key) as readonly string[];
const is = (list: readonly string[], v: unknown): boolean => typeof v === "string" && list.includes(v);

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function onlyKeys(o: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(o).every((k) => allowed.includes(k));
}

/** Worker-typed text: trimmed, 1..max chars, no control characters. */
function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= 1 && t.length <= max && !/[\u0000-\u001f\u007f]/.test(t) ? t : null;
}

const sharedFlag = (v: unknown) => v === undefined || typeof v === "boolean";
const withShared = <T extends object>(x: T, shared: unknown): T => (shared === true ? { ...x, shared: true } : x);

export function validatePreferences(raw: unknown): Validated<FitPreferences> {
  const errors: Record<string, string> = {};
  const r = obj(raw) ?? {};

  if (!is(values(VISIBILITY_OPTIONS), r.visibilityMode)) {
    errors.visibilityMode = "Choose who can see your answers.";
  }

  // Identity labels
  let identityLabels: IdentityAnswer[] | null = null;
  if (r.identityLabels != null) {
    const out: IdentityAnswer[] = [];
    const ok =
      Array.isArray(r.identityLabels) &&
      r.identityLabels.every((x) => {
        const o = obj(x);
        if (!o || !onlyKeys(o, ["label", "text", "shared"]) || !is(IDENTITY_LABELS, o.label) || !sharedFlag(o.shared)) return false;
        if (o.label === "other") {
          const t = text(o.text, 60);
          if (!t) return false;
          out.push(withShared({ label: "other" as const, text: t }, o.shared));
        } else {
          if (o.text !== undefined) return false;
          out.push(withShared({ label: o.label as IdentityLabel }, o.shared));
        }
        return true;
      });
    if (!ok) errors.identityLabels = "Pick labels from the list; \"other\" needs a short description (60 characters max).";
    else if (out.length) identityLabels = dedupe(out, (x) => `${x.label}:${x.text ?? ""}`);
  }

  // Party relationship
  let partyRelationship: PartyAnswer | null = null;
  if (r.partyRelationship != null) {
    const o = obj(r.partyRelationship);
    const rel = RELATIONSHIPS.find((x) => x.value === o?.relationship);
    let ok = !!o && !!rel && onlyKeys(o, ["relationship", "party", "text", "shared"]) && sharedFlag(o.shared);
    if (ok && rel) {
      const a: PartyAnswer = { relationship: rel.value };
      if (rel.needsParty) {
        ok = is(PARTIES, o!.party);
        if (ok) a.party = o!.party as Party;
      } else if (o!.party !== undefined) ok = false;
      const needsText = rel.value === "other" || a.party === "other";
      if (ok && needsText) {
        const t = text(o!.text, 60);
        ok = !!t;
        if (t) a.text = t;
      } else if (ok && o!.text !== undefined) ok = false;
      if (ok) partyRelationship = withShared(a, o!.shared);
    }
    if (!ok) errors.partyRelationship = "Pick a relationship (and a party where asked); \"other\" needs a short description.";
  }

  // Issue positions
  let issuePositions: FitPreferences["issuePositions"] = null;
  if (r.issuePositions != null) {
    const o = obj(r.issuePositions);
    const out: Partial<Record<IssueKey, IssueAnswer>> = {};
    const ok =
      !!o &&
      Object.entries(o).every(([k, v]) => {
        const a = obj(v);
        if (!ISSUE_KEYS.includes(k) || !a || !onlyKeys(a, ["position", "importance", "shared"])) return false;
        if (!is(values(POSITIONS), a.position) || !sharedFlag(a.shared)) return false;
        if (a.importance !== undefined && !is(IMPORTANCE, a.importance)) return false;
        if (a.position === "private" && a.shared === true) return false; // a private answer can't be shared
        const ans: IssueAnswer = { position: a.position as Position };
        if (a.importance !== undefined) ans.importance = a.importance as Importance;
        out[k as IssueKey] = withShared(ans, a.shared);
        return true;
      });
    if (!ok) errors.issuePositions = "Pick a listed position for each issue you answer. Private answers can't be shared.";
    else if (Object.keys(out).length) issuePositions = out;
  }

  // Campaign boundaries
  let campaignBoundaries: Boundary[] | null = null;
  if (r.campaignBoundaries != null) {
    const out: Boundary[] = [];
    const ok =
      Array.isArray(r.campaignBoundaries) &&
      r.campaignBoundaries.every((x) => {
        const o = obj(x);
        if (!o || !onlyKeys(o, ["kind", "target", "stance", "shared"])) return false;
        if (!is(BOUNDARY_KINDS, o.kind) || !is(values(STANCES), o.stance) || !sharedFlag(o.shared)) return false;
        let target: string | null = null;
        if (o.kind === "campaign_type") target = is(values(CAMPAIGN_TYPES), o.target) ? (o.target as string) : null;
        else if (o.kind === "party") target = is(PARTIES, o.target) && o.target !== "other" ? (o.target as string) : null;
        else if (o.kind === "issue") target = is(ISSUE_KEYS, o.target) ? (o.target as string) : null;
        else target = text(o.target, 100);
        if (!target) return false;
        out.push(withShared({ kind: o.kind as BoundaryKind, target, stance: o.stance as Stance }, o.shared));
        return true;
      });
    if (!ok) errors.campaignBoundaries = "Pick a listed stance for each boundary; named organizations, candidates and measures need a name (100 characters max).";
    else if (out.length) campaignBoundaries = dedupe(out, (b) => `${b.kind}:${b.target.toLowerCase()}`);
  }

  // Ideology scales
  let ideologyScales: FitPreferences["ideologyScales"] = null;
  if (r.ideologyScales != null) {
    const o = obj(r.ideologyScales);
    const out: Partial<Record<ScaleKey, ScaleAnswer>> = {};
    const ok =
      !!o &&
      Object.entries(o).every(([k, v]) => {
        const a = obj(v);
        if (!SCALE_KEYS.includes(k) || !a || !onlyKeys(a, ["point", "shared"]) || !is(SCALE_POINTS, a.point) || !sharedFlag(a.shared)) return false;
        out[k as ScaleKey] = withShared({ point: a.point as ScalePoint }, a.shared);
        return true;
      });
    if (!ok) errors.ideologyScales = "Pick a listed point on each scale you answer.";
    else if (Object.keys(out).length) ideologyScales = out;
  }

  // Issues the worker added
  let customIssues: CustomIssue[] | null = null;
  if (r.customIssues != null) {
    const out: CustomIssue[] = [];
    const ok =
      Array.isArray(r.customIssues) &&
      r.customIssues.every((x) => {
        const o = obj(x);
        if (!o || !onlyKeys(o, ["text", "position", "importance", "shared"])) return false;
        // Shown to organizations in the worker's own words, so no hidden or direction-changing characters.
        // One that is already listed is answered there, where only agreement with a campaign is ever shown.
        const t = text(o.text, CUSTOM_ISSUE_MAX);
        if (!t || hasHiddenChars(t, true) || isListedIssue(t) || !is(values(POSITIONS), o.position) || !sharedFlag(o.shared)) return false;
        if (o.importance !== undefined && !is(IMPORTANCE, o.importance)) return false;
        if (o.position === "private" && o.shared === true) return false;
        const ans: CustomIssue = { text: t, position: o.position as Position };
        if (o.importance !== undefined) ans.importance = o.importance as Importance;
        out.push(withShared(ans, o.shared));
        return true;
      });
    const kept = ok ? dedupe(out, (c) => c.text.toLowerCase()) : [];
    if (!ok) errors.customIssues = `Name each issue you add (${CUSTOM_ISSUE_MAX} characters max, not one already listed) and pick a listed position. Private answers can't be shared.`;
    else if (kept.length > MAX_CUSTOM_ISSUES) errors.customIssues = `Add at most ${MAX_CUSTOM_ISSUES} issues of your own.`;
    else if (kept.length) customIssues = kept;
  }

  const allowed = ["visibilityMode", "identityLabels", "partyRelationship", "issuePositions", "campaignBoundaries", "ideologyScales", "customIssues"];
  for (const k of Object.keys(r)) if (!allowed.includes(k)) errors[k] = "Unexpected field.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      visibilityMode: r.visibilityMode as VisibilityMode,
      identityLabels,
      partyRelationship,
      issuePositions,
      campaignBoundaries,
      ideologyScales,
      customIssues,
    },
  };
}

/** Whether words a worker typed name one of the listed issues (then it is answered in the list instead). */
export function isListedIssue(words: string): boolean {
  const w = words.trim().replace(/\s+/g, " ").toLowerCase();
  return ISSUES.some((i) => i.label.toLowerCase() === w);
}

/** Keeps the last occurrence per key (a later edit wins). */
function dedupe<T>(xs: T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>();
  for (const x of xs) {
    m.delete(key(x));
    m.set(key(x), x);
  }
  return [...m.values()];
}

// ---------------------------------------------------------------------------
// Reading stored rows
// ---------------------------------------------------------------------------

/**
 * Reads a stored row back into the app's shape. It never adds an answer.
 * M0 rows stored identity labels as plain strings: a listed label is kept as
 * that label; anything else becomes "other" with the worker's original words.
 * Values that no longer validate are dropped from the read (the stored row is
 * untouched) and the worker is asked again next time they open the flow.
 */
export function fromRow(row: {
  visibilityMode: VisibilityMode;
  identityLabels: unknown;
  partyRelationship: unknown;
  issuePositions: unknown;
  campaignBoundaries: unknown;
}): FitPreferences {
  const identity = Array.isArray(row.identityLabels)
    ? row.identityLabels.map((x) =>
        typeof x === "string"
          ? is(IDENTITY_LABELS, x) && x !== "other"
            ? { label: x }
            : { label: "other", text: x }
          : x
      )
    : row.identityLabels;
  const pick = <K extends keyof FitPreferences>(key: K, value: unknown): FitPreferences[K] | null => {
    const v = validatePreferences({ visibilityMode: "PRIVATE", [key]: value });
    return v.ok ? (v.value[key] as FitPreferences[K]) : null;
  };
  // The issuePositions column also holds the scales and the worker's own issues (toColumns).
  const stored = obj(row.issuePositions);
  const listed = stored ? Object.fromEntries(Object.entries(stored).filter(([k]) => k !== SCALES_KEY && k !== CUSTOM_KEY)) : row.issuePositions;
  return {
    visibilityMode: row.visibilityMode,
    identityLabels: pick("identityLabels", identity),
    partyRelationship: pick("partyRelationship", row.partyRelationship),
    issuePositions: pick("issuePositions", listed),
    campaignBoundaries: pick("campaignBoundaries", row.campaignBoundaries),
    ideologyScales: pick("ideologyScales", stored?.[SCALES_KEY]),
    customIssues: pick("customIssues", stored?.[CUSTOM_KEY]),
  };
}

/**
 * The stored columns for a set of answers: the inverse of fromRow. The
 * ideology scales and the worker's own issues go inside the issuePositions
 * object under SCALES_KEY and CUSTOM_KEY, so no column was added for them.
 */
export function toColumns(p: FitPreferences): {
  identityLabels: IdentityAnswer[] | null;
  partyRelationship: PartyAnswer | null;
  issuePositions: Record<string, unknown> | null;
  campaignBoundaries: Boundary[] | null;
} {
  const issues: Record<string, unknown> = { ...(p.issuePositions ?? {}) };
  if (p.ideologyScales) issues[SCALES_KEY] = p.ideologyScales;
  if (p.customIssues) issues[CUSTOM_KEY] = p.customIssues;
  return {
    identityLabels: p.identityLabels,
    partyRelationship: p.partyRelationship,
    issuePositions: Object.keys(issues).length ? issues : null,
    campaignBoundaries: p.campaignBoundaries,
  };
}

/** Deep, order-insensitive equality, so re-consenting identical answers is a no-op. */
export function samePreferences(a: FitPreferences, b: FitPreferences): boolean {
  return canonical(a) === canonical(b);
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).sort().join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

// ---------------------------------------------------------------------------
// Display helpers (worker's own view)
// ---------------------------------------------------------------------------

const labelOf = <T extends { value: string; label: string }>(xs: readonly T[], v: string) =>
  xs.find((x) => x.value === v)?.label ?? v;
export const issueLabel = (k: string) => ISSUES.find((i) => i.key === k)?.label ?? k;

export function identityText(a: IdentityAnswer): string {
  return a.label === "other" ? (a.text ?? "other") : a.label;
}

export function partyText(p: PartyAnswer): string {
  const party = p.party === "other" ? p.text : p.party;
  switch (p.relationship) {
    case "member_supporter":
      return `Member / supporter: ${party} party`;
    case "leans_toward":
      return `Leans toward the ${party} party`;
    case "no_affiliation":
      return "No party affiliation";
    case "cross_partisan":
      return "Cross-partisan";
    case "other":
      return `Other: ${p.text}`;
  }
}

export function issueText(k: string, a: IssueAnswer): string {
  return `${issueLabel(k)}: ${labelOf(POSITIONS, a.position).toLowerCase()}${a.importance ? ` · ${a.importance} importance` : ""}`;
}

/** "Economic views: lean left". */
export function scaleText(k: string, a: ScaleAnswer): string {
  const sc = IDEOLOGY_SCALES.find((x) => x.key === k);
  if (!sc) return k;
  const point =
    a.point === "middle" ? "in the middle" : a.point === "a" ? sc.a.toLowerCase() : a.point === "b" ? sc.b.toLowerCase() : `lean ${(a.point === "lean_a" ? sc.a : sc.b).toLowerCase()}`;
  return `${sc.label}: ${point}`;
}

/** Labels for a scale's five points, ends first ("Left", "Lean left", "In the middle", ...). */
export function scalePointLabels(k: ScaleKey): Array<{ value: ScalePoint; label: string }> {
  const sc = IDEOLOGY_SCALES.find((x) => x.key === k)!;
  return [
    { value: "a", label: sc.a },
    { value: "lean_a", label: `Lean ${sc.a.toLowerCase()}` },
    { value: "middle", label: "In the middle" },
    { value: "lean_b", label: `Lean ${sc.b.toLowerCase()}` },
    { value: "b", label: sc.b },
  ];
}

export function customIssueText(c: CustomIssue): string {
  return `${c.text}: ${labelOf(POSITIONS, c.position).toLowerCase()}${c.importance ? ` · ${c.importance} importance` : ""}`;
}

export function boundaryText(b: Boundary): string {
  const target =
    b.kind === "campaign_type"
      ? labelOf(CAMPAIGN_TYPES, b.target).toLowerCase()
      : b.kind === "party"
        ? `${b.target} party campaigns`
        : b.kind === "issue"
          ? `${issueLabel(b.target).toLowerCase()} campaigns`
          : `${b.kind} "${b.target}"`;
  return `${labelOf(STANCES, b.stance)}: ${target}`;
}

// ---------------------------------------------------------------------------
// Employer view
// ---------------------------------------------------------------------------

/** Positions a campaign has publicly disclosed (spec p.14). Jobs gain this in M2. */
export interface CampaignDisclosure {
  issues: Partial<Record<IssueKey, "support" | "oppose">>;
}

export const FIT_FIELDS = [
  { key: "identity", label: "Identity labels" },
  { key: "views", label: "Where they stand" },
  { key: "party", label: "Party relationship" },
  { key: "issues", label: "Issue overlap with this campaign" },
  { key: "custom", label: "Issues in their own words" },
  { key: "boundaries", label: "Campaign interests" },
] as const;
type FitField = (typeof FIT_FIELDS)[number]["key"];

export type EmployerFieldView = { shared: true; lines: string[] } | { shared: false };

export interface EmployerFitView {
  fields: Record<FitField, EmployerFieldView>;
  /** Why the viewer sees what they see — the same text for every not-shared case. */
  basis: string;
}

export const NOT_SHARED_BASIS =
  "Political-fit answers are shared only when a worker chooses to. \"Not shared\" is the default and says nothing about fit.";

export const SHARED_BASIS =
  "Worker-authorized signals: shown because this worker chose to share these answers with organizations they apply to, claim a spot with or accept an invitation from, and they have with yours. Listed issue positions appear only where they agree with a position your campaign disclosed; issues the worker added appear in their own words; the worker's full questionnaire is never shared.";

const SAME_SIDE: Record<Position, "support" | "oppose" | null> = {
  support: "support",
  lean_support: "support",
  oppose: "oppose",
  lean_oppose: "oppose",
  neutral: null,
  unsure: null,
  private: null,
};

/**
 * What an organization may see of a worker's political fit (spec p.8, p.12).
 *
 * Nothing unless the worker's latest consent is APPLIED_TO and the viewing
 * org has an engagement with them. Then, only answers the worker marked
 * `shared`:
 * - identity labels, ideology scales, party relationship and the issues
 *   the worker added, as the worker gave them;
 * - issues only where the worker's position agrees with a position the
 *   campaign disclosed — disagreement, neutral, unsure, private and
 *   unanswered all look the same (absent);
 * - boundaries only where the worker is "actively interested" or "open to".
 *   Exclusions ("do not match me", "ask me first") drive matching and are
 *   never displayed.
 * APPROVED_RECRUITERS shows nothing until per-recruiter approvals exist.
 * The visibility mode itself is never returned.
 */
export function employerFitView(
  pref: FitPreferences | null,
  ctx: { orgHasRelationship: boolean; campaign?: CampaignDisclosure | null }
): EmployerFitView {
  const notShared: EmployerFitView = {
    fields: { identity: { shared: false }, views: { shared: false }, party: { shared: false }, issues: { shared: false }, custom: { shared: false }, boundaries: { shared: false } },
    basis: NOT_SHARED_BASIS,
  };
  if (!pref || pref.visibilityMode !== "APPLIED_TO" || !ctx.orgHasRelationship) return notShared;

  const field = (lines: string[]): EmployerFieldView => (lines.length ? { shared: true, lines } : { shared: false });

  const identity = (pref.identityLabels ?? []).filter((a) => a.shared).map(identityText);
  // In the listed order, not the order they were answered in.
  const views = IDEOLOGY_SCALES.flatMap((sc) => {
    const a = pref.ideologyScales?.[sc.key];
    return a?.shared ? [scaleText(sc.key, a)] : [];
  });
  const party = pref.partyRelationship?.shared ? [partyText(pref.partyRelationship)] : [];
  const custom = (pref.customIssues ?? []).filter((c) => c.shared && c.position !== "private").map(customIssueText);
  const issues = Object.entries(ctx.campaign?.issues ?? {}).flatMap(([k, side]) => {
    const a = pref.issuePositions?.[k as IssueKey];
    if (!a?.shared || SAME_SIDE[a.position] !== side) return [];
    const verb = a.position.startsWith("lean_") ? "Leans toward" : "Agrees with";
    return [`${verb} the campaign's position on ${issueLabel(k).toLowerCase()}${a.importance === "high" ? " (high importance)" : ""}`];
  });
  const boundaries = (pref.campaignBoundaries ?? [])
    .filter((b) => b.shared && (b.stance === "actively_interested" || b.stance === "open_to"))
    .map(boundaryText);

  const view: EmployerFitView = {
    fields: { identity: field(identity), views: field(views), party: field(party), issues: field(issues), custom: field(custom), boundaries: field(boundaries) },
    basis: NOT_SHARED_BASIS,
  };
  if (Object.values(view.fields).some((f) => f.shared)) view.basis = SHARED_BASIS;
  return view;
}
