/**
 * Stop outcomes (W2), the database half. The worker holding a walkbook
 * records what happened at each of its stops; every outcome is a new row and
 * the newest row of a stop is its state (rule 3). A book carries its state
 * with it: a stop marked Come back stays open for whoever holds the book
 * next.
 *
 * Recording takes the same per-walkbook lock as handing the book out
 * (walkbooks-data.ts), so a take-back and a tap can't both win: an outcome is
 * recorded only while the book is still the worker's.
 */
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { UUID_RE } from "@/lib/jobs";
import { latestByStop, progressFromRecorded, validateOutcome, type OutcomeKind, type Progress, type StopState } from "@/lib/stop-outcomes";

type Fail = { ok: false; reason: string; errors?: Record<string, string>; /** The stop isn't this worker's to record on (unknown, handed on, taken back): nothing to retry. */ gone?: true; /** Theirs again, but under a later hand-over than the one the door was saved under. */ rehanded?: true };
export type WorkerActor = { workerId: string; profileId: string };

const lock = (tx: Prisma.TransactionClient, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
const HIRED = ["ACTIVE", "CLAIMED"] as const;
const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

/**
 * Records one outcome. `clientId` is made on the worker's device when the
 * form opens: a double tap or a retried request carries the same id and
 * records once.
 */
export async function recordStopOutcome(
  actor: WorkerActor,
  stopIdRaw: unknown,
  clientIdRaw: unknown,
  raw: Record<string, unknown>,
  now = new Date(),
  /** `holding`: the hand-over of the book the phone was showing when the door was saved. When the book has been
   *  taken back and handed out again since, the door is refused only if someone else recorded on that stop in
   *  between: it must never land on top of their word. A book that came straight back to the same worker (staff took
   *  it back to split it, say) keeps every door the phone had saved. */
  opts: { holding?: string } = {}
): Promise<{ ok: true; walkbookId: string; jobId: string; repeated: boolean } | Fail> {
  const stopId = lower(stopIdRaw);
  const clientId = lower(clientIdRaw);
  if (!UUID_RE.test(stopId)) return { ok: false, reason: "Stop not found." };
  if (!UUID_RE.test(clientId)) return { ok: false, reason: "Something went wrong with that tap. Try again." };
  return db().$transaction(async (tx) => {
    const stop = await tx.walkbookStop.findUnique({ where: { id: stopId }, select: { id: true, walkbookId: true, walkbook: { select: { jobId: true, job: { select: { type: true } } } } } });
    if (!stop) return { ok: false as const, reason: "Stop not found.", gone: true as const };
    await lock(tx, `walkbook:${stop.walkbookId}`);
    // A stop can move to another book (a split) between that read and this lock: then it isn't this book's any more.
    if ((await tx.walkbookStop.findUnique({ where: { id: stop.id }, select: { walkbookId: true } }))?.walkbookId !== stop.walkbookId) return { ok: false as const, reason: "Stop not found.", gone: true as const };
    // Who holds the book now: its newest assignment, and only if that is one of this worker's hired engagements.
    const held = await tx.walkbookAssignment.findFirst({ where: { walkbookId: stop.walkbookId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, engagementId: true } });
    const engagement = held?.engagementId
      ? await tx.engagement.findFirst({ where: { id: held.engagementId, workerId: actor.workerId, status: { in: [...HIRED] }, worker: { closedAt: null } }, select: { id: true } })
      : null;
    // Not theirs (or not found): the same answer, so nobody learns which stops exist.
    if (!engagement) return { ok: false as const, reason: "Stop not found.", gone: true as const };

    const existing = await tx.stopOutcome.findUnique({ where: { id: clientId }, select: { stopId: true, engagementId: true } });
    if (existing) return existing.stopId === stop.id && existing.engagementId === engagement.id ? { ok: true as const, walkbookId: stop.walkbookId, jobId: stop.walkbook.jobId, repeated: true } : { ok: false as const, reason: "Something went wrong with that tap. Try again." };

    // After the look for the same id: a door already saved under the earlier holding and sent again is still "saved".
    const savedUnder = opts.holding ? lower(opts.holding) : null;
    if (savedUnder && savedUnder !== held!.id) {
      const stale = { ok: false as const, reason: "Stop not found.", gone: true as const, rehanded: true as const };
      // Only a hand-over of their own counts (an id that isn't one, or is someone else's, is no claim to the door).
      const earlier = UUID_RE.test(savedUnder) ? await tx.walkbookAssignment.findUnique({ where: { id: savedUnder }, select: { engagementId: true, createdAt: true } }) : null;
      if (!earlier || earlier.engagementId !== engagement.id) return stale;
      // Both times are the server's: the hand-over's row and the other person's outcome row.
      if (await tx.stopOutcome.findFirst({ where: { stopId: stop.id, createdAt: { gt: earlier.createdAt }, engagementId: { not: engagement.id } }, select: { id: true } })) return stale;
    }

    const v = validateOutcome(stop.walkbook.job.type, raw);
    if (!v.ok) return { ok: false as const, reason: v.reason, errors: v.errors };
    // Under the lock: strictly after the stop's newest row, so "newest wins" never ties.
    const newest = await tx.stopOutcome.findFirst({ where: { stopId: stop.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true } });
    const at = newest && newest.createdAt >= now ? new Date(newest.createdAt.getTime() + 1) : now;
    // The shift under way, if there is one; recording doesn't need a shift.
    const shift = await tx.shift.findFirst({ where: { engagementId: engagement.id, status: "ACTIVE" }, orderBy: { startsAt: "desc" }, select: { id: true } });
    // Two books don't share a lock: a device id reused on another book by a racing request lands on the primary key.
    try {
      await tx.stopOutcome.create({
        data: {
          id: clientId,
          stopId: stop.id,
          engagementId: engagement.id,
          shiftId: shift?.id ?? null,
          outcome: v.value.outcome,
          recordedById: actor.profileId,
          createdAt: at,
          answers: { create: v.value.answers.map((a) => ({ key: a.key, intValue: a.intValue, boolValue: a.boolValue })) },
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false as const, reason: "Something went wrong with that tap. Try again." };
      throw e;
    }
    return { ok: true as const, walkbookId: stop.walkbookId, jobId: stop.walkbook.jobId, repeated: false };
  });
}

/** One door as a phone sends it: its own id, the stop, and what was recorded. */
export interface SentOutcome {
  clientId: string;
  stopId: string;
  outcome: string;
  answers: { talked_to?: boolean; left_literature?: boolean; signatures?: number };
  /** The hand-over of the book the phone was showing (recordStopOutcome); absent from an older page. */
  holding?: string;
}
/** At most this many doors in one request. */
export const MAX_OUTCOME_BATCH = 25;

/** Reads one door from a request body; null when it isn't in the expected shape (that door is then refused, by itself). */
export function readSentOutcome(raw: unknown): SentOutcome | null {
  const r = raw as { clientId?: unknown; stopId?: unknown; outcome?: unknown; answers?: unknown; holding?: unknown } | null;
  if (!r || typeof r.clientId !== "string" || typeof r.stopId !== "string" || typeof r.outcome !== "string") return null;
  if (r.holding !== undefined && typeof r.holding !== "string") return null;
  const a = (r.answers ?? {}) as Record<string, unknown>;
  if (typeof a !== "object" || Array.isArray(a)) return null;
  const answers: SentOutcome["answers"] = {};
  for (const k of Object.keys(a)) {
    if (k === "talked_to" || k === "left_literature") {
      if (typeof a[k] !== "boolean") return null;
      answers[k] = a[k] as boolean;
    } else if (k === "signatures") {
      if (typeof a[k] !== "number" || !Number.isInteger(a[k])) return null;
      answers.signatures = a[k] as number;
    } else return null; // only the fields there are
  }
  return { clientId: r.clientId, stopId: r.stopId, outcome: r.outcome, answers, ...(r.holding !== undefined ? { holding: r.holding } : {}) };
}

export type SentResult = { clientId: string; status: "saved" | "duplicate" | "rejected"; reason?: string; gone?: boolean };

/**
 * Records the doors a phone saved while it had no signal, in the order it recorded them. Each goes through
 * recordStopOutcome, so every rule is the same as a live tap: the worker must hold the book now, an id records once,
 * and a refusal says why. One door failing doesn't stop the rest. The time recorded is when each door is written
 * here, in the phone's order, not the phone's clock.
 */
export async function recordStopOutcomes(actor: WorkerActor, items: ReadonlyArray<SentOutcome | { clientId: string; unreadable: true }>): Promise<SentResult[]> {
  const out: SentResult[] = [];
  for (const it of items) {
    // One door the server can't read is that door's refusal, never the whole request's: the others still go.
    if ("unreadable" in it) {
      out.push({ clientId: it.clientId, status: "rejected", reason: "This door couldn't be read. Record it again." });
      continue;
    }
    try {
      // Each at the moment it is written (recordStopOutcome puts it strictly after the stop's newest row), so the phone's order holds.
      const r = await recordStopOutcome(actor, it.stopId, it.clientId, { outcome: it.outcome, ...it.answers }, new Date(), { holding: it.holding });
      if (r.ok) out.push({ clientId: it.clientId, status: r.repeated ? "duplicate" : "saved" });
      else if (r.rehanded) out.push({ clientId: it.clientId, status: "rejected", reason: "Someone else recorded this door after you did, while they held this walkbook, so yours wasn't saved. Record it again if it still stands.", gone: true });
      else if (r.gone) out.push({ clientId: it.clientId, status: "rejected", reason: "This walkbook isn't yours any more, so this door wasn't saved.", gone: true });
      // A field's own message where there is one: "Fix the highlighted fields" points at nothing on a phone that has moved on.
      else out.push({ clientId: it.clientId, status: "rejected", reason: Object.values(r.errors ?? {})[0] ?? r.reason });
    } catch (e) {
      // A database failure for one door: the phone keeps it and tries again (it is left out of the answer).
      console.error("[turfcut] a sent door couldn't be saved", (e as { code?: unknown })?.code ?? "error");
    }
  }
  return out;
}

/** Each given stop's state now. Stops with no outcome are absent from the map (they are unvisited). */
export async function loadStopStates(stopIds: string[]): Promise<Map<string, StopState>> {
  if (!stopIds.length) return new Map();
  const rows = await db().$queryRaw<Array<{ id: string; stopId: string; outcome: OutcomeKind; createdAt: Date }>>`
    SELECT DISTINCT ON (o."stopId") o."id", o."stopId", o."outcome"::text AS outcome, o."createdAt"
    FROM "public"."StopOutcome" o
    WHERE o."stopId" = ANY(${stopIds}::uuid[])
    ORDER BY o."stopId", o."createdAt" DESC, o."id" DESC`;
  if (!rows.length) return new Map();
  // Only the answers that belong to each stop's newest row.
  const answers = await db().stopOutcomeAnswer.findMany({ where: { outcomeId: { in: rows.map((r) => r.id) } }, select: { outcomeId: true, key: true, intValue: true, boolValue: true } });
  const byOutcome = new Map<string, typeof answers>();
  for (const a of answers) byOutcome.set(a.outcomeId, [...(byOutcome.get(a.outcomeId) ?? []), a]);
  return latestByStop(rows.map((r) => ({ stopId: r.stopId, createdAt: r.createdAt, outcome: r.outcome, answers: byOutcome.get(r.id) ?? [] })));
}

/**
 * The engagement that recorded each given stop's newest outcome. A hand-on carries a stop's state to the next
 * holder but not the visit: the worker's page uses this to tell a Done they recorded from one they inherited.
 */
export async function loadStopRecorders(stopIds: string[]): Promise<Map<string, string>> {
  if (!stopIds.length) return new Map();
  const rows = await db().$queryRaw<Array<{ stopId: string; engagementId: string }>>`
    SELECT DISTINCT ON (o."stopId") o."stopId", o."engagementId"
    FROM "public"."StopOutcome" o
    WHERE o."stopId" = ANY(${stopIds}::uuid[])
    ORDER BY o."stopId", o."createdAt" DESC, o."id" DESC`;
  return new Map(rows.map((r) => [r.stopId, r.engagementId]));
}

/** Progress of every walkbook on a job, from each stop's newest outcome, in one query. */
export async function loadJobProgress(jobId: string, totals: Map<string, number>): Promise<Map<string, Progress>> {
  const rows = await db().$queryRaw<Array<{ walkbookId: string; outcome: OutcomeKind; signatures: number | null }>>`
    SELECT DISTINCT ON (o."stopId") s."walkbookId", o."outcome"::text AS outcome,
      (SELECT a."intValue" FROM "public"."StopOutcomeAnswer" a WHERE a."outcomeId" = o."id" AND a."key" = 'signatures') AS signatures
    FROM "public"."StopOutcome" o
    JOIN "public"."WalkbookStop" s ON s."id" = o."stopId"
    JOIN "public"."Walkbook" w ON w."id" = s."walkbookId"
    WHERE w."jobId" = ${jobId}::uuid
    ORDER BY o."stopId", o."createdAt" DESC, o."id" DESC`;
  const byBook = new Map<string, StopState[]>();
  for (const r of rows) {
    const list = byBook.get(r.walkbookId) ?? [];
    list.push({ outcome: r.outcome, answers: r.signatures === null ? {} : { signatures: r.signatures } });
    byBook.set(r.walkbookId, list);
  }
  return new Map([...totals].map(([id, total]) => [id, progressFromRecorded(total, byBook.get(id) ?? [])]));
}
