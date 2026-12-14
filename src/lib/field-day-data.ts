import { Prisma } from "@prisma/client";
import { radiusFor, readLaunch } from "@/lib/job-launch";
import { bandRadius } from "@/lib/offline-sync";
import { readTools } from "@/lib/job-tools";
import { needsReview } from "@/lib/field-view";
import { db } from "@/lib/db";
import { areaMembers } from "@/lib/access-data";
import { ASSIGN_TX, assignProblem, sameTurf } from "@/lib/turf-assign";
import { canScheduleShift, isVolunteer, UUID_RE } from "@/lib/jobs";
import { applyReviewPlan, payLock, planReview, reviewLockProblem, withdrawStalePay } from "@/lib/pay-data";
import { correctTime, placeTime, timeProblem, wasOffline, type QueuedAction } from "@/lib/offline-sync";
import {
  correctedEvents,
  correctionAction,
  readTurf,
  findConflicts,
  samePacket,
  shiftState,
  supervisorAction,
  validateShift,
  workerAction,
  turfAction,
  type CorrectionAction,
  type Outcome,
  type TurfAction,
  type TurfPolygon,
  type ShiftFacts,
  type SupervisorAction,
  type WorkerAction,
} from "@/lib/field-day";

type Tx = Prisma.TransactionClient;
type Result = { ok: true } | { ok: false; reason: string };

const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

/** When the shift's latest CORRECTION event was made, or null (events load oldest first). */
const lastCorrection = (s: { events: { type: string; createdAt: Date }[] }) => s.events.findLast((e) => e.type === "CORRECTION")?.createdAt ?? null;

/** Every shift-scoped page and action loads the same shape. */
const SHIFT_INCLUDE = {
  engagement: {
    select: {
      id: true,
      workerId: true,
      status: true,
      worker: { select: { id: true, displayName: true, profileId: true, payoutsEnabled: true } },
      job: {
        select: {
          id: true,
          orgId: true,
          title: true,
          type: true,
          compensationMethod: true,
          payRateCents: true,
          org: { select: { name: true } },
          supportContacts: true,
          launch: true,
          tools: true,
          jurisdiction: { select: { version: true, rules: true } },
        },
      },
    },
  },
  events: { orderBy: { createdAt: "asc" as const } },
  validations: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.ShiftInclude;

export type LoadedShift = Prisma.ShiftGetPayload<{ include: typeof SHIFT_INCLUDE }>;

export function facts(s: LoadedShift): ShiftFacts {
  return {
    status: s.status,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    workType: s.engagement.job.type,
    events: s.events.map((e) => ({ id: e.id, type: e.type, payload: e.payload, actorId: e.actorId, createdAt: e.createdAt })),
    validations: s.validations.map((v) => ({ workEventId: v.workEventId, status: v.status, reason: v.reason, createdAt: v.createdAt })),
    campaignTurf: s.turfArea !== null,
    canvassApp: readTools(s.engagement.job.tools).canvassApp,
  };
}

export async function loadShift(shiftId: string, tx: Tx | ReturnType<typeof db> = db()) {
  if (!UUID_RE.test(shiftId)) return null;
  return tx.shift.findUnique({ where: { id: shiftId }, include: SHIFT_INCLUDE });
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/** What scheduleShift answers under `errors.startsAt` when the worker already has a shift then. Compare against this, never the words. */
export const SHIFT_OVERLAPS = "Overlaps another shift.";

export async function scheduleShift(
  actor: { profileId: string; orgId: string },
  engagementId: string,
  raw: Record<string, unknown>,
  now = new Date()
): Promise<{ ok: true; shiftId: string } | { ok: false; reason: string; errors?: Record<string, string> }> {
  if (!UUID_RE.test(engagementId)) return { ok: false, reason: "Engagement not found." };
  const e = await db().engagement.findUnique({
    where: { id: engagementId },
    include: { job: { include: { jurisdiction: true } }, worker: { select: { closedAt: true } } },
  });
  if (!e || e.job.orgId !== actor.orgId) return { ok: false, reason: "Engagement not found." };
  if (e.status !== "ACTIVE" && e.status !== "CLAIMED") return { ok: false, reason: "Only hired workers can be scheduled." };
  if (e.worker.closedAt) return { ok: false, reason: "This worker has closed their account." };
  // A closed job stops hiring, not the work: people already hired can still be scheduled (C3.5).
  if (e.job.status !== "PUBLISHED" && e.job.status !== "CLOSED") return { ok: false, reason: "The job isn't open." };
  // Jurisdiction hard stop: a rule change freezes new shifts until re-approved.
  const freeze = canScheduleShift(e.job.jurisdiction, now);
  if (!freeze.ok) return { ok: false, reason: `New shifts are frozen: ${freeze.reasons.join(" ")}` };

  const v = validateShift(raw, e.job);
  if (!v.ok) return { ok: false, reason: "Fix the highlighted fields.", errors: v.errors };
  // A self-launch job has no staging point: check-in records the time only (C4.2).
  if (readLaunch(e.job.launch).mode === "SELF" && (v.value.stagingLat !== null || v.value.stagingLocation)) {
    return { ok: false, reason: "Fix the highlighted fields.", errors: { stagingLat: "This job is self-launch: workers start from wherever they are, so a shift has no staging point." } };
  }
  if (v.value.endsAt <= now) return { ok: false, reason: "That shift is already over.", errors: { endsAt: "Pick a time in the future." } };
  if (v.value.supervisorId) {
    const sup = await db().profile.findFirst({ where: { id: v.value.supervisorId, orgId: actor.orgId, ...areaMembers("field") } });
    if (!sup) return { ok: false, reason: "Fix the highlighted fields.", errors: { supervisorId: "Pick a supervisor from your organization." } };
  }

  return db().$transaction(async (tx) => {
    // One worker, many campaigns: the conflict check spans every engagement.
    await lock(tx, `worker:${e.workerId}`);
    // Closure takes the same lock first, so this can't race it.
    const w = await tx.worker.findUniqueOrThrow({ where: { id: e.workerId }, select: { closedAt: true } });
    if (w.closedAt) return { ok: false as const, reason: "This worker has closed their account." };
    // Hired still, under the worker's lock: a release or a paid hire that ended a volunteer place may have just moved it.
    const current = await tx.engagement.findUniqueOrThrow({ where: { id: e.id }, select: { status: true } });
    if (current.status !== "ACTIVE" && current.status !== "CLAIMED") return { ok: false as const, reason: "Only hired workers can be scheduled." };
    const theirs = await tx.shift.findMany({
      where: { engagement: { workerId: e.workerId }, endsAt: { gt: v.value.startsAt }, startsAt: { lt: v.value.endsAt } },
      select: { startsAt: true, endsAt: true, status: true },
    });
    if (findConflicts(v.value, theirs).length) {
      return { ok: false as const, reason: "This worker already has a shift then (on this or another campaign).", errors: { startsAt: SHIFT_OVERLAPS } };
    }
    const shift = await tx.shift.create({
      data: {
        engagementId,
        startsAt: v.value.startsAt,
        endsAt: v.value.endsAt,
        stagingLocation: v.value.stagingLocation,
        stagingLat: v.value.stagingLat,
        stagingLng: v.value.stagingLng,
        supervisorId: v.value.supervisorId,
        turfArea: v.value.turfArea ? (v.value.turfArea as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: actor.profileId,
        action: "shift.scheduled",
        entityType: "Shift",
        entityId: shift.id,
        metadata: { engagementId, jurisdictionVersion: e.job.jurisdiction.version },
      },
    });
    return { ok: true as const, shiftId: shift.id };
  });
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function apply(
  tx: Tx,
  shiftId: string,
  actorId: string,
  out: Outcome,
  now: Date,
  afterReview?: (validationId: string) => Promise<void>,
  sync?: { clientId: string; receivedAt: Date | null }
): Promise<Result> {
  if (!out.ok) return out;
  if (out.event) {
    await tx.workEvent.create({
      data: {
        shiftId,
        type: out.event.type as never,
        payload: out.event.payload as Prisma.InputJsonValue,
        actorId,
        createdAt: now,
        ...(sync ? { clientId: sync.clientId, receivedAt: sync.receivedAt } : {}),
      },
    });
  }
  if (out.closeout) {
    // Append-only: a later review supersedes an earlier one; neither is edited.
    const v = await tx.validation.create({ data: { shiftId, workEventId: null, status: out.closeout.status, reason: out.closeout.reason, reviewerId: actorId, createdAt: now } });
    await afterReview?.(v.id);
    await tx.auditEvent.create({
      data: { actorId, action: "shift.reviewed", entityType: "Shift", entityId: shiftId, metadata: { status: out.closeout.status, reason: out.closeout.reason } },
    });
  }
  if (out.status) {
    const t = out.event?.type;
    await tx.shift.update({
      where: { id: shiftId },
      data: { status: out.status, ...(t === "CHECK_IN" ? { checkInAt: now } : t === "CHECK_OUT" ? { checkOutAt: now } : {}) },
    });
  }
  if (out.event?.type === "SHIFT_CANCELLED") {
    await tx.auditEvent.create({ data: { actorId, action: "shift.cancelled", entityType: "Shift", entityId: shiftId, metadata: out.event.payload as Prisma.InputJsonValue } });
  }
  return { ok: true };
}

/**
 * A worker's field action. Check-in carries the phone's own staging check
 * (yes/no and a band): the server never receives a position.
 */
export type WorkerRequest = WorkerAction;

export async function workerShiftAction(
  actor: { workerId: string; profileId: string },
  shiftId: string,
  req: WorkerRequest,
  at?: Date
): Promise<Result> {
  if (!UUID_RE.test(shiftId)) return { ok: false, reason: "Shift not found." };
  return db().$transaction(async (tx) => {
    await lock(tx, `shift:${shiftId}`);
    // Timed after the lock, so events land in the order they were judged.
    const now = at ?? new Date();
    const s = await loadShift(shiftId, tx);
    if (!s || s.engagement.workerId !== actor.workerId) return { ok: false as const, reason: "Shift not found." };
    const action: WorkerAction = req;
    const problem = radiusProblem(s, action);
    if (problem) return { ok: false as const, reason: problem };
    const r = await apply(tx, shiftId, actor.profileId, workerAction(facts(s), action, now), now);
    if (r.ok && action.kind === "check_in") await carryHeldPackets(tx, s, actor.profileId, now);
    return r;
  });
}

/**
 * Why a check-in's staging check can't be taken (C4.2), or null. The phone's
 * band names the radius it compared with: it has to be this shift's own, and
 * a shift with no staging point has nothing to be "at". Both the direct route
 * and the offline sync go through here, so the stored band is never the
 * phone's word alone.
 */
function radiusProblem(s: NonNullable<Awaited<ReturnType<typeof loadShift>>>, action: WorkerAction): string | null {
  if (action.kind !== "check_in" || !action.location.checked) return null;
  if (s.stagingLat === null || s.stagingLng === null) return "This shift has no staging point to check in at. Reload the shift and check in again.";
  const band = bandRadius(action.location.distance);
  const radius = radiusFor(readLaunch(s.engagement.job.launch), { lat: s.stagingLat, lng: s.stagingLng });
  const agrees = !!band && (band.radius === null ? radius < 1000 : band.radius === radius);
  return agrees ? null : "This check-in was made against a different staging point. Reload the shift and check in again.";
}

/** How far back the organization-wide count of kept packets looks. */
export const HELD_WINDOW_DAYS = 60;

/** A packet a worker kept for their next shift (C4.5), and whether someone has since taken it out. */
export interface HeldPacket {
  packetId: string;
  sheets: number | null;
  /** The shift it was kept on, and whose engagement. */
  heldOn: string;
  engagementId: string;
  heldAt: Date;
  /** The shift a later PACKET_PICKUP took it out on (the worker's next shift, or a colleague's), else null: still in the worker's hands. */
  takenOn: string | null;
  /** Who took it out: the same worker (carried to their next shift) or a colleague (through their supervisor). */
  takenBy: "worker" | "colleague" | null;
}

/**
 * Every packet kept on shifts of these jobs (one job, or every job of an
 * organization; optionally one worker's engagement), with the pickup that
 * has since taken it out, if any. Read through the corrected ledger of the
 * holding shift; pickups are read raw (nothing rejects a pickup today).
 */
export async function heldPackets(c: Tx | ReturnType<typeof db>, scope: { jobId?: string; orgId?: string; engagementId?: string; recent?: boolean }): Promise<HeldPacket[]> {
  // The organization-wide view (the ops page) looks back HELD_WINDOW_DAYS: a packet kept longer than that is a custody question for the job's own page, not a live count.
  // `recent` keeps that window when the ops page narrows to one job, so a job's figure is never larger than the all-jobs one (#113 review, P1).
  const recent = (scope.recent ?? (!!scope.orgId && !scope.jobId)) ? { startsAt: { gte: new Date(Date.now() - HELD_WINDOW_DAYS * 86_400_000) } } : {};
  const where = { ...recent, ...(scope.engagementId ? { engagementId: scope.engagementId } : {}), engagement: { job: { ...(scope.jobId ? { id: scope.jobId } : {}), ...(scope.orgId ? { orgId: scope.orgId } : {}) } }, events: { some: { type: "PACKET_HELD" as const } } };
  const holders = await c.shift.findMany({ where, include: SHIFT_INCLUDE, orderBy: { startsAt: "asc" } });
  if (!holders.length) return [];
  const pid = (e: { payload: unknown }) => String((e.payload as { packetId?: unknown } | null)?.packetId ?? "");
  const held: HeldPacket[] = [];
  for (const o of holders) {
    const corrected = correctedEvents(facts(o));
    for (const id of shiftState(facts(o)).packetsHeld) {
      const heldAt = corrected.filter((e) => e.type === "PACKET_HELD" && samePacket(pid(e), id)).at(-1)?.createdAt;
      if (!heldAt) continue;
      const sheets = (corrected.filter((e) => e.type === "PACKET_PICKUP" && samePacket(pid(e), id)).at(-1)?.payload as { sheets?: unknown } | null)?.sheets;
      held.push({ packetId: id, sheets: typeof sheets === "number" ? sheets : null, heldOn: o.id, engagementId: o.engagement.id, heldAt, takenOn: null, takenBy: null });
    }
  }
  if (!held.length) return held;
  const since = new Date(Math.min(...held.map((h) => h.heldAt.getTime())));
  const jobIds = [...new Set(holders.map((o) => o.engagement.job.id))];
  const pickups = await c.workEvent.findMany({
    where: { type: "PACKET_PICKUP", createdAt: { gt: since }, shift: { engagement: { jobId: { in: jobIds } } } },
    select: { shiftId: true, payload: true, createdAt: true, shift: { select: { engagementId: true, engagement: { select: { jobId: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const jobOf = new Map(holders.map((o) => [o.id, o.engagement.job.id]));
  for (const h of held) {
    const taker = pickups.find((e) => e.createdAt > h.heldAt && e.shiftId !== h.heldOn && e.shift.engagement.jobId === jobOf.get(h.heldOn) && samePacket(pid(e), h.packetId));
    h.takenOn = taker?.shiftId ?? null;
    h.takenBy = taker ? (taker.shift.engagementId === h.engagementId ? "worker" : "colleague") : null;
  }
  return held;
}

/** Every packet kept on one job's shifts. */
export const heldOnJob = (c: Tx | ReturnType<typeof db>, jobId: string) => heldPackets(c, { jobId });

/** The packets that would come out at this shift's check-in: kept by this worker on this job, not taken out since. */
export async function carriedInto(c: Tx | ReturnType<typeof db>, s: { id: string; engagement: { id: string; job: { id: string } } }) {
  return (await heldPackets(c, { jobId: s.engagement.job.id, engagementId: s.engagement.id })).filter((h) => h.heldOn !== s.id && h.takenOn === null);
}

/**
 * Packets the worker kept from an earlier shift on this job (C4.5) come
 * back out at check-in: one PACKET_PICKUP per packet on the new shift, in
 * the worker's name, saying where it was carried from. Under the job's
 * packet lock, like a supervisor's pickup.
 */
async function carryHeldPackets(tx: Tx, s: NonNullable<Awaited<ReturnType<typeof loadShift>>>, actorId: string, now: Date) {
  await lock(tx, `packets:${s.engagement.job.id}`);
  const carried: Array<{ type: string; payload: Record<string, unknown>; createdAt: Date }> = [];
  let at = now.getTime();
  for (const h of await carriedInto(tx, s)) {
    const payload = { packetId: h.packetId, sheets: h.sheets, carriedFrom: h.heldOn };
    const createdAt = new Date(++at);
    await tx.workEvent.create({ data: { shiftId: s.id, type: "PACKET_PICKUP", payload, actorId, createdAt } });
    carried.push({ type: "PACKET_PICKUP", payload, createdAt });
  }
  return carried;
}

export async function supervisorShiftAction(
  actor: { profileId: string; orgId: string },
  shiftId: string,
  action: SupervisorAction,
  at?: Date
): Promise<Result> {
  if (!UUID_RE.test(shiftId)) return { ok: false, reason: "Shift not found." };
  return db().$transaction(async (tx) => {
    await lock(tx, `shift:${shiftId}`);
    // Timed after the lock, so events land in the order they were judged.
    const now = at ?? new Date();
    const s = await loadShift(shiftId, tx);
    if (!s || s.engagement.job.orgId !== actor.orgId) return { ok: false as const, reason: "Shift not found." };
    let elsewhere: string[] = [];
    let heldElsewhere: Array<{ packetId: string; shiftId: string }> = [];
    if (action.kind === "packet_pickup") {
      // Packets move between shifts of the same job: serialize those checks.
      await lock(tx, `packets:${s.engagement.job.id}`);
      const others = await tx.shift.findMany({
        where: { id: { not: shiftId }, engagement: { jobId: s.engagement.job.id }, events: { some: { type: "PACKET_PICKUP" } } },
        include: SHIFT_INCLUDE,
      });
      elsewhere = others.flatMap((o) => shiftState(facts(o)).packetsOut);
      heldElsewhere = (await heldOnJob(tx, s.engagement.job.id)).filter((h) => h.takenOn === null && h.heldOn !== shiftId).map((h) => ({ packetId: h.packetId, shiftId: h.heldOn, own: h.engagementId === s.engagement.id }));
    }
    const out = supervisorAction(facts(s), action, elsewhere, now, heldElsewhere);
    if (out.ok && action.kind === "batch_count") {
      // A recount changes per-signature pay: not once that pay is approved.
      await payLock(tx, s.engagement.workerId);
      const locked = await reviewLockProblem(tx, shiftId);
      if (locked) return { ok: false as const, reason: locked };
      const r = await apply(tx, shiftId, actor.profileId, out, now);
      // Pay recorded from the old counts can't be approved any more.
      const fresh = r.ok ? await loadShift(shiftId, tx) : null;
      if (fresh) await withdrawStalePay(tx, fresh, actor.profileId, now);
      return r;
    }
    if (!out.ok || action.kind !== "closeout") return apply(tx, shiftId, actor.profileId, out, now);
    // A review creates, keeps or voids the shift's pay line (lib/pay-data.ts).
    const plan = await planReview(tx, s, action.status);
    if (!plan.ok) return plan;
    return apply(tx, shiftId, actor.profileId, out, now, (validationId) => applyReviewPlan(tx, s, plan, validationId, actor.profileId, now));
  });
}

/** The events a worker's own field actions write (not supervisors', not map pins). */
const WORKER_FIELD_EVENTS = new Set(["CHECK_IN", "CHECK_OUT", "PAUSE_START", "PAUSE_END", "SIGNATURE_SUBMITTED", "SIGNATURE_UNDONE", "LOCATION_SHARING", "DOOR_KNOCK", "CALL", "CONTACT", "PACKET_RETURN", "PACKET_HELD", "APP_COUNTS"]);

export type SyncResult = { clientId: string; status: "saved" | "duplicate" | "rejected"; reason?: string };

/**
 * Applies actions a worker's phone queued (M6, lib/offline-sync.ts), in the
 * phone's order, at their corrected times — but never before the worker's
 * own field events already on the shift (check-in, breaks, counts, packet
 * returns, check-out): each goes after the latest of those and is judged
 * against the whole shift as it stands, so a backdated action can't slip in
 * front of recorded work. (The phone's clock is the worker's to set; this
 * keeps it from rewriting recorded time.) Other people's events — a packet
 * handed out, a map pin — don't move the worker's times; a packet return
 * goes after that packet was handed out. Once a supervisor has reviewed the
 * shift, nothing more is added from the phone. An id already saved is
 * reported as a duplicate, never saved twice. One transaction under the
 * shift lock.
 */
/**
 * Entries per transaction when syncing. The shift lock is held for one chunk
 * at a time, so a large batch (the API takes up to MAX_BATCH) doesn't hold
 * it, and a 30 s transaction, for the whole upload. The phone already sends
 * at most 50.
 */
export const SYNC_CHUNK = 50;

export async function syncWorkerActions(
  actor: { workerId: string; profileId: string },
  shiftId: string,
  batch: { deviceNow: number; actions: QueuedAction[] },
  serverNow = new Date(),
  chunkSize = SYNC_CHUNK
): Promise<{ ok: true; results: SyncResult[] } | { ok: false; reason: string }> {
  if (!UUID_RE.test(shiftId)) return { ok: false, reason: "Shift not found." };
  if (!Number.isFinite(batch.deviceNow)) return { ok: false, reason: "Missing the phone's clock." };
  // Chunks run in order, each under the shift lock with the shift reloaded,
  // so later entries are still placed after earlier ones (saved ones are in
  // the reloaded timeline). If a chunk fails, the ones before it stay saved;
  // the phone resends the batch and those come back as duplicates.
  const results: SyncResult[] = [];
  for (let i = 0; i < batch.actions.length; i += chunkSize) {
    const r = await syncChunk(actor, shiftId, batch.deviceNow, batch.actions.slice(i, i + chunkSize), serverNow);
    if (!r.ok) return r;
    results.push(...r.results);
  }
  return { ok: true, results };
}

function syncChunk(
  actor: { workerId: string; profileId: string },
  shiftId: string,
  deviceNow: number,
  actions: QueuedAction[],
  serverNow: Date
): Promise<{ ok: true; results: SyncResult[] } | { ok: false; reason: string }> {
  return db().$transaction(
    async (tx) => {
    await lock(tx, `shift:${shiftId}`);
    const s = await loadShift(shiftId, tx);
    if (!s || s.engagement.workerId !== actor.workerId) return { ok: false as const, reason: "Shift not found." };
    const seen = await tx.workEvent.findMany({ where: { clientId: { in: actions.map((a) => a.clientId) } }, select: { clientId: true, shiftId: true } });
    const done = new Map(seen.map((e) => [e.clientId!, e.shiftId]));
    const f = facts(s);
    const reviewed = shiftState(f).closeout !== null;
    const results: SyncResult[] = [];
    const latest = (keep: (e: (typeof f.events)[number]) => boolean) =>
      f.events.reduce<Date | null>((m, e) => (keep(e) && (!m || e.createdAt > m) ? e.createdAt : m), null);
    // Everything synced goes after the worker's own field events. A
    // supervisor's entry in the worker's name (M7) isn't one: it must never
    // push the worker's own times later.
    let lastWorker = latest((e) => WORKER_FIELD_EVENTS.has(e.type) && !((e.payload ?? {}) as Record<string, unknown>).enteredBy);
    for (const q of actions) {
      if (done.has(q.clientId)) {
        results.push(done.get(q.clientId) === shiftId ? { clientId: q.clientId, status: "duplicate" } : { clientId: q.clientId, status: "rejected", reason: "Already used for another shift." });
        continue;
      }
      if (reviewed) {
        results.push({ clientId: q.clientId, status: "rejected", reason: "Your supervisor already reviewed this shift. Ask them to add it." });
        continue;
      }
      const corrected = correctTime(q.at, deviceNow, serverNow);
      const late = timeProblem(corrected, serverNow);
      if (late) {
        results.push({ clientId: q.clientId, status: "rejected", reason: late });
        continue;
      }
      // A packet comes back after it went out.
      const pickedUp = q.action.kind === "return_packet" ? latest((e) => e.type === "PACKET_PICKUP" && samePacket(String((e.payload as { packetId?: unknown } | null)?.packetId ?? ""), (q.action as { packetId: string }).packetId)) : null;
      const floor = pickedUp && (!lastWorker || pickedUp > lastWorker) ? pickedUp : lastWorker;
      const t = placeTime(corrected, floor, serverNow);
      // t is after the worker's own events, so their side of the shift is as
      // it stands. (A cancelled shift stays cancelled: nothing more is added.)
      // The newest totals win by time entered: an older entry arriving late (another device, a slow sync) is refused rather than placed last.
      const newestTotals = q.action.kind === "app_counts" ? correctedEvents(f).filter((e) => e.type === "APP_COUNTS").at(-1)?.createdAt : undefined;
      const staleTotals = !!newestTotals && newestTotals.getTime() > corrected.getTime();
      const problem = radiusProblem(s, q.action) ?? (staleTotals ? "Newer totals were already entered for this shift." : null);
      const out = problem ? { ok: false as const, reason: problem } : workerAction(f, q.action, t);
      if (!out.ok) {
        results.push({ clientId: q.clientId, status: "rejected", reason: out.reason });
        continue;
      }
      // "Recorded offline" is about when it happened on the phone, not where
      // it was placed: a moved entry is still marked for the reviewer.
      await apply(tx, shiftId, actor.profileId, out, t, undefined, { clientId: q.clientId, receivedAt: wasOffline(corrected, serverNow) ? serverNow : null });
      done.set(q.clientId, shiftId);
      if (out.event) lastWorker = t;
      if (out.event) f.events.push({ type: out.event.type, payload: out.event.payload, actorId: actor.profileId, createdAt: t });
      if (out.status) f.status = out.status;
      // Packets kept from the last shift come out now, so a return later in the batch finds them.
      if (q.action.kind === "check_in") {
        for (const c of await carryHeldPackets(tx, s, actor.profileId, t)) {
          f.events.push({ ...c, actorId: actor.profileId });
          lastWorker = c.createdAt;
        }
      }
      results.push({ clientId: q.clientId, status: "saved" });
    }
    return { ok: true as const, results };
    },
    // A chunk's worth of entries on a slow connection to the database can
    // outlast the default 5 s.
    { timeout: 15_000, maxWait: 10_000 }
  );
}

const CORRECTED_VOID = "The shift was corrected; it needs approving again.";

/**
 * A supervisor corrects the ledger (M7): a CORRECTION event that supersedes
 * one of the worker's entries, or a missing entry made in the worker's name
 * at a stated time. Refused once pay is approved for payment (then it's an
 * adjustment, by finance). Pay recorded from the old entries is withdrawn,
 * like after a recount, so the shift is approved again at the corrected
 * figure. Shift.status/checkInAt/checkOutAt are refreshed from the
 * corrected timeline (they're denormalized, not the record).
 */
export async function supervisorCorrection(
  actor: { profileId: string; orgId: string },
  shiftId: string,
  action: CorrectionAction,
  at?: Date
): Promise<Result> {
  if (!UUID_RE.test(shiftId)) return { ok: false, reason: "Shift not found." };
  return db().$transaction(async (tx) => {
    await lock(tx, `shift:${shiftId}`);
    const now = at ?? new Date();
    const s = await loadShift(shiftId, tx);
    if (!s || s.engagement.job.orgId !== actor.orgId) return { ok: false as const, reason: "Shift not found." };
    const out = correctionAction(facts(s), action, actor.profileId, now);
    if (!out.ok) return out;
    await payLock(tx, s.engagement.workerId);
    const locked = await reviewLockProblem(tx, shiftId);
    if (locked) return { ok: false as const, reason: locked };
    const ev = await tx.workEvent.create({
      data: { shiftId, type: out.event.type as never, payload: out.event.payload as Prisma.InputJsonValue, actorId: actor.profileId, createdAt: out.event.createdAt },
    });
    const fresh = (await loadShift(shiftId, tx))!;
    const st = shiftState(facts(fresh));
    await tx.shift.update({
      where: { id: shiftId },
      data: {
        status: st.checkedOutAt ? "COMPLETED" : st.checkedInAt ? "ACTIVE" : "SCHEDULED",
        checkInAt: st.checkedInAt,
        checkOutAt: st.checkedOutAt,
      },
    });
    await withdrawStalePay(tx, fresh, actor.profileId, now, CORRECTED_VOID);
    await tx.auditEvent.create({
      data: {
        actorId: actor.profileId,
        action: action.kind === "correct_event" ? "shift.corrected" : "shift.entry_entered",
        entityType: "Shift",
        entityId: shiftId,
        metadata: { eventId: ev.id, ...(action.kind === "correct_event" ? { supersedesEventId: action.eventId } : { type: action.type }), reason: action.reason.trim() },
      },
    });
    return { ok: true as const };
  });
}

/**
 * Give turf to the workers on these shifts, or clear it (polygon null), from the Field map. All or
 * nothing: if any shift is another organization's, cancelled or finished, nothing changes. Each shift's
 * previous turf stays in the audit trail, so a change can be traced and put back by hand. A shift that
 * already has exactly this turf (or already has none, when clearing) is left alone and counted as
 * `unchanged`: no write and no audit entry, since nothing changed.
 */
export async function assignShiftTurf(
  actor: { profileId: string; orgId: string },
  shiftIds: string[],
  turf: TurfPolygon | null
): Promise<{ ok: true; count: number; unchanged: number } | { ok: false; reason: string }> {
  // Sorted, so two assignments that share shifts take their locks in the same order.
  const ids = [...shiftIds].sort();
  if (ids.length === 0 || !ids.every((id) => UUID_RE.test(id))) return { ok: false, reason: "Shift not found." };
  const now = new Date();
  return db().$transaction(
    async (tx) => {
      const loaded: { id: string; turfArea: Prisma.JsonValue }[] = [];
      for (const id of ids) {
        await lock(tx, `shift:${id}`);
        // Only what the check needs: a shift's events can run to a thousand rows.
        const s = await tx.shift.findUnique({
          where: { id },
          select: { id: true, status: true, checkInAt: true, checkOutAt: true, endsAt: true, turfArea: true, engagement: { select: { worker: { select: { displayName: true } }, job: { select: { orgId: true } } } } },
        });
        if (!s || s.engagement.job.orgId !== actor.orgId) return { ok: false as const, reason: "Shift not found." };
        const problem = assignProblem(s, now);
        if (problem) return { ok: false as const, reason: `${s.engagement.worker.displayName}'s shift ${problem}; nothing was changed.` };
        loaded.push({ id: s.id, turfArea: s.turfArea });
      }
      // Every shift is checked above, the unchanged ones too: asking for a closed shift still refuses the lot.
      const changing = loaded.filter((s) => !sameTurf(s.turfArea, turf));
      for (const s of changing) {
        await tx.shift.update({ where: { id: s.id }, data: { turfArea: turf ? (turf as unknown as Prisma.InputJsonValue) : Prisma.DbNull } });
        await tx.auditEvent.create({
          data: {
            actorId: actor.profileId,
            action: turf ? "shift.turf_assigned" : "shift.turf_cleared",
            entityType: "Shift",
            entityId: s.id,
            metadata: { previous: (s.turfArea as Prisma.InputJsonValue | null) ?? null, next: turf as unknown as Prisma.InputJsonValue | null, shifts: changing.length },
          },
        });
      }
      return { ok: true as const, count: changing.length, unchanged: loaded.length - changing.length };
    },
    ASSIGN_TX
  );
}

/** The worker's own pins and day turf on their shift. */
export async function workerTurfAction(
  actor: { workerId: string; profileId: string },
  shiftId: string,
  action: TurfAction,
  at?: Date
): Promise<Result> {
  if (!UUID_RE.test(shiftId)) return { ok: false, reason: "Shift not found." };
  return db().$transaction(async (tx) => {
    await lock(tx, `shift:${shiftId}`);
    // Timed after the lock, so events land in the order they were judged.
    const now = at ?? new Date();
    const s = await loadShift(shiftId, tx);
    if (!s || s.engagement.workerId !== actor.workerId) return { ok: false as const, reason: "Shift not found." };
    return apply(tx, shiftId, actor.profileId, turfAction(facts(s), action, now), now);
  });
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** A worker's shifts across every campaign, upcoming first. */
export async function loadWorkerShifts(workerId: string, now = new Date()) {
  return db().shift.findMany({
    where: { engagement: { workerId }, endsAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
    include: SHIFT_INCLUDE,
    orderBy: { startsAt: "asc" },
  });
}

export async function listSupervisors(orgId: string) {
  return db().profile.findMany({ where: { orgId, ...areaMembers("field") }, select: { id: true, role: true } });
}

/** The organizer's live view (mockup "Operations"): today's field work. */
export async function loadOps(orgId: string, now = new Date()) {
  const shifts = await db().shift.findMany({
    where: {
      engagement: { job: { orgId } },
      startsAt: { lt: new Date(now.getTime() + 24 * 3_600_000) },
      endsAt: { gt: new Date(now.getTime() - 12 * 3_600_000) },
    },
    include: SHIFT_INCLUDE,
    orderBy: { startsAt: "asc" },
  });
  const rows = shifts.map((s) => ({ shift: s, state: shiftState(facts(s)) }));
  const live = rows.filter((r) => !r.state.cancelled);
  const late = live.filter((r) => !r.state.checkedInAt && now.getTime() > r.shift.startsAt.getTime() + 15 * 60_000 && now < r.shift.endsAt);
  // Same rule as the review queue: never reviewed, or corrected since.
  const awaitingReview = live.filter((r) => needsReview(r.state, lastCorrection(r.shift)));
  // "In the field" = shifts that have started (or checked in early); the
  // rest of the next 24 hours is counted separately as upcoming.
  const due = live.filter((r) => r.state.checkedInAt || r.shift.startsAt <= now);
  return {
    scheduled: due.length,
    upcoming: live.length - due.length,
    checkedIn: due.filter((r) => r.state.checkedInAt).length,
    signatures: live.reduce((n, r) => n + r.state.signatures, 0),
    doors: live.reduce((n, r) => n + r.state.doors, 0),
    calls: live.reduce((n, r) => n + r.state.calls, 0),
    late,
    awaitingReview,
    rows: live,
  };
}

/**
 * "My turf": the worker's shifts from today on (any campaign), with the
 * campaign-assigned turf or the worker's own day turf, and their pins.
 */
export async function loadWorkerTurf(workerId: string, now = new Date()) {
  const startOfToday = new Date(now.getTime() - 18 * 3_600_000);
  return db().shift.findMany({
    where: { engagement: { workerId }, status: { not: "CANCELLED" }, endsAt: { gte: startOfToday } },
    include: SHIFT_INCLUDE,
    orderBy: { startsAt: "asc" },
    take: 20,
  });
}

/**
 * Field views (C1.4): the organization's shifts overlapping [from, to), not
 * cancelled, with their state, as rows for lib/field-view.
 */
export async function loadFieldWindow(orgId: string, from: Date, to: Date): Promise<import("@/lib/field-view").FieldRow[]> {
  const shifts = await db().shift.findMany({
    where: { engagement: { job: { orgId } }, status: { not: "CANCELLED" }, startsAt: { lt: to }, endsAt: { gt: from } },
    include: SHIFT_INCLUDE,
    orderBy: { startsAt: "asc" },
  });
  return shifts.map((s) => ({
    shiftId: s.id,
    jobId: s.engagement.job.id,
    jobTitle: s.engagement.job.title,
    staging: s.stagingLocation,
    worker: s.engagement.worker.displayName,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    state: shiftState(facts(s)),
    turf: readTurf(s.turfArea),
    volunteer: isVolunteer(s.engagement.job.compensationMethod),
  }));
}

/** The Desk's loaded shifts in the field page's row shape, so both pages count from the same summary (P1.7). */
export function liveRows(rows: Array<{ shift: LoadedShift; state: ReturnType<typeof shiftState> }>): import("@/lib/field-view").FieldRow[] {
  return rows.map(({ shift: s, state }) => ({
    shiftId: s.id,
    jobId: s.engagement.job.id,
    jobTitle: s.engagement.job.title,
    staging: s.stagingLocation,
    worker: s.engagement.worker.displayName,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    state,
    turf: readTurf(s.turfArea),
    volunteer: isVolunteer(s.engagement.job.compensationMethod),
  }));
}

/** The most the review queue loads at once (oldest first); the rest wait their turn. */
export const REVIEW_CAP = 200;

/**
 * The review queue's candidates: shifts checked out in the last `days` days
 * with no closeout yet, or corrected since (lib/field-view needsReview
 * decides), the longest-waiting first, at most REVIEW_CAP.
 */
export async function loadReviewCandidates(orgId: string, now = new Date(), days = 30, scope: { jobId?: string } = {}) {
  const shifts = await db().shift.findMany({
    where: {
      // A job filter narrows the query itself, before the cap, inside the organization (#113 review, P1): never a filter on a capped result.
      engagement: { job: { orgId, ...(scope.jobId ? { id: scope.jobId } : {}) } },
      status: { not: "CANCELLED" },
      checkOutAt: { gt: new Date(now.getTime() - days * 86_400_000) },
      OR: [{ validations: { none: { workEventId: null } } }, { events: { some: { type: "CORRECTION" } } }],
    },
    include: SHIFT_INCLUDE,
    orderBy: { checkOutAt: "asc" },
    take: REVIEW_CAP,
  });
  return shifts.map((s) => ({
    shiftId: s.id,
    jobTitle: s.engagement.job.title,
    volunteer: isVolunteer(s.engagement.job.compensationMethod),
    worker: s.engagement.worker.displayName,
    startsAt: s.startsAt,
    state: shiftState(facts(s)),
    correctedAt: lastCorrection(s),
  }));
}
