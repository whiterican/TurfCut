import { db } from "@/lib/db";
import { orgHasRelationship } from "@/lib/political-fit-data";
import {
  DEFAULT_SHARING,
  sameSharing,
  SHARING_TEXT_VERSION,
  sharingFromRow,
  sharingToRow,
  validateSharing,
  type SharingChoices,
  type Viewer,
} from "@/lib/sharing";

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** Whether a save leaves the volunteer audience out entirely (not set to something invalid: that is refused). */
const volunteerOmitted = (raw: unknown) => record(record(raw)?.audiences)?.volunteer === undefined;
const withVolunteer = (raw: unknown, v: string) => {
  const r = record(raw) ?? {};
  return { ...r, audiences: { ...(record(r.audiences) ?? {}), volunteer: v } };
};

export interface LoadedSharing {
  choices: SharingChoices;
  /** null = never saved: the choices are DEFAULT_SHARING. */
  version: number | null;
  savedAt: Date | null;
  /**
   * Saved under today's sharing wording. False when never saved, or saved
   * before the wording changed (SHARING_TEXT_VERSION): the worker is asked
   * again, and their saved choices stay in force meanwhile.
   */
  current: boolean;
}

/** The latest saved choices, or the defaults when the worker never saved any. */
export async function loadSharing(workerId: string): Promise<LoadedSharing> {
  const row = await db().workerSharing.findFirst({ where: { workerId }, orderBy: { version: "desc" } });
  return row
    ? { choices: sharingFromRow(row), version: row.version, savedAt: row.createdAt, current: row.consentTextVersion === SHARING_TEXT_VERSION }
    : { choices: DEFAULT_SHARING, version: null, savedAt: null, current: false };
}

export type SaveSharingResult =
  /**
   * changed: a version was appended. sameForOrgs: it holds the choices
   * already in effect (a first save of the defaults, or the same choices
   * under a newer wording), so it records a confirmation and nothing changes
   * for organizations.
   */
  | { ok: true; changed: boolean; version: number; sameForOrgs?: boolean }
  | { ok: false; errors: Record<string, string> };

/**
 * Whether a refused confirmation (stale) was already done: the latest save
 * is under today's wording and holds the choices the screen showed (a
 * double press, or the same choices confirmed in two tabs).
 */
export async function alreadyConfirmed(workerId: string, shown: number | null): Promise<boolean> {
  const latest = await loadSharing(workerId);
  if (!latest.current) return false;
  const shownRow = shown === null ? null : await db().workerSharing.findUnique({ where: { workerId_version: { workerId, version: shown } } });
  if (shown !== null && !shownRow) return false;
  return sameSharing(latest.choices, shownRow ? sharingFromRow(shownRow) : DEFAULT_SHARING);
}

/**
 * Appends a new version. Never updates an existing row. Re-saving the saved
 * choices under the same wording is a no-op; a worker's first save is always
 * recorded, even when it equals the defaults, so "confirmed" and "never
 * looked" stay distinguishable and a wording change asks everyone again.
 *
 * Saves for one worker are serialized with a transaction-scoped advisory
 * lock, so concurrent saves each get the next version in turn. The unique
 * (workerId, version) index is the backstop if anything bypasses this.
 *
 * `expectedVersion` (null = never saved) makes it a confirmation of what a
 * screen showed: refused, writing nothing, when a newer save has landed.
 * `textVersion` is the sharing wording the screen showed: a save from a page
 * drawn before the wording changed is refused, so nobody is recorded as
 * agreeing to words they never saw.
 */
export async function saveSharing(
  workerId: string,
  actorId: string,
  raw: unknown,
  opts: { expectedVersion?: number | null; textVersion?: string } = {}
): Promise<SaveSharingResult> {
  if (opts.textVersion !== undefined && opts.textVersion !== SHARING_TEXT_VERSION) {
    return { ok: false, errors: { reworded: "This page is out of date: how Turfcut explains who sees what has changed since it opened. Nothing was saved. Reload it, read the new wording, then choose again." } };
  }
  // A save that doesn't mention the volunteer audience (a caller from before slice 5b) keeps its saved value, read
  // under the lock below; NOBODY only stands in for it while checking the rest.
  // A screen that claims a wording (textVersion) must send the volunteer choice it showed.
  const omitsVolunteer = opts.textVersion === undefined && volunteerOmitted(raw);
  // Refuse a malformed save before taking the lock.
  const pre = validateSharing(omitsVolunteer ? withVolunteer(raw, "NOBODY") : raw);
  if (!pre.ok) return pre;
  return db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`worker_sharing:${workerId}`}))`;
    const row = await tx.workerSharing.findFirst({ where: { workerId }, orderBy: { version: "desc" } });
    if (opts.expectedVersion !== undefined && (row?.version ?? null) !== opts.expectedVersion) {
      return { ok: false as const, errors: { stale: "Your choices changed since this page opened. Check them, then confirm again." } };
    }
    // A setting the save doesn't mention (read receipts, until C3 puts them
    // on a screen) keeps its saved value, read under the lock.
    const omitsReceipts = !!raw && typeof raw === "object" && (raw as Record<string, unknown>).readReceipts === undefined;
    const kept = omitsReceipts ? { ...pre.value, readReceipts: row?.readReceipts ?? false } : pre.value;
    const choices = omitsVolunteer ? { ...kept, audiences: { ...kept.audiences, volunteer: row?.volunteerAudience ?? DEFAULT_SHARING.audiences.volunteer } } : kept;
    // The choices organizations see right now: the latest save, or the defaults.
    const sameChoices = sameSharing(row ? sharingFromRow(row) : DEFAULT_SHARING, choices);
    if (row && sameChoices && row.consentTextVersion === SHARING_TEXT_VERSION) {
      return { ok: true as const, changed: false, version: row.version };
    }
    const version = (row?.version ?? 0) + 1;
    await tx.workerSharing.create({
      data: { workerId, version, ...sharingToRow(choices), consentTextVersion: SHARING_TEXT_VERSION, actorId },
    });
    // Records that the worker chose, and the version; the choices are in the row.
    await tx.auditEvent.create({
      data: {
        actorId,
        action: "sharing.saved",
        entityType: "Worker",
        entityId: workerId,
        metadata: { version, consentTextVersion: SHARING_TEXT_VERSION },
      },
    });
    return { ok: true as const, changed: true, version, sameForOrgs: sameChoices };
  });
}

/**
 * How an organization's staff member counts as a viewer of this worker. A
 * closed account shows nothing to anyone (M7), whatever its saved choices.
 */
export async function orgViewer(workerId: string, orgId: string): Promise<Viewer> {
  const [org, worker, relationship] = await Promise.all([
    db().organization.findUnique({ where: { id: orgId }, select: { approved: true } }),
    db().worker.findUnique({ where: { id: workerId }, select: { closedAt: true } }),
    orgHasRelationship(workerId, orgId),
  ]);
  if (!worker || worker.closedAt) return { kind: "public" };
  return { kind: "org", approved: org?.approved ?? false, relationship };
}
