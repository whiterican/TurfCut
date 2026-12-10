/**
 * Offline field day (M6): the rules for actions a worker's phone saved
 * while it had no signal. Pure functions — no database access; usable on
 * the phone too (the queue checks shapes before saving).
 *
 * - Each action carries the phone's id for it (clientId) and the phone's
 *   clock when it happened. On sync the phone also sends its clock "now";
 *   the server corrects every time by the difference, so a phone whose
 *   clock is wrong still records the right times.
 * - A corrected time can't be in the future, can't be older than 24 hours
 *   (owner decision, M6 — older work goes to a supervisor), and a batch is
 *   kept in the order the phone recorded it.
 * - Check-in location is decided on the phone: only "at staging: yes/no"
 *   and a rough distance band are ever sent. The position itself is never
 *   saved, not even while waiting to sync.
 */
import { locationCheck, snapArea, type LocationCheck, type WorkerAction } from "@/lib/field-day";
import { isCanvassApp } from "@/lib/job-tools";
import { MAX_RADIUS_M, MIN_RADIUS_M } from "@/lib/job-launch";

export const MAX_OFFLINE_MS = 24 * 3_600_000;
/** Older than this when it reached the server = recorded offline. */
export const LIVE_WINDOW_MS = 2 * 60_000;
/** Allowed clock slack into the future after correction. */
export const FUTURE_SLACK_MS = 2 * 60_000;
export const MAX_BATCH = 200;

/** The field actions a phone may queue (cancelling needs a connection). */
export type QueuedKind = QueuedAction["action"]["kind"];

export interface QueuedAction {
  clientId: string;
  /** Phone clock when it happened, ms since epoch. */
  at: number;
  action: Exclude<WorkerAction, { kind: "cancel" }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : NaN);
/**
 * The check-in radius a band was made with (lib/field-day locationCheck:
 * "under R m", "R m – 1 km", "over R m" for a radius of 1 km or more, or
 * "over 1 km"), or null for anything else. The server confirms it against
 * the shift's own staging point, so the number is never the phone's word.
 */
export function bandRadius(distance: unknown): { radius: number | null; near: boolean } | null {
  if (typeof distance !== "string") return null;
  let m = /^under (\d{2,4}) m$/.exec(distance);
  if (m) return { radius: Number(m[1]), near: true };
  m = /^(\d{2,3}) m – 1 km$/.exec(distance);
  if (m) return { radius: Number(m[1]), near: false };
  m = /^over (\d{4}) m$/.exec(distance);
  if (m) return { radius: Number(m[1]), near: false };
  if (distance === "over 1 km") return { radius: null, near: false };
  return null;
}

/** A staging check the phone made: yes/no plus a band that agrees with it — never a position. */
export function readLocationCheck(v: unknown): LocationCheck | null {
  const o = obj(v);
  if (o.checked === false) return { checked: false };
  if (o.checked === true && typeof o.atStaging === "boolean") {
    const band = bandRadius(o.distance);
    // The band must be one locationCheck makes, with a radius in range, and agree with the yes/no.
    if (!band || (band.radius !== null && (band.radius < MIN_RADIUS_M || band.radius > MAX_RADIUS_M)) || o.atStaging !== band.near) return null;
    return { checked: true, atStaging: o.atStaging, distance: o.distance as string };
  }
  return null;
}

/** Validates one queued action from the phone (anything else is refused). */
export function readQueued(raw: unknown): QueuedAction | null {
  const o = obj(raw);
  if (typeof o.clientId !== "string" || !UUID.test(o.clientId)) return null;
  if (typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
  const a = obj(o.action);
  let action: QueuedAction["action"];
  switch (a.kind) {
    case "check_in": {
      const location = readLocationCheck(a.location);
      if (!location) return null;
      action = { kind: "check_in", location };
      break;
    }
    case "pause":
    case "resume":
    case "check_out":
    case "undo_signature":
      action = { kind: a.kind };
      break;
    case "log":
      if (a.unit !== "signatures" && a.unit !== "doors" && a.unit !== "calls" && a.unit !== "contacts") return null;
      {
        // A malformed area is dropped, not the signature: the count matters more than where.
        const area = a.unit === "signatures" ? snapArea(a.area) : null;
        action = area ? { kind: "log", unit: a.unit, count: int(a.count), area } : { kind: "log", unit: a.unit, count: int(a.count) };
      }
      break;
    case "share_area":
      if (typeof a.on !== "boolean") return null;
      action = Number.isInteger(a.consent) ? { kind: "share_area", on: a.on, consent: a.consent as number } : { kind: "share_area", on: a.on };
      break;
    case "return_packet":
      if (typeof a.packetId !== "string" || a.packetId.length > 40) return null;
      action = { kind: "return_packet", packetId: a.packetId, sheetsReturned: int(a.sheetsReturned), signatures: int(a.signatures) };
      break;
    case "hold_packet":
      if (typeof a.packetId !== "string" || a.packetId.length > 40) return null;
      action = { kind: "hold_packet", packetId: a.packetId };
      break;
    case "app_counts":
      if (!isCanvassApp(a.app)) return null;
      action = { kind: "app_counts", app: a.app, doors: int(a.doors), contacts: int(a.contacts) };
      break;
    default:
      return null;
  }
  return { clientId: o.clientId.toLowerCase(), at: o.at, action };
}

/** A phone time on the server's clock: shifted by (server now − phone now). */
export function correctTime(at: number, deviceNow: number, serverNow: Date): Date {
  return new Date(at + (serverNow.getTime() - deviceNow));
}

/**
 * Where an accepted action goes on the timeline: its corrected time (never
 * later than now), but always after `lastSaved` — the latest event the
 * shift already has, then each action saved from the batch — so nothing
 * lands in front of recorded work and two actions never share a time. That
 * can put an action a few milliseconds past now; it never goes earlier.
 * Age and future checks use the corrected time itself, before this.
 */
export function placeTime(corrected: Date, lastSaved: Date | null, serverNow: Date): Date {
  const t = Math.min(corrected.getTime(), serverNow.getTime());
  return new Date(lastSaved ? Math.max(t, lastSaved.getTime() + 1) : t);
}

/** Why a corrected time can't be recorded automatically, or null. */
export function timeProblem(t: Date, serverNow: Date): string | null {
  if (t.getTime() > serverNow.getTime() + FUTURE_SLACK_MS) return "This was timed in the future. Check your phone's clock.";
  if (serverNow.getTime() - t.getTime() > MAX_OFFLINE_MS) return "This is from more than 24 hours ago. Ask your supervisor to add it.";
  return null;
}

/** Recorded offline (reached the server well after it happened). */
export const wasOffline = (t: Date, serverNow: Date) => serverNow.getTime() - t.getTime() > LIVE_WINDOW_MS;

/**
 * The at-staging check, on the phone (lib/field-day locationCheck, with
 * the shift's own radius), returning only yes/no and a band. The caller
 * drops the position right after; the server checks the band's radius is
 * the shift's.
 */
export function stagingCheck(staging: { lat: number; lng: number; radiusM?: number } | null, device: { lat: number; lng: number } | null): LocationCheck {
  return locationCheck({ lat: staging?.lat ?? null, lng: staging?.lng ?? null, radiusM: staging?.radiusM }, device);
}
