/**
 * Where and when a phone job's calls are made (docs/product/PHONE_BANKING.md, slice 2). Stored in the job's `launch`
 * field under `phone` (a phone job starts itself: no staging points, never a location check), and the place of work
 * also in the job's `workMode` column. Browser-safe: the job builder shares this with the server.
 */
export type PhoneMode = "REMOTE" | "ONSITE";

export interface PhoneSetup {
  mode: PhoneMode;
  /** IANA time zone the calling hours are given in. */
  timeZone: string;
  /** "HH:MM", 24-hour. */
  callFrom: string;
  callUntil: string;
  /** What the caller brings or needs (phone, computer, headset, internet). Required for remote work. */
  equipment: string | null;
  /** On site only: the office's address, and how to check in there. */
  officeAddress: string | null;
  checkIn: string | null;
}

export const PHONE_MODES: readonly { value: PhoneMode; label: string; blurb: string }[] = [
  { value: "REMOTE", label: "Remote / work from home", blurb: "Callers work from wherever they are. No location check, ever." },
  { value: "ONSITE", label: "Office / on site", blurb: "Callers come to your office or call center." },
];

/** US time zones, by the name people know them by. */
export const CALL_TIME_ZONES: readonly { value: string; label: string }[] = [
  { value: "America/New_York", label: "Eastern" },
  { value: "America/Chicago", label: "Central" },
  { value: "America/Denver", label: "Mountain" },
  { value: "America/Phoenix", label: "Arizona" },
  { value: "America/Los_Angeles", label: "Pacific" },
  { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
];

/**
 * The federal window for telephone solicitation, in the called person's local time (47 C.F.R. § 64.1200(c)(1)).
 * Political calls are generally outside that rule; Turfcut holds every phone job to it as its own policy, a
 * conservative floor, not a statement that the law requires it for this work.
 */
export const EARLIEST_CALL = "08:00";
export const LATEST_CALL = "21:00";
export const CALLING_HOURS_RULE = "Calls can only be made between 8 a.m. and 9 p.m., in the time zone of the person called.";

export const PHONE_FIELDS = ["workMode", "callTimeZone", "callFrom", "callUntil", "callEquipment", "officeAddress", "officeCheckIn"] as const;

const EQUIPMENT_MAX = 300;
const ADDRESS_MAX = 200;
const CHECKIN_MAX = 500;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isMode = (v: unknown): v is PhoneMode => v === "REMOTE" || v === "ONSITE";
const isZone = (v: unknown): v is string => typeof v === "string" && CALL_TIME_ZONES.some((z) => z.value === v);
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

/** A stored phone setup read strictly: anything malformed reads as none, which the publish gate refuses. */
export function readPhone(launch: unknown): PhoneSetup | null {
  const p = launch && typeof launch === "object" ? (launch as Record<string, unknown>).phone : null;
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  if (!isMode(o.mode) || !isZone(o.timeZone) || typeof o.callFrom !== "string" || typeof o.callUntil !== "string") return null;
  if (hoursProblem(o.callFrom, o.callUntil)) return null;
  const equipment = str(o.equipment, EQUIPMENT_MAX);
  const officeAddress = o.mode === "ONSITE" ? str(o.officeAddress, ADDRESS_MAX) : null;
  if (o.mode === "REMOTE" && !equipment) return null;
  if (o.mode === "ONSITE" && !officeAddress) return null;
  return { mode: o.mode, timeZone: o.timeZone, callFrom: o.callFrom, callUntil: o.callUntil, equipment, officeAddress, checkIn: o.mode === "ONSITE" ? str(o.checkIn, CHECKIN_MAX) : null };
}

function hoursProblem(from: string, until: string): string | null {
  if (!HHMM.test(from) || !HHMM.test(until)) return "Enter the calling hours as times, e.g. 10:00 and 20:00.";
  if (from < EARLIEST_CALL || until > LATEST_CALL) return CALLING_HOURS_RULE;
  if (until <= from) return "The calling hours end before they start.";
  return null;
}

/** The builder's phone fields. Every problem is under its own field's key. */
export function validatePhone(raw: Record<string, unknown>): { ok: true; value: PhoneSetup } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const t = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim().replace(/\s+/g, " ") : "");
  for (const k of PHONE_FIELDS) if (raw[k] !== undefined && raw[k] !== null && typeof raw[k] !== "string") errors[k] = "Enter this as text.";
  // A field already refused for its shape keeps that reason.
  const fail = (k: string, why: string) => {
    errors[k] ??= why;
  };
  const mode = t("workMode");
  if (!isMode(mode)) fail("workMode", "Pick where the calls are made: remote or at an office.");
  const timeZone = t("callTimeZone");
  if (!isZone(timeZone)) fail("callTimeZone", "Pick the time zone of the calling hours.");
  const callFrom = t("callFrom");
  const callUntil = t("callUntil");
  const hours = hoursProblem(callFrom, callUntil);
  if (hours) fail(HHMM.test(callFrom) && callFrom >= EARLIEST_CALL ? "callUntil" : "callFrom", hours);
  const equipment = t("callEquipment") || null;
  if (equipment && equipment.length > EQUIPMENT_MAX) fail("callEquipment", `Keep it under ${EQUIPMENT_MAX} characters.`);
  else if (mode === "REMOTE" && !equipment) fail("callEquipment", "Say what a caller needs at home: a phone, a computer, a headset, internet.");
  const officeAddress = mode === "ONSITE" ? t("officeAddress") || null : null;
  const checkIn = mode === "ONSITE" ? t("officeCheckIn") || null : null;
  if (mode === "ONSITE" && !officeAddress) fail("officeAddress", "Enter the office's address.");
  else if (officeAddress && officeAddress.length > ADDRESS_MAX) fail("officeAddress", `Keep the address under ${ADDRESS_MAX} characters.`);
  if (checkIn && checkIn.length > CHECKIN_MAX) fail("officeCheckIn", `Keep it under ${CHECKIN_MAX} characters.`);
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { mode: mode as PhoneMode, timeZone, callFrom, callUntil, equipment, officeAddress, checkIn } };
}

/** The builder's fields for a stored setup. */
export function phoneToForm(p: PhoneSetup | null): Record<string, string> {
  if (!p) return {};
  return { workMode: p.mode, callTimeZone: p.timeZone, callFrom: p.callFrom, callUntil: p.callUntil, callEquipment: p.equipment ?? "", officeAddress: p.officeAddress ?? "", officeCheckIn: p.checkIn ?? "" };
}

const zoneLabel = (z: string) => CALL_TIME_ZONES.find((x) => x.value === z)?.label ?? z;
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h < 12 ? "a.m." : "p.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
};

/** "Remote / work from home" or "Office / on site". */
export const phoneModeLabel = (m: PhoneMode): string => PHONE_MODES.find((x) => x.value === m)!.label;
/** "10 a.m.–8 p.m. Eastern". */
export const callingHoursText = (p: Pick<PhoneSetup, "callFrom" | "callUntil" | "timeZone">): string => `${clock(p.callFrom)}–${clock(p.callUntil)} ${zoneLabel(p.timeZone)}`;
