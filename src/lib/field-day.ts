/**
 * Field day: the shift loop from check-in to review (spec p.13, mockup
 * "Field day"). Pure functions — no database access.
 *
 * Rules:
 * - Work events are append-only. Every action here produces a new event;
 *   nothing is edited. Who recorded it (worker or supervisor) is kept.
 * - Chain of custody is metadata only: packet IDs, sheet counts and claimed
 *   signatures. Signed sheets are never photographed or uploaded.
 * - Check-in location: the worker's position is compared with the staging
 *   point and then discarded. Only "at staging: yes/no" and a rough distance
 *   band are stored. No location is tracked during the shift.
 * - New shifts are frozen while the jurisdiction rule profile is unusable
 *   (canScheduleShift in lib/jobs.ts).
 * - A worker can't hold two overlapping shifts, across every campaign.
 */
import type { Validated } from "@/lib/experience";
import type { Status } from "@/lib/status";
import { appLabel, type CanvassApp } from "@/lib/job-tools";
import { CORRECTABLE, effectiveEvents } from "@/lib/corrections";

// Also runs on the phone (offline field day), so it doesn't import lib/jobs.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Events → shift state
// ---------------------------------------------------------------------------

export interface FieldEvent {
  /** The ledger row (absent for entries the phone hasn't synced yet). */
  id?: string;
  type: string;
  payload: unknown;
  actorId: string | null;
  createdAt: Date;
}

/**
 * The shift's events with supervisor corrections applied (lib/corrections):
 * what every reader below — state, time worked, flags — works from, so they
 * agree with the scorecard and pay — including dropping an entry a
 * per-entry review rejected. Entries without an id can't be corrected and
 * pass through.
 */
export function correctedEvents(s: Pick<ShiftFacts, "events" | "validations">): FieldEvent[] {
  const withId = s.events.filter((e): e is FieldEvent & { id: string } => !!e.id);
  const rest = s.events.filter((e) => !e.id);
  return [...effectiveEvents(withId, s.validations).events, ...rest];
}

export interface FieldValidation {
  workEventId: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "FLAGGED";
  reason: string | null;
  createdAt: Date;
}

export interface ShiftFacts {
  status: "SCHEDULED" | "ACTIVE" | "COMPLETED" | "CANCELLED";
  startsAt: Date;
  endsAt: Date;
  /** PHONE: phone banking. Its work is calls made (CALL) and conversations reached (CONTACT), never doors or signatures. */
  workType: "PETITION" | "CANVASS" | "PHONE";
  events: FieldEvent[];
  validations: FieldValidation[];
  /** True when the organization assigned turf for this shift. */
  campaignTurf?: boolean;
  /** The app the job's canvassing runs in (C4.4), whose totals the worker enters at the end. */
  canvassApp?: CanvassApp | null;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export interface ShiftState {
  cancelled: boolean;
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  paused: boolean;
  /** Packets handed out and not yet returned or kept, by packet ID. */
  packetsOut: string[];
  packetsReturned: string[];
  /** Packets the worker kept for their next shift on this job (C4.5): not out here, still in their hands. */
  packetsHeld: string[];
  signatures: number;
  doors: number;
  /** Phone banking: on a phone shift `contacts` are conversations reached and `calls` are the dials made. */
  calls: number;
  contacts: number;
  batchCounted: boolean;
  /** The canvassing app's totals for the shift (C4.4), newest entry; when set, `doors` and `contacts` are these. */
  appCounts: { app: string; doors: number; contacts: number } | null;
  closeout: FieldValidation | null;
  atStaging: boolean | null;
  /** The worker shares their area on this shift (F2, opt-in, off by default): the latest LOCATION_SHARING says on. */
  sharingArea: boolean;
  /** The area of the latest signature recorded while sharing (its area's centre, about 2 km square); none once sharing is off. */
  area: { lat: number; lng: number; at: Date } | null;
}

/**
 * An area's height: 0.02° of latitude, about 2.2 km. Its width is the same distance at its own latitude (wider in
 * degrees toward the poles), so an area is about 2.2 km square anywhere. Not "precise geolocation" under any US state
 * law found (the state-by-state check, Dec 2026): over 1,750 ft from its centre to every side and about 4.9 km², where
 * a 0.01° square (the first version) fell inside the 1,750 ft radius east to west, and inside California's
 * ~1 km² circle from Fresno north. That holds for areas written from v2 on: signatures stored on the 0.01° grid keep
 * that centre in the record (append-only, rule 3) and are coarsened to this grid when read (shiftState).
 */
export const AREA_ROW_DEG = 0.02;
/** The version of the words a worker agrees to when they turn area sharing on (stored with each LOCATION_SHARING). */
export const AREA_CONSENT_VERSION = 2;
/** How long after a shift's scheduled end a shared area still shows when the worker never checked out. */
export const AREA_SHOWN_PAST_END_MS = 2 * 3_600_000;

/**
 * The worker's shared area as their field staff may see it, or none: only while sharing is on and the worker is
 * on shift, and never more than a couple of hours past the shift's end (a forgotten check-out doesn't keep it up).
 * The one rule the shift page and the field board both use.
 */
export function visibleArea(st: Pick<ShiftState, "sharingArea" | "area" | "checkedInAt" | "checkedOutAt">, endsAt: Date, now: Date): ShiftState["area"] {
  if (!st.sharingArea || !st.area || !st.checkedInAt || st.checkedOutAt) return null;
  return now.getTime() <= endsAt.getTime() + AREA_SHOWN_PAST_END_MS ? st.area : null;
}

/**
 * The area a position is in: its row of AREA_ROW_DEG of latitude, then a column as wide as the row is tall at that
 * latitude (the row cut into a whole number of equal columns, so they tile the whole way round). Worked in whole
 * micro-degrees, so a position exactly on an edge lands in the area it starts, never the one below by rounding error.
 * Anything that isn't a position on the earth is no area.
 */
export function areaCell(v: unknown): { lat: number; lng: number; south: number; north: number; west: number; east: number } | null {
  if (!v || typeof v !== "object") return null;
  const { lat, lng } = v as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const MICRO = 1e6;
  const rowMicro = Math.round(AREA_ROW_DEG * MICRO);
  const rows = Math.round(180 / AREA_ROW_DEG);
  const row = Math.min(rows - 1, Math.floor((Math.round(lat * MICRO) + 90 * MICRO) / rowMicro));
  const south = -90 + (row * rowMicro) / MICRO;
  const north = south + AREA_ROW_DEG;
  const mid = (south + north) / 2;
  // As many columns as fit with each at least as wide as the row is tall, at the row's middle.
  const cols = Math.max(1, Math.floor((360 * Math.cos((mid * Math.PI) / 180)) / AREA_ROW_DEG));
  const colMicro = (360 * MICRO) / cols;
  const col = Math.min(cols - 1, Math.floor((Math.round(lng * MICRO) + 180 * MICRO) / colMicro));
  const west = -180 + (col * colMicro) / MICRO;
  const east = west + colMicro / MICRO;
  const round = (x: number) => Math.round(x * MICRO) / MICRO + 0; // + 0: never -0
  return { lat: round(mid), lng: round((west + east) / 2), south: round(south), north: round(north), west: round(west), east: round(east) };
}

/** A position snapped to the centre of its area (areaCell): all a signature keeps, never the phone's position. */
export function snapArea(v: unknown): { lat: number; lng: number } | null {
  const c = areaCell(v);
  return c && { lat: c.lat, lng: c.lng };
}

export function shiftState(s: ShiftFacts): ShiftState {
  const corrected = correctedEvents(s);
  const st: ShiftState = {
    cancelled: s.status === "CANCELLED",
    checkedInAt: null,
    checkedOutAt: null,
    paused: false,
    packetsOut: [],
    packetsReturned: [],
    packetsHeld: [],
    signatures: 0,
    doors: 0,
    calls: 0,
    contacts: 0,
    batchCounted: false,
    appCounts: null,
    closeout: null,
    atStaging: null,
    sharingArea: false,
    area: null,
  };
  const out = new Set<string>();
  const held = new Set<string>();
  for (const e of [...corrected].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const p = obj(e.payload);
    switch (e.type) {
      case "CHECK_IN":
        st.checkedInAt ??= e.createdAt;
        st.atStaging = typeof p.atStaging === "boolean" ? p.atStaging : null;
        break;
      case "CHECK_OUT":
        st.checkedOutAt ??= e.createdAt;
        st.paused = false;
        break;
      case "PAUSE_START":
        st.paused = true;
        break;
      case "PAUSE_END":
        st.paused = false;
        break;
      case "PACKET_PICKUP":
        if (typeof p.packetId === "string") {
          out.add(p.packetId);
          held.delete(p.packetId);
        }
        break;
      case "PACKET_RETURN":
        // A return supersedes a hold on the same shift (a mis-tap on "keep" is undone by returning it).
        if (typeof p.packetId === "string" && (out.delete(p.packetId) || held.delete(p.packetId))) st.packetsReturned.push(p.packetId);
        break;
      case "PACKET_HELD":
        if (typeof p.packetId === "string" && out.delete(p.packetId)) held.add(p.packetId);
        break;
      case "SIGNATURE_SUBMITTED": {
        st.signatures += num(p.count) || 1;
        const area = st.sharingArea ? snapArea(p.area) : null;
        // A take-back later doesn't move it: the worker was there.
        if (area) st.area = { ...area, at: e.createdAt };
        break;
      }
      case "LOCATION_SHARING":
        // An "on" given under earlier words stands for the rest of that shift: the area it shares is coarser now, never
        // finer, and turning it off there would fail the worker's next "off" tap. Turning it on again needs this version.
        st.sharingArea = p.on === true;
        // Turning it off takes the last area off the manager's screen too.
        if (!st.sharingArea) st.area = null;
        break;
      case "SIGNATURE_UNDONE":
        // The worker took back one signature (a mis-tap): never below none, whatever review later drops.
        st.signatures = Math.max(0, st.signatures - (num(p.count) || 1));
        break;
      case "DOOR_KNOCK":
        st.doors += num(p.count) || 1;
        break;
      case "CALL":
        st.calls += num(p.count) || 1;
        break;
      case "CONTACT":
        st.contacts += num(p.count) || 1;
        break;
      case "APP_COUNTS":
        // The app's returned totals replace what was logged by hand; the newest entry wins.
        if (typeof p.app === "string" && Number.isInteger(p.doors) && Number.isInteger(p.contacts)) st.appCounts = { app: p.app, doors: p.doors as number, contacts: p.contacts as number };
        break;
      case "BATCH_COUNT":
        // Same rule as pay (lib/scorecard verifiedWork): only a valid count counts.
        if (num(p.accepted) >= 0 && typeof p.accepted === "number" && (typeof p.reviewed === "number" || typeof p.rejected === "number")) st.batchCounted = true;
        break;
      case "SHIFT_CANCELLED":
        st.cancelled = true;
        break;
    }
  }
  st.packetsOut = [...out];
  st.packetsHeld = [...held];
  if (st.appCounts) {
    st.doors = st.appCounts.doors;
    st.contacts = st.appCounts.contacts;
  }
  const closeouts = s.validations.filter((v) => v.workEventId === null).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  st.closeout = closeouts[0] ?? null;
  return st;
}

/**
 * A shift's status for lists and heads (redesign §4.1.3). With the schedule
 * and the time, a check-in past the shift's end reads "No check-out
 * received" (overdue), never "On shift": a check-out still queued on the
 * worker's phone reads as checked in here, so the words say what the server
 * has, not what the worker did. Only a shift genuinely under way is live.
 */
export function shiftStatusLabel(st: ShiftState, timing?: { endsAt: Date | null; now: Date }): Status {
  const ended = !!timing?.endsAt && timing.now.getTime() > timing.endsAt.getTime();
  if (st.cancelled) return { label: "Cancelled", state: "closed" };
  if (st.closeout?.status === "APPROVED") return { label: "Approved", state: "approved" };
  if (st.closeout?.status === "REJECTED") return { label: "Not approved", state: "blocked" };
  if (st.checkedOutAt) return { label: "In review", state: "pending" };
  if (st.checkedInAt && ended) return { label: "No check-out received", state: "overdue" };
  if (st.checkedInAt) return { label: st.paused ? "On break" : "On shift", state: "live" };
  if (ended) return { label: "Ended without a check-in", state: "closed" };
  return { label: "Scheduled", state: "pending" };
}

// ---------------------------------------------------------------------------
// Progress (the mockup's five-step timeline)
// ---------------------------------------------------------------------------

export type StepState = "done" | "current" | "todo";
/**
 * Time worked so far: check-in to check-out (or `now` while on shift, but
 * never past the scheduled end — a forgotten check-out doesn't keep
 * counting), minus breaks (an open break runs to the end). Once the worker
 * checks out, the check-out time counts even if it's after the scheduled
 * end, as in the scorecard's verified hours (what pay is based on) — so the
 * review shows `scheduleFlags` for time outside the schedule.
 */
export function activeTime(s: ShiftFacts, now: Date): { ms: number; running: boolean } {
  const events = [...correctedEvents(s)].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const checkIn = events.find((e) => e.type === "CHECK_IN")?.createdAt;
  if (!checkIn) return { ms: 0, running: false };
  const checkOut = events.find((e) => e.type === "CHECK_OUT")?.createdAt;
  const overdue = !checkOut && now > s.endsAt;
  const end = checkOut ?? (overdue ? s.endsAt : now);
  let paused = 0;
  let pauseStart: Date | null = null;
  for (const e of events) {
    if (e.type === "PAUSE_START" && !pauseStart) pauseStart = e.createdAt;
    if (e.type === "PAUSE_END" && pauseStart) {
      paused += Math.max(0, Math.min(e.createdAt.getTime(), end.getTime()) - Math.max(pauseStart.getTime(), checkIn.getTime()));
      pauseStart = null;
    }
  }
  if (pauseStart) paused += Math.max(0, end.getTime() - Math.max(pauseStart.getTime(), checkIn.getTime()));
  const ms = Math.max(0, end.getTime() - checkIn.getTime() - paused);
  return { ms, running: !checkOut && !overdue && !pauseStart && s.status !== "CANCELLED" };
}

/** Slack before time outside the schedule is flagged (a punctual early arrival isn't). */
const SCHEDULE_SLACK_MS = 15 * 60_000;
const span = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
};

/**
 * Worked time outside the scheduled window, for the reviewer: an early
 * check-in or a late check-out counts toward verified hours, so the person
 * approving the shift sees it before they do.
 */
export function scheduleFlags(s: ShiftFacts): string[] {
  const events = [...correctedEvents(s)].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const checkIn = events.find((e) => e.type === "CHECK_IN")?.createdAt;
  const checkOut = events.find((e) => e.type === "CHECK_OUT")?.createdAt;
  const out: string[] = [];
  if (checkIn && s.startsAt.getTime() - checkIn.getTime() > SCHEDULE_SLACK_MS) {
    out.push(`Checked in ${span(s.startsAt.getTime() - checkIn.getTime())} before the scheduled start.`);
  }
  if (checkOut && checkOut.getTime() - s.endsAt.getTime() > SCHEDULE_SLACK_MS) {
    out.push(`Checked out ${span(checkOut.getTime() - s.endsAt.getTime())} after the scheduled end.`);
  }
  return out;
}

/**
 * The live earnings estimate — gross, and never a promise: pay follows
 * supervisor review. Hourly: rate × time worked. Per unit: rate × units
 * submitted, labelled "if all accepted". Shift rate: the rate.
 */
export function earningsEstimate(
  method: "HOURLY" | "SHIFT_RATE" | "PER_UNIT",
  cents: number | null,
  activeMs: number,
  units: number
): { cents: number; label: string } | null {
  if (!cents) return null;
  if (method === "HOURLY") return { cents: Math.floor((cents * activeMs) / 3_600_000), label: "Est. gross" };
  if (method === "PER_UNIT") return { cents: cents * units, label: "Gross if all accepted" };
  return { cents, label: "Per completed shift" };
}

export interface ProgressStep {
  key: "checkin" | "materials" | "collecting" | "return" | "payout";
  label: string;
  state: StepState;
  detail: string;
  /** When the step happened, for the browser to show in local time. */
  at?: Date;
  /** The one thing the viewer can do to move the step along (a link), when there is one. */
  action?: { label: string; href: string };
}

/** `payout`: the pay step as the caller may show it (lib/pay-data shiftPay), with the way to unblock it when there is one. */
export function shiftProgress(
  s: ShiftFacts,
  payout?: { done: boolean; detail: string; at?: Date; action?: ProgressStep["action"] },
  opts: { volunteer?: boolean } = {}
): ProgressStep[] {
  const st = shiftState(s);
  const petition = s.workType === "PETITION";
  const returned = st.checkedOutAt !== null && st.packetsOut.length === 0;
  const reviewed = st.closeout?.status === "APPROVED" || st.closeout?.status === "REJECTED";
  const raw: Array<Omit<ProgressStep, "state"> & { done: boolean }> = [
    {
      key: "checkin",
      label: "Checked in",
      done: !!st.checkedInAt,
      at: st.checkedInAt ?? undefined,
      detail: st.checkedInAt
        ? st.atStaging === null ? "Location not checked" : st.atStaging ? "At staging" : "Away from staging"
        : "Check in when you arrive at staging",
    },
    {
      key: "materials",
      label: "Materials received",
      at: petition ? s.events.filter((e) => e.type === "PACKET_PICKUP").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]?.createdAt : undefined,
      done: st.packetsOut.length + st.packetsReturned.length + st.packetsHeld.length > 0 || !petition,
      detail: petition
        ? st.packetsOut.length + st.packetsReturned.length + st.packetsHeld.length > 0
          ? `Packet ${[...st.packetsOut, ...st.packetsReturned, ...st.packetsHeld].join(", ")}`
          : "Your supervisor records the packets you pick up"
        : "No petition packets for this shift",
    },
    {
      key: "collecting",
      label: petition ? "Collecting signatures" : "Knocking doors",
      done: !!st.checkedOutAt,
      detail: petition ? `${st.signatures} submitted` : `${st.doors} doors · ${st.contacts} contacts${st.appCounts ? ` (from ${appLabel(st.appCounts.app as CanvassApp)})` : ""}`,
    },
    {
      key: "return",
      label: "Return & review",
      done: reviewed,
      detail: reviewed
        ? st.closeout!.status === "APPROVED"
          ? "Approved by your supervisor"
          : `Not approved${st.closeout!.reason ? `: ${st.closeout!.reason}` : ""}`
        : returned
          ? `Awaiting supervisor review${st.packetsHeld.length ? ` · packet${st.packetsHeld.length > 1 ? "s" : ""} ${st.packetsHeld.join(", ")} kept for your next shift` : ""}`
          : petition
            ? "Return or keep your packets, then check out"
            : "Check out",
    },
    { key: "payout", label: "Payout", done: payout?.done ?? false, at: payout?.at, detail: payout?.detail ?? "Paid in the app after your supervisor approves the shift", ...(payout?.action ? { action: payout.action } : {}) },
  ];
  // Volunteer work has no pay (VOLUNTEERS.md): the shift ends at its review, with no payout step waiting after it.
  if (opts.volunteer) raw.pop();
  let current = false;
  return raw.map(({ done, ...step }) => {
    if (done) return { ...step, state: "done" as const };
    if (!current && !st.cancelled) {
      current = true;
      return { ...step, state: "current" as const };
    }
    return { ...step, state: "todo" as const };
  });
}

// ---------------------------------------------------------------------------
// Actions → the event to append, or why not
// ---------------------------------------------------------------------------

export const CHECK_IN_EARLY_MIN = 60;

/** What a worker logs by hand. On a phone shift "contacts" are conversations reached. */
export type LogUnit = "signatures" | "doors" | "calls" | "contacts";

/** The event each counted entry writes, and the work types it belongs to. */
const COUNTED_WORK: Record<"SIGNATURE_SUBMITTED" | "DOOR_KNOCK" | "CALL" | "CONTACT", ReadonlyArray<ShiftFacts["workType"]>> = {
  SIGNATURE_SUBMITTED: ["PETITION"],
  DOOR_KNOCK: ["CANVASS"],
  CALL: ["PHONE"],
  CONTACT: ["CANVASS", "PHONE"],
};
const LOG_EVENT: Record<LogUnit, keyof typeof COUNTED_WORK> = { signatures: "SIGNATURE_SUBMITTED", doors: "DOOR_KNOCK", calls: "CALL", contacts: "CONTACT" };

export const CONVERSATIONS_OVER_CALLS = "Conversations can't be more than calls made. Log the calls first.";

/** Why this kind of work can't go on this shift, or null. */
function wrongWork(type: keyof typeof COUNTED_WORK, workType: ShiftFacts["workType"]): string | null {
  if (COUNTED_WORK[type].includes(workType)) return null;
  if (type === "SIGNATURE_SUBMITTED") return "Signatures are for petition shifts.";
  if (type === "DOOR_KNOCK") return "Doors are for canvass shifts.";
  if (type === "CALL") return "Calls are for phone banking shifts.";
  return "Contacts are for canvass and phone banking shifts.";
}

export type WorkerAction =
  | { kind: "check_in"; location: LocationCheck }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "log"; unit: LogUnit; count: number; area?: { lat: number; lng: number } }
  | { kind: "undo_signature" }
  /** `consent`: the version of the words the worker saw when turning it on (a page saved offline may show older ones). */
  | { kind: "share_area"; on: boolean; consent?: number }
  | { kind: "return_packet"; packetId: string; sheetsReturned: number; signatures: number }
  | { kind: "hold_packet"; packetId: string }
  | { kind: "app_counts"; app: CanvassApp; doors: number; contacts: number }
  | { kind: "check_out" }
  | { kind: "cancel"; reason: string };

/** The most an app's shift totals can be: a typo past this is refused rather than recorded. */
export const APP_COUNT_MAX = 5000;

export type SupervisorAction =
  | { kind: "packet_pickup"; packetId: string; sheets: number }
  | { kind: "batch_count"; reviewed: number; accepted: number; rejected: number; exceptions: string | null }
  | { kind: "closeout"; status: "APPROVED" | "REJECTED"; reason: string | null }
  | { kind: "cancel"; reason: string };

export type Outcome =
  | { ok: true; event: { type: string; payload: Record<string, unknown> } | null; closeout?: { status: "APPROVED" | "REJECTED"; reason: string | null }; status?: ShiftFacts["status"] }
  | { ok: false; reason: string };

const no = (reason: string): Outcome => ({ ok: false, reason });

export function workerAction(s: ShiftFacts, a: WorkerAction, now: Date): Outcome {
  const st = shiftState(s);
  if (st.cancelled) return no("This shift was cancelled.");
  const active = !!st.checkedInAt && !st.checkedOutAt;
  switch (a.kind) {
    case "check_in": {
      if (st.checkedInAt) return no("You're already checked in.");
      const opens = new Date(s.startsAt.getTime() - CHECK_IN_EARLY_MIN * 60_000);
      if (now < opens) return no(`Check-in opens ${CHECK_IN_EARLY_MIN} minutes before the shift starts.`);
      if (now > s.endsAt) return no("This shift has already ended.");
      const payload = a.location.checked ? { atStaging: a.location.atStaging, distance: a.location.distance } : { locationChecked: false };
      return { ok: true, event: { type: "CHECK_IN", payload }, status: "ACTIVE" };
    }
    case "pause":
      if (!active) return no("You're not on shift.");
      if (st.paused) return no("You're already on a break.");
      return { ok: true, event: { type: "PAUSE_START", payload: { reason: "break" } } };
    case "resume":
      if (!st.paused) return no("You're not on a break.");
      return { ok: true, event: { type: "PAUSE_END", payload: {} } };
    case "log": {
      if (!active) return no("Check in before logging work.");
      if (st.paused) return no("End your break before logging work.");
      if (!Number.isInteger(a.count) || a.count < 1 || a.count > 500) return no("Enter a count from 1 to 500.");
      if (!Object.hasOwn(LOG_EVENT, a.unit)) return no("Pick what to log.");
      const type = LOG_EVENT[a.unit];
      const wrong = wrongWork(type, s.workType);
      if (wrong) return no(wrong);
      // Every conversation was a call: paid per conversation, the count can't run ahead of the dials logged.
      if (s.workType === "PHONE" && type === "CONTACT" && st.contacts + a.count > st.calls) return no(CONVERSATIONS_OVER_CALLS);
      // The area rides along only while the worker shares it, snapped to its grid cell (whatever the phone sent).
      const area = a.unit === "signatures" && st.sharingArea ? snapArea(a.area) : null;
      return { ok: true, event: { type, payload: area ? { count: a.count, area } : { count: a.count } } };
    }
    case "share_area":
      // Opt-in, one shift at a time (Caden, Nov 21). Each change is its own event: the record of consent.
      if (!st.checkedInAt || st.checkedOutAt) return no("Area sharing is for while you're on shift.");
      if (s.workType !== "PETITION") return no("Area sharing is for petition shifts.");
      if (a.on === st.sharingArea) return no(a.on ? "You're already sharing your area." : "You're not sharing your area.");
      // Agreeing is to the words the worker read: a page showing older ones (saved for offline) can't record the new version.
      if (a.on && a.consent !== AREA_CONSENT_VERSION) return no("The words about sharing your area have changed. Reload the page to read them, then turn it on.");
      // An "off" agrees to nothing, so it names no version: it may end an "on" given under earlier words.
      return { ok: true, event: { type: "LOCATION_SHARING", payload: a.on ? { on: true, consent: AREA_CONSENT_VERSION } : { on: false } } };
    case "undo_signature":
      // Takes one signature off the counter, as a new entry: the +1s themselves stay in the record.
      if (!active) return no("Check in before changing your count.");
      if (st.paused) return no("End your break before changing your count.");
      if (s.workType !== "PETITION") return no("This isn't a petition shift.");
      // A supervisor's entry dated after the take-back's own time isn't before it. The worker's own entries always are
      // (sync places a take-back after them), so a phone clock behind the server's never refuses one the screen shows.
      if (shiftState({ ...s, events: s.events.filter((e) => e.createdAt <= now || !((e.payload ?? {}) as Record<string, unknown>).enteredBy) }).signatures < 1) return no("There's no signature to take back.");
      return { ok: true, event: { type: "SIGNATURE_UNDONE", payload: { count: 1 } } };
    case "return_packet": {
      if (!st.checkedInAt) return no("Check in first.");
      // Packet IDs match regardless of case ("18a" is packet 18A). A packet kept for the next shift can still be returned here (that undoes the keep).
      const packetId = [...st.packetsOut, ...st.packetsHeld].find((p) => samePacket(p, a.packetId));
      if (!packetId) return no("That packet isn't checked out to you on this shift.");
      if (!Number.isInteger(a.sheetsReturned) || a.sheetsReturned < 0 || a.sheetsReturned > 1000) return no("Enter the number of sheets returned.");
      if (!Number.isInteger(a.signatures) || a.signatures < 0 || a.signatures > 10_000) return no("Enter the signatures you're claiming on this packet.");
      return { ok: true, event: { type: "PACKET_RETURN", payload: { packetId, sheetsReturned: a.sheetsReturned, signatures: a.signatures } } };
    }
    case "hold_packet": {
      // The packet stays in the worker's hands for their next shift on this
      // job (C4.5): it comes back out at that shift's check-in.
      if (!st.checkedInAt) return no("Check in first.");
      const packetId = st.packetsOut.find((p) => samePacket(p, a.packetId));
      if (!packetId) return no("That packet isn't checked out to you on this shift.");
      return { ok: true, event: { type: "PACKET_HELD", payload: { packetId } } };
    }
    case "app_counts": {
      // The app's totals come at the end of the day, on shift or after checking out, until the shift is reviewed.
      if (!st.checkedInAt) return no("Check in first.");
      if (st.closeout) return no("This shift has been reviewed. Ask your supervisor to correct the totals.");
      if (st.paused) return no("End your break before entering totals.");
      if (s.workType !== "CANVASS") return no("App totals are for canvass shifts.");
      if (!s.canvassApp) return no("This job doesn't use a canvassing app.");
      if (a.app !== s.canvassApp) return no(`This job's work runs in ${appLabel(s.canvassApp)}. Reload the shift and try again.`);
      if (!Number.isInteger(a.doors) || a.doors < 0 || a.doors > APP_COUNT_MAX || !Number.isInteger(a.contacts) || a.contacts < 0 || a.contacts > APP_COUNT_MAX) return no(`Enter the app's totals as whole numbers from 0 to ${APP_COUNT_MAX}.`);
      if (a.contacts > a.doors) return no("Contacts can't be more than doors.");
      return { ok: true, event: { type: "APP_COUNTS", payload: { app: a.app, doors: a.doors, contacts: a.contacts } } };
    }
    case "check_out":
      if (!active) return no("You're not on shift.");
      if (st.paused) return no("End your break before checking out.");
      if (st.packetsOut.length) return no(`Return packet ${st.packetsOut.join(", ")} before checking out.`);
      return { ok: true, event: { type: "CHECK_OUT", payload: {} }, status: "COMPLETED" };
    case "cancel":
      if (st.checkedInAt) return no("You can't cancel a shift you've started.");
      if (now > s.endsAt) return no("This shift has already ended.");
      if (!a.reason.trim()) return no("Say briefly why you're cancelling.");
      return { ok: true, event: { type: "SHIFT_CANCELLED", payload: { by: "WORKER", reason: a.reason.trim().slice(0, 200) } }, status: "CANCELLED" };
  }
}

/** Packet IDs are compared without case: "18a" and "18A" are one packet. */
export const samePacket = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * Supervisor actions. `packetsOutElsewhere` lists packet IDs currently out on
 * other shifts of the same job — a packet can't be in two hands at once.
 */
export function supervisorAction(s: ShiftFacts, a: SupervisorAction, packetsOutElsewhere: string[], now: Date, heldElsewhere: Array<{ packetId: string; shiftId: string; own?: boolean }> = []): Outcome {
  const st = shiftState(s);
  if (st.cancelled) return no("This shift was cancelled.");
  switch (a.kind) {
    case "packet_pickup": {
      const id = a.packetId.trim().toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(id)) return no("Packet IDs are letters, numbers, dots, dashes or underscores (up to 40).");
      if (!st.checkedInAt) return no("The worker must check in before taking packets.");
      if (st.checkedOutAt) return no("The worker has already checked out.");
      if ([...st.packetsOut, ...st.packetsReturned].some((p) => samePacket(p, id))) return no(`Packet ${id} is already recorded on this shift.`);
      if (st.packetsHeld.some((p) => samePacket(p, id))) return no(`Packet ${id} is kept by the worker for their next shift. If they're handing it back now, they return it first.`);
      if (packetsOutElsewhere.some((p) => samePacket(p, id))) return no(`Packet ${id} is still checked out on another shift. Record its return first.`);
      if (!Number.isInteger(a.sheets) || a.sheets < 1 || a.sheets > 1000) return no("Enter the number of sheets in the packet.");
      // A packet a worker kept for their next shift (C4.5): their own comes out as carried from that shift; another worker's is handed over in person, and the record says whose it was.
      const taken = heldElsewhere.find((h) => samePacket(h.packetId, id));
      return { ok: true, event: { type: "PACKET_PICKUP", payload: { packetId: id, sheets: a.sheets, ...(taken ? (taken.own ? { carriedFrom: taken.shiftId } : { takenFrom: taken.shiftId }) : {}) } } };
    }
    case "batch_count": {
      if (s.workType !== "PETITION") return no("Batch counts are for petition shifts.");
      if (!st.checkedOutAt) return no("Count the batch after the worker checks out.");
      const ints = [a.reviewed, a.accepted, a.rejected];
      if (!ints.every((n) => Number.isInteger(n) && n >= 0 && n <= 100_000)) return no("Counts must be whole numbers.");
      if (a.accepted + a.rejected !== a.reviewed) return no("Accepted plus rejected must equal reviewed.");
      return {
        ok: true,
        event: {
          type: "BATCH_COUNT",
          payload: { reviewed: a.reviewed, accepted: a.accepted, rejected: a.rejected, ...(a.exceptions ? { exceptions: a.exceptions.slice(0, 500) } : {}) },
        },
      };
    }
    case "closeout": {
      if (!st.checkedOutAt) return no("Review the shift after the worker checks out.");
      if (st.packetsOut.length) return no(`Packet ${st.packetsOut.join(", ")} hasn't been returned.`);
      if (a.status === "REJECTED" && !a.reason?.trim()) return no("Give the worker a reason when a shift isn't approved.");
      return { ok: true, event: null, closeout: { status: a.status, reason: a.reason?.trim().slice(0, 500) || null } };
    }
    case "cancel":
      if (st.checkedInAt) return no("This shift has started; review it instead.");
      // After the end an unstarted shift is a no-show; cancelling can't erase it.
      if (now > s.endsAt) return no("This shift has already ended.");
      if (!a.reason.trim()) return no("Give the worker a reason.");
      return { ok: true, event: { type: "SHIFT_CANCELLED", payload: { by: "ORGANIZATION", reason: a.reason.trim().slice(0, 200) } }, status: "CANCELLED" };
  }
}

/**
 * How many of the worker's take-backs take a signature, read in time order with the tally's never-below-none rule
 * (shiftState): a take-back with no signature before it takes nothing.
 */
export function takeBacksThatCount(events: Array<Pick<FieldEvent, "type" | "payload" | "createdAt">>): number {
  let signatures = 0;
  let taking = 0;
  for (const e of [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const n = num(((e.payload ?? {}) as Record<string, unknown>).count) || 1;
    if (e.type === "SIGNATURE_SUBMITTED") signatures += n;
    else if (e.type === "SIGNATURE_UNDONE" && signatures > 0) {
      signatures = Math.max(0, signatures - n);
      taking++;
    }
  }
  return taking;
}

/**
 * A correction that would leave one of the worker's take-backs with nothing to take back (a +1 moved after it, or the
 * count it followed lowered) would quietly bring that signature back. Judged before and after, so a shift whose record
 * already has such a take-back can still be corrected otherwise.
 */
function takeBackProblem(before: FieldEvent[], after: FieldEvent[]): string | null {
  return takeBacksThatCount(after) < takeBacksThatCount(before) ? "The worker took a signature back after this; it would have nothing left to take back." : null;
}

// ---------------------------------------------------------------------------
// Supervisor corrections (M7) — new events that supersede, never edits
// ---------------------------------------------------------------------------

/** Events a supervisor may enter on a worker's behalf. */
export const ENTERABLE = ["CHECK_IN", "CHECK_OUT", "PAUSE_START", "PAUSE_END", "SIGNATURE_SUBMITTED", "DOOR_KNOCK", "CALL", "CONTACT", "PACKET_RETURN"] as const;
export type EnterableType = (typeof ENTERABLE)[number];
/** An entered or corrected time must fall inside the shift ± this. */
export const CORRECTION_WINDOW_MS = 2 * 3_600_000;
const COUNTED = new Set(Object.keys(COUNTED_WORK));

export type CorrectionAction =
  | { kind: "correct_event"; eventId: string; at?: Date; count?: number; sheetsReturned?: number; signatures?: number; doors?: number; contacts?: number; reason: string }
  | { kind: "enter_event"; type: EnterableType; at: Date; count?: number; packetId?: string; sheetsReturned?: number; signatures?: number; reason: string };

export type CorrectionOutcome =
  | { ok: true; event: { type: string; payload: Record<string, unknown>; createdAt: Date } }
  | { ok: false; reason: string };

const noC = (reason: string): CorrectionOutcome => ({ ok: false, reason });
const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * Why a timeline (events already corrected) can't have happened, or null:
 * one check-in, nothing before it or after check-out, breaks alternate,
 * packets return after they went out and before check-out.
 */
export function timelineProblem(events: FieldEvent[], s: Pick<ShiftFacts, "startsAt" | "endsAt" | "workType">): string | null {
  const sorted = [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let checkIn: Date | null = null;
  let checkOut: Date | null = null;
  let paused = false;
  const out = new Set<string>();
  const held = new Set<string>();
  let calls = 0;
  let conversations = 0;
  for (const e of sorted) {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case "CHECK_IN":
        if (checkIn) return "That would make two check-ins.";
        checkIn = e.createdAt;
        break;
      case "CHECK_OUT":
        if (!checkIn) return "A check-out needs a check-in before it.";
        if (checkOut) return "That would make two check-outs.";
        if (paused) return "The break would still be open at check-out.";
        if (out.size) return `Packet ${[...out].join(", ")} would still be out at check-out.`;
        checkOut = e.createdAt;
        break;
      case "PAUSE_START":
        if (!checkIn || checkOut) return "A break has to start while on shift.";
        if (paused) return "That would start a break during a break.";
        paused = true;
        break;
      case "PAUSE_END":
        if (!paused) return "That would end a break that hadn't started.";
        paused = false;
        break;
      case "SIGNATURE_SUBMITTED":
      case "DOOR_KNOCK":
      case "CALL":
      case "CONTACT": {
        if (!checkIn || checkOut) return "Work has to be logged while on shift.";
        if (!intIn(p.count, 1, 500)) return "Counts are whole numbers from 1 to 500.";
        const wrong = wrongWork(e.type, s.workType);
        if (wrong) return wrong;
        if (e.type === "CALL") calls += p.count as number;
        if (e.type === "CONTACT") conversations += p.count as number;
        break;
      }
      // LOCATION_SHARING isn't checked here on purpose: it isn't work, and what staff see depends only on whether a
      // check-out exists (visibleArea), so a corrected time can't show more; refusing would only block real corrections.
      case "SIGNATURE_UNDONE":
        // A worker's take-back has to stay on shift (whether it still has a signature before it is takeBacksThatCount's).
        if (!checkIn || checkOut) return "Work has to be logged while on shift.";
        if (s.workType !== "PETITION") return "Signatures are for petition shifts.";
        break;
      case "APP_COUNTS":
        if (!checkIn) return "App totals need a shift that started.";
        if (s.workType !== "CANVASS") return "App totals are for canvass shifts.";
        if (!intIn(p.doors, 0, APP_COUNT_MAX) || !intIn(p.contacts, 0, APP_COUNT_MAX)) return `App totals are whole numbers from 0 to ${APP_COUNT_MAX}.`;
        if ((p.contacts as number) > (p.doors as number)) return "Contacts can't be more than doors.";
        break;
      case "PACKET_PICKUP":
        // A packet carried in from the worker's last shift (C4.5) is written at check-in, so a corrected check-in time may land after it.
        if (p.carriedFrom ? !!checkOut : !checkIn || checkOut) return "A packet can only go out while on shift.";
        if (typeof p.packetId === "string") {
          out.add(p.packetId);
          held.delete(p.packetId);
        }
        break;
      case "PACKET_RETURN": {
        if (!checkIn) return "A packet can't be returned before check-in.";
        const id = typeof p.packetId === "string" ? [...out, ...held].find((x) => samePacket(x, p.packetId as string)) : undefined;
        if (!id) return "That packet wasn't out at that time.";
        if (!intIn(p.sheetsReturned, 0, 1000) || !intIn(p.signatures, 0, 10_000)) return "Enter the sheets returned and the signatures claimed.";
        out.delete(id);
        held.delete(id);
        break;
      }
      case "PACKET_HELD": {
        if (!checkIn) return "A packet can't be kept before check-in.";
        const id = typeof p.packetId === "string" ? [...out].find((x) => samePacket(x, p.packetId as string)) : undefined;
        if (!id) return "That packet wasn't out at that time.";
        out.delete(id);
        held.add(id);
        break;
      }
    }
  }
  // Phone banking: every conversation was a call (pay is per conversation, so it can't run ahead of the dials).
  if (s.workType === "PHONE" && conversations > calls) return CONVERSATIONS_OVER_CALLS;
  return null;
}

/**
 * A supervisor's correction, checked by replaying the shift with it
 * applied. The original is never touched: a `correct_event` becomes a
 * CORRECTION event naming it; an `enter_event` becomes the missing event
 * itself, marked as entered by the supervisor, at the time they state.
 */
/**
 * A corrected or entered time has to be near the scheduled shift. Only the
 * time being set is checked: a worker's own late check-out, recorded as it
 * happened, never blocks correcting something else on the shift.
 */
function windowProblem(at: Date, s: Pick<ShiftFacts, "startsAt" | "endsAt">): string | null {
  const t = at.getTime();
  if (t < s.startsAt.getTime() - CORRECTION_WINDOW_MS || t > s.endsAt.getTime() + CORRECTION_WINDOW_MS) return "That time is more than 2 hours outside the scheduled shift.";
  return null;
}

export function correctionAction(s: ShiftFacts, a: CorrectionAction, signedBy: string, now: Date): CorrectionOutcome {
  if (s.status === "CANCELLED") return noC("This shift was cancelled.");
  const reason = a.reason.trim();
  if (reason.length < 10) return noC("Say why, in at least a few words (the worker sees it).");
  if (reason.length > 500) return noC("Keep the reason under 500 characters.");
  const base = correctedEvents(s);
  if (a.kind === "correct_event") {
    const target = s.events.find((e) => e.id === a.eventId);
    if (!target) return noC("That entry isn't on this shift.");
    const allowed = CORRECTABLE[target.type];
    if (!allowed) return noC("That kind of entry can't be corrected.");
    const fields: Record<string, unknown> = {};
    if (a.count !== undefined) fields.count = a.count;
    if (a.sheetsReturned !== undefined) fields.sheetsReturned = a.sheetsReturned;
    if (a.signatures !== undefined) fields.signatures = a.signatures;
    if (a.doors !== undefined) fields.doors = a.doors;
    if (a.contacts !== undefined) fields.contacts = a.contacts;
    for (const k of Object.keys(fields)) if (!allowed.includes(k)) return noC(`A ${target.type.toLowerCase().replace(/_/g, " ")} entry has no ${k} to correct.`);
    if (a.at && !allowed.includes("at")) return noC("That entry's time can't be changed.");
    if (a.at && a.at.getTime() > now.getTime()) return noC("That time is in the future.");
    const outside = a.at && windowProblem(a.at, s);
    if (outside) return noC(outside);
    if (!a.at && !Object.keys(fields).length) return noC("Change the time or a value.");
    const current = base.find((e) => e.id === a.eventId);
    if (!current) return noC("That entry was rejected and can't be corrected.");
    const changed = (!a.at || a.at.getTime() === current.createdAt.getTime()) && Object.entries(fields).every(([k, v]) => ((current.payload ?? {}) as Record<string, unknown>)[k] === v);
    if (changed) return noC("That's what the entry already says.");
    const replay = base.map((e) => (e.id === a.eventId ? { ...e, createdAt: a.at ?? e.createdAt, payload: { ...((e.payload ?? {}) as Record<string, unknown>), ...fields } } : e));
    const problem = timelineProblem(replay, s) ?? takeBackProblem(base, replay);
    if (problem) return noC(problem);
    return { ok: true, event: { type: "CORRECTION", payload: { supersedesEventId: a.eventId, signedBy, reason, ...(a.at ? { at: a.at.toISOString() } : {}), ...fields }, createdAt: now } };
  }
  if (!(ENTERABLE as readonly string[]).includes(a.type)) return noC("That kind of entry can't be entered.");
  if (a.at.getTime() > now.getTime()) return noC("That time is in the future.");
  const outside = windowProblem(a.at, s);
  if (outside) return noC(outside);
  const payload: Record<string, unknown> = { enteredBy: signedBy, reason };
  if (COUNTED.has(a.type)) payload.count = a.count;
  if (a.type === "PACKET_RETURN") {
    if (typeof a.packetId !== "string" || !a.packetId.trim()) return noC("Which packet?");
    payload.packetId = a.packetId.trim().toUpperCase();
    payload.sheetsReturned = a.sheetsReturned;
    payload.signatures = a.signatures;
  }
  if (a.type === "CHECK_IN") payload.locationChecked = false;
  const entered: FieldEvent = { type: a.type, payload, actorId: signedBy, createdAt: a.at };
  const problem = timelineProblem([...base, entered], s) ?? takeBackProblem(base, [...base, entered]);
  if (problem) return noC(problem);
  return { ok: true, event: { type: a.type, payload, createdAt: a.at } };
}

// ---------------------------------------------------------------------------
// Check-in location — compared, then discarded
// ---------------------------------------------------------------------------

/** The check-in radius when the shift's staging point isn't one of the job's own (C4.2: each point sets its own). */
export const STAGING_RADIUS_M = 250;
export type LocationCheck =
  | { checked: false }
  | { checked: true; atStaging: boolean; distance: string };

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * The only thing stored about where the worker was: a yes/no and a band
 * ("under 250 m", "250 m – 1 km", "over 1 km", with the point's own radius
 * in place of 250 m).
 */
export function locationCheck(
  staging: { lat: number | null; lng: number | null; radiusM?: number },
  device: { lat: number; lng: number } | null
): LocationCheck {
  if (!device || staging.lat === null || staging.lng === null) return { checked: false };
  if (!isLatLng(device.lat, device.lng)) return { checked: false };
  const radius = staging.radiusM ?? STAGING_RADIUS_M;
  const d = distanceMeters({ lat: staging.lat, lng: staging.lng }, device);
  const near = `under ${radius} m`;
  const far = radius < 1000 ? "over 1 km" : `over ${radius} m`;
  return { checked: true, atStaging: d <= radius, distance: d <= radius ? near : radius < 1000 && d <= 1000 ? `${radius} m – 1 km` : far };
}

const isLatLng = (lat: unknown, lng: unknown) =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/** Shifts that overlap [startsAt, endsAt). Cancelled shifts never conflict. */
export function findConflicts<T extends { startsAt: Date; endsAt: Date; status: string }>(
  shift: { startsAt: Date; endsAt: Date },
  existing: T[]
): T[] {
  return existing.filter((e) => e.status !== "CANCELLED" && e.startsAt < shift.endsAt && shift.startsAt < e.endsAt);
}

export interface TurfPolygon {
  type: "Polygon";
  coordinates: [number, number][][];
}

/** Accepts a GeoJSON Polygon: one closed ring of 4–500 [lng, lat] points. */
export function readTurf(v: unknown): TurfPolygon | null {
  const o = obj(v);
  if (o.type !== "Polygon" || !Array.isArray(o.coordinates) || o.coordinates.length !== 1) return null;
  const ring = o.coordinates[0];
  if (!Array.isArray(ring) || ring.length < 4 || ring.length > 500) return null;
  if (!ring.every((p) => Array.isArray(p) && p.length === 2 && isLatLng(p[1], p[0]))) return null;
  const [first, last] = [ring[0], ring[ring.length - 1]];
  if (first[0] !== last[0] || first[1] !== last[1]) return null;
  return { type: "Polygon", coordinates: [ring.map((p: number[]) => [p[0], p[1]] as [number, number])] };
}

export interface ShiftInput {
  startsAt: Date;
  endsAt: Date;
  stagingLocation: string | null;
  stagingLat: number | null;
  stagingLng: number | null;
  supervisorId: string | null;
  turfArea: TurfPolygon | null;
}

/**
 * Validates the schedule form. Times arrive as ISO strings (the browser
 * converts the organizer's local time), so the server never guesses a zone.
 */
export function validateShift(raw: Record<string, unknown>, job: { startsAt: Date | null; endsAt: Date | null }): Validated<ShiftInput> {
  const errors: Record<string, string> = {};
  const t = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");
  const when = (k: string, label: string) => {
    const d = new Date(t(k));
    if (!t(k) || Number.isNaN(d.getTime())) {
      errors[k] = `${label} is required.`;
      return null;
    }
    return d;
  };
  const startsAt = when("startsAt", "Start time");
  const endsAt = when("endsAt", "End time");
  if (startsAt && endsAt) {
    const hours = (endsAt.getTime() - startsAt.getTime()) / 3_600_000;
    if (hours <= 0) errors.endsAt = "The shift must end after it starts.";
    else if (hours > 14) errors.endsAt = "Shifts can be at most 14 hours.";
    const day = (d: Date) => d.toISOString().slice(0, 10);
    // Job dates are calendar days; allow the shift's local day to straddle UTC.
    if (job.startsAt && day(new Date(startsAt.getTime() + 14 * 3_600_000)) < day(job.startsAt)) errors.startsAt = "That's before the job starts.";
    if (job.endsAt && day(new Date(startsAt.getTime() - 14 * 3_600_000)) > day(job.endsAt)) errors.startsAt = "That's after the job ends.";
  }
  const stagingLocation = t("stagingLocation").replace(/\s+/g, " ") || null;
  if (stagingLocation && stagingLocation.length > 200) errors.stagingLocation = "Keep the staging location under 200 characters.";
  const [latS, lngS] = [t("stagingLat"), t("stagingLng")];
  let stagingLat: number | null = null;
  let stagingLng: number | null = null;
  if (latS || lngS) {
    const [lat, lng] = [Number(latS), Number(lngS)];
    if (!latS || !lngS || !isLatLng(lat, lng)) errors.stagingLat = "Pick the staging point on the map, or leave it empty.";
    else [stagingLat, stagingLng] = [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6];
  }
  const supervisorId = t("supervisorId") || null;
  if (supervisorId && !UUID_RE.test(supervisorId)) errors.supervisorId = "Pick a supervisor.";
  let turfArea: TurfPolygon | null = null;
  if (t("turfArea")) {
    try {
      turfArea = readTurf(JSON.parse(t("turfArea")));
    } catch {
      turfArea = null;
    }
    if (!turfArea) errors.turfArea = "Draw the turf with at least three points, or clear it.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { startsAt: startsAt!, endsAt: endsAt!, stagingLocation, stagingLat, stagingLng, supervisorId, turfArea } };
}

// ---------------------------------------------------------------------------
// Turf marks — the worker's own pins and day turf (append-only NOTE events)
// ---------------------------------------------------------------------------

export const PIN_CATEGORIES = [
  { value: "good_spot", label: "Good spot", color: "#4a7a2e" },
  { value: "covered", label: "Covered", color: "#4b7bb5" },
  { value: "come_back", label: "Come back", color: "#b7791f" },
  { value: "do_not_knock", label: "Don't knock", color: "#b42318" },
  { value: "note", label: "Note", color: "#5b5f66" },
] as const;
export type PinCategory = (typeof PIN_CATEGORIES)[number]["value"];
export const MAX_PINS = 200;
/** Append-only means removals add events too: cap the total per shift. */
export const MAX_TURF_EVENTS = 1000;
export const MAX_DAY_TURF_EVENTS = 50;

export interface TurfPin {
  id: string;
  lat: number;
  lng: number;
  category: PinCategory;
  label: string | null;
  at: Date;
}

/**
 * Current pins and the worker's own day turf, replayed from NOTE events:
 * {kind:"pin"} adds, {kind:"unpin"} removes, {kind:"day_turf"} sets (latest
 * wins; polygon null clears). Nothing is ever edited or deleted.
 */
export function turfMarks(events: FieldEvent[]): { pins: TurfPin[]; dayTurf: TurfPolygon | null } {
  const pins = new Map<string, TurfPin>();
  let dayTurf: TurfPolygon | null = null;
  for (const e of [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (e.type !== "NOTE") continue;
    const p = obj(e.payload);
    if (p.kind === "pin" && typeof p.pinId === "string" && isLatLng(p.lat, p.lng) && PIN_CATEGORIES.some((c) => c.value === p.category)) {
      pins.set(p.pinId, { id: p.pinId, lat: p.lat as number, lng: p.lng as number, category: p.category as PinCategory, label: typeof p.label === "string" ? p.label : null, at: e.createdAt });
    } else if (p.kind === "unpin" && typeof p.pinId === "string") {
      pins.delete(p.pinId);
    } else if (p.kind === "day_turf") {
      dayTurf = p.polygon === null ? null : readTurf(p.polygon);
    }
  }
  return { pins: [...pins.values()], dayTurf };
}

export type TurfAction =
  | { kind: "pin"; pinId: string; lat: number; lng: number; category: string; label: string | null }
  | { kind: "unpin"; pinId: string }
  | { kind: "day_turf"; polygon: unknown };

/**
 * Pins and day turf are for the day of the shift: from when check-in opens
 * until six hours after it ends, and never once the shift is reviewed.
 */
export function turfMarksClosed(s: ShiftFacts, now: Date): string | null {
  const st = shiftState(s);
  if (st.cancelled) return "This shift was cancelled.";
  if (st.closeout) return "This shift has been reviewed; its turf is closed.";
  if (now.getTime() < s.startsAt.getTime() - CHECK_IN_EARLY_MIN * 60_000) return "You can mark turf from an hour before the shift.";
  if (now.getTime() > s.endsAt.getTime() + 6 * 3_600_000) return "Turf marks close six hours after the shift ends.";
  return null;
}

export function turfAction(s: ShiftFacts, a: TurfAction, now: Date): Outcome {
  const closed = turfMarksClosed(s, now);
  if (closed) return no(closed);
  const notes = s.events.filter((e) => e.type === "NOTE");
  // Only additions count against the cap: removing a wrong pin or clearing
  // a wrong turf must always work (removals need a live mark, so they're bounded).
  const adding = a.kind === "pin" || (a.kind === "day_turf" && a.polygon !== null);
  if (adding && notes.length >= MAX_TURF_EVENTS) return no("This shift has reached its limit of turf changes.");
  const marks = turfMarks(s.events);
  switch (a.kind) {
    case "pin": {
      if (!isLatLng(a.lat, a.lng)) return no("Tap the map to place the pin.");
      if (!PIN_CATEGORIES.some((c) => c.value === a.category)) return no("Pick what the pin marks.");
      if (marks.pins.length >= MAX_PINS) return no(`Up to ${MAX_PINS} pins per shift.`);
      if (a.label !== null && typeof a.label !== "string") return no("Pin notes must be text.");
      const label = a.label?.trim().replace(/\s+/g, " ").slice(0, 80) || null;
      return {
        ok: true,
        event: { type: "NOTE", payload: { kind: "pin", pinId: a.pinId, lat: Math.round(a.lat * 1e6) / 1e6, lng: Math.round(a.lng * 1e6) / 1e6, category: a.category, label } },
      };
    }
    case "unpin":
      if (!marks.pins.some((p) => p.id === a.pinId)) return no("That pin is already gone.");
      return { ok: true, event: { type: "NOTE", payload: { kind: "unpin", pinId: a.pinId } } };
    case "day_turf": {
      if (s.campaignTurf) return no("The campaign assigned this shift's turf.");
      if (notes.filter((e) => obj(e.payload).kind === "day_turf").length >= MAX_DAY_TURF_EVENTS) return no("You've redrawn this shift's turf too many times.");
      if (a.polygon === null) return marks.dayTurf ? { ok: true, event: { type: "NOTE", payload: { kind: "day_turf", polygon: null } } } : no("There's no turf to clear.");
      const poly = readTurf(a.polygon);
      if (!poly) return no("Draw at least three corners.");
      return { ok: true, event: { type: "NOTE", payload: { kind: "day_turf", polygon: poly } } };
    }
    default:
      return no("Unknown turf action.");
  }
}
