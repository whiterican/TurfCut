import { createClient } from "@supabase/supabase-js";
import { exportProofs, purgeWorkerProofs } from "@/lib/proof-data";
import { ownPhoto, purgeProfilePhotos, supabasePhotoStore, type PhotoStore } from "@/lib/profile-photo";
import { photoRecords } from "@/lib/profile-photo-data";
import type { ProofStore } from "@/lib/proof-storage";
import { loadVerifiers } from "@/lib/verification-data";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { receiptNumber } from "@/lib/money-views";
import { loadExportTransfers, TRANSFER_EXPORT_COLUMNS, transferExportState } from "@/lib/receipts-data";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/env";
import { CLOSED_NAME, closureProblems, type ClosureFacts } from "@/lib/account-closure";
import { lineState } from "@/lib/pay";
import { csvTable } from "@/lib/zip";
import { ACCOUNT_CLOSED_NOTE } from "@/lib/engagements";
import { isVolunteer } from "@/lib/jobs";

/** Paid or volunteer work, in the export (VOLUNTEERS.md slice 5). */
const payWord = (method: string) => (isVolunteer(method) ? "volunteer" : "paid");

type Client = Prisma.TransactionClient | ReturnType<typeof db>;
const lock = (tx: Prisma.TransactionClient, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

/** What stands between this worker and closing their account, from the database. */
export async function closureFacts(workerId: string, c: Client = db()): Promise<ClosureFacts> {
  const [lines, openDisputes, liveShifts, pendingReviews] = await Promise.all([
    c.payout.findMany({ where: { workerId }, include: { events: true, disputes: { select: { resolution: { select: { id: true } } } } } }),
    c.payDispute.count({ where: { workerId, resolution: null } }),
    c.shift.count({ where: { engagement: { workerId }, status: "ACTIVE" } }),
    // Worked shifts whose pay isn't settled yet: no closeout, or approved
    // but every SHIFT line withdrawn (a recount or correction awaits re-approval).
    // Volunteer shifts are left out: no pay is ever owed on one, so its review never holds an account open.
    c.shift.findMany({
      where: { engagement: { workerId, job: { compensationMethod: { not: "VOLUNTEER" } } }, status: "COMPLETED" },
      select: {
        validations: { where: { workEventId: null }, orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
        payouts: { where: { kind: "SHIFT" }, select: { events: { where: { type: "VOIDED" }, select: { id: true } } } },
      },
    }).then((shifts) => shifts.filter((s) => !s.validations.length || (s.validations[0].status === "APPROVED" && !s.payouts.some((l) => !l.events.length))).length),
  ]);
  let unpaidLines = 0;
  let transfersInFlight = 0;
  for (const l of lines) {
    const st = lineState(l, l.events.map((e) => ({ type: e.type, createdAt: e.createdAt, reason: e.reason, transferId: e.transferId, providerRef: e.providerRef })), l.disputes.some((d) => !d.resolution));
    if (st.status === "PROCESSING") transfersInFlight++;
    else if (st.status !== "VOIDED" && st.status !== "PAID" && st.status !== "NOTHING_DUE") unpaidLines++;
  }
  return { unpaidLines, openDisputes, liveShifts, pendingReviews, transfersInFlight };
}

export type CloseResult = { ok: true; cancelledShifts: number } | { ok: false; problems: string[] };

/**
 * Closes a worker's account. Nothing is deleted from the ledger (rule 3):
 * the name and phone are anonymized, future shifts are cancelled as excused
 * (owner decision: closing is never a no-show), open applications,
 * invitations and offers are withdrawn, and the login is removed afterwards so the
 * email is gone and they can't sign in. Everything else stays as recorded.
 */
export async function closeAccount(actor: { userId: string; workerId: string }, at?: Date, opts: { unsyncedEntries?: number } = {}): Promise<CloseResult> {
  const result = await db().$transaction(async (tx) => {
    // Lock order everywhere else is worker (scheduling) or shift → pay, so:
    // the worker, then the unstarted shifts (sorted), then pay. A shift that
    // starts between the listing and its lock is left alone (the update is
    // conditional).
    await lock(tx, `worker:${actor.workerId}`);
    // The clock is read once the worker lock is held (unless a time is
    // passed), so closure history lands after anything that held it first.
    const now = at ?? new Date();
    const worker = await tx.worker.findUnique({ where: { id: actor.workerId }, select: { closedAt: true, profileId: true } });
    if (!worker || worker.profileId !== actor.userId) return { ok: false as const, problems: ["Account not found."] };
    if (worker.closedAt) return { ok: false as const, problems: ["This account is already closed."] };
    const future = (await tx.shift.findMany({ where: { engagement: { workerId: actor.workerId }, status: "SCHEDULED", endsAt: { gt: now } }, select: { id: true }, orderBy: { id: "asc" } })).map((s) => s.id);
    for (const id of future) await lock(tx, `shift:${id}`);
    await lock(tx, `pay:${actor.workerId}`);
    const problems = closureProblems({ ...(await closureFacts(actor.workerId, tx)), unsyncedEntries: opts.unsyncedEntries });
    if (problems.length) return { ok: false as const, problems };

    // Unstarted shifts: cancelled in the worker's name, marked as an account
    // closure so the scorecard treats it as excused, never as a no-show.
    const payload = { by: "WORKER", reason: "Account closed", accountClosed: true };
    let cancelled = 0;
    for (const id of future) {
      const { count } = await tx.shift.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "CANCELLED" } });
      if (!count) continue; // started in the meantime — closure is refused by the live-shift check above, so this can't normally happen
      cancelled++;
      await tx.workEvent.create({ data: { shiftId: id, type: "SHIFT_CANCELLED", payload, actorId: actor.userId, createdAt: now } });
      await tx.auditEvent.create({ data: { actorId: actor.userId, action: "shift.cancelled", entityType: "Shift", entityId: id, metadata: payload, createdAt: now } });
    }
    // Open applications, invitations and offers end with the account, each
    // with a history line in the worker's name (an invitation reads as
    // declined, anything the worker started as withdrawn) that says why.
    const open = await tx.engagement.findMany({ where: { workerId: actor.workerId, status: { in: ["APPLIED", "INVITED", "OFFERED"] } }, select: { id: true, status: true } });
    // One by one, each only if still as read: closing a job (which holds the job's lock, not the
    // worker's) may have ended it meanwhile, and its history must not get a second ending.
    for (const e of open) {
      const { count } = await tx.engagement.updateMany({ where: { id: e.id, status: e.status }, data: { status: "CANCELLED" } });
      if (!count) continue;
      await tx.engagementEvent.create({
        data: { engagementId: e.id, type: e.status === "INVITED" ? "INVITE_DECLINED" : "WITHDRAWN", actorId: actor.userId, note: ACCOUNT_CLOSED_NOTE, createdAt: now },
      });
    }

    await tx.worker.update({ where: { id: actor.workerId }, data: { displayName: CLOSED_NAME, phone: null, closedAt: now } });
    await tx.profile.update({ where: { id: actor.userId }, data: { displayName: null, closedAt: now } });
    await tx.auditEvent.create({ data: { actorId: actor.userId, action: "account.closed", entityType: "Profile", entityId: actor.userId, metadata: { cancelledShifts: cancelled }, createdAt: now } });
    return { ok: true as const, cancelledShifts: cancelled };
  });
  if (!result.ok) return result;

  // The login goes last: once the rows above are committed the session is
  // already refused (closedAt), so a failure here only leaves an orphan
  // auth user to remove by hand — it never leaves a half-closed account.
  try {
    const admin = createClient(getSupabaseUrl(), getSupabaseServiceRoleKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await admin.auth.admin.deleteUser(actor.userId);
    if (error) throw error;
  } catch (e) {
    console.error("[turfcut] account closed but the auth user could not be deleted", actor.userId, e);
    await db().auditEvent.create({ data: { actorId: actor.userId, action: "account.login_delete_failed", entityType: "Profile", entityId: actor.userId, metadata: { message: e instanceof Error ? e.message : String(e) } } }).catch(() => {});
  }
  // Credential photos are deleted on closing (C3.6b); the daily purge retries a failure.
  await purgeWorkerProofs(actor.workerId);
  // So is the profile photo; the same daily job retries a failure.
  await purgeProfilePhotos(actor.userId, photoRecords(), supabasePhotoStore()).catch((e) => console.error("[turfcut] account closed but its profile photo could not be removed", actor.userId, e));
  return result;
}

// ---------------------------------------------------------------------------
// Data export: everything Turfcut holds about the worker, as JSON + CSV.
// ---------------------------------------------------------------------------

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";

/** The files of a worker's data export (zipped by the route). */
export async function exportAccount(
  actor: { userId: string; workerId: string; email?: string },
  now = new Date(),
  opts: { proofStore?: ProofStore; photoStore?: PhotoStore } = {}
): Promise<Array<{ name: string; text: string; bytes?: Uint8Array }>> {
  const p = db();
  const proofs = await exportProofs(actor.workerId, opts.proofStore ?? null, now);
  const w = actor.workerId;
  const [worker, experience, preferences, metrics, engagements, history, mutes, notices, shifts, lines, transfers, disputes, messages, sharing, availability, credentials] = await Promise.all([
    p.worker.findUniqueOrThrow({ where: { id: w }, select: { id: true, displayName: true, phone: true, createdAt: true, closedAt: true, payoutsEnabled: true, stripeAccountId: true } }),
    p.experienceRecord.findMany({ where: { workerId: w }, omit: { verifiedById: true }, orderBy: { startDate: "desc" } }),
    p.politicalPreference.findMany({ where: { workerId: w }, orderBy: { consentVersion: "asc" } }),
    p.profileMetric.findMany({ where: { workerId: w }, orderBy: { version: "asc" } }),
    p.engagement.findMany({ where: { workerId: w }, include: { job: { select: { id: true, title: true, compensationMethod: true, org: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } }),
    p.engagementEvent.findMany({ where: { engagement: { workerId: w } }, select: { id: true, engagementId: true, type: true, reasonCode: true, note: true, createdAt: true, actorId: true }, orderBy: { createdAt: "asc" } }),
    p.orgMute.findMany({ where: { workerId: w }, select: { createdAt: true, org: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    p.notification.findMany({ where: { recipientId: actor.userId }, select: { id: true, kind: true, engagementId: true, postId: true, createdAt: true, readAt: true }, orderBy: { createdAt: "asc" } }),
    p.shift.findMany({
      where: { engagement: { workerId: w } },
      include: { engagement: { select: { job: { select: { title: true, compensationMethod: true, org: { select: { name: true } } } } } }, events: { orderBy: { createdAt: "asc" } }, validations: { orderBy: { createdAt: "asc" } } },
      orderBy: { startsAt: "asc" },
    }),
    p.payout.findMany({ where: { workerId: w }, include: { events: { orderBy: { createdAt: "asc" } }, org: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    loadExportTransfers(w), // each transfer with its state, as its receipt reads it, from one read (#117)
    p.payDispute.findMany({ where: { workerId: w }, include: { resolution: true, org: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    p.message.findMany({ where: { senderId: actor.userId }, include: { revisions: { orderBy: { createdAt: "asc" } }, conversation: { select: { id: true, kind: true, engagement: { select: { job: { select: { title: true } } } } } } }, orderBy: { createdAt: "asc" } }),
    p.workerSharing.findMany({ where: { workerId: w }, orderBy: { version: "asc" } }),
    p.workerAvailability.findMany({ where: { workerId: w }, orderBy: { version: "asc" } }),
    p.workerCredential.findMany({ where: { workerId: w }, omit: { verifiedById: true }, orderBy: { createdAt: "asc" } }),
  ]);

  const files: Array<{ name: string; text: string; bytes?: Uint8Array }> = [];
  files.push({
    name: "README.txt",
    text: [
      `Turfcut data export for ${worker.displayName}`,
      `Exported ${now.toISOString()}`,
      "",
      "profile.json        your account: name, phone, email, Stripe status",
      "profile-photo.jpg   the photo of yourself you added, if any (or .png); you see it, and people in your chats do, except that an organization's staff never see a worker's photo",
      "experience.csv      the campaigns on your profile, with their verification level",
      "preferences.json    every version of your political-fit answers and consent (newest last)",
      "metrics.json        every version of your computed scorecard aggregates",
      "engagements.csv     jobs you applied to, were invited to, claimed or worked",
      "mutes.json          organizations you muted (they can't invite you)",
      "notifications.csv   the notices Turfcut showed you, and when you marked them read",
      "engagement-history.csv  each step of those: offers, reviews, reasons and notes (yours to read, or Turfcut's on closure)",
      "shifts.csv          your shifts, with the supervisor's review",
      "work-events.csv     the field ledger: every check-in, count, break, packet, correction",
      "reviews.csv         every supervisor review decision",
      "pay-lines.csv       every pay line recorded for you, with its current status",
      "pay-events.csv      the history of each pay line",
      "transfers.csv       payments sent to your Stripe account, each with its state as its receipt reads it: sending, sent, failed (not sent), partly-reversed or reversed. reversedCents and keptCents are filled once Stripe confirmed the payment or a reversal; nothing is filled while it's sending or after it failed. amountCents is Turfcut's record; keptCents and reversedCents are out of the amount sent: Turfcut's record, unless Stripe reported a different amount, which stripeSentCents then gives. A failure Stripe later overtook by sending the money reads sent; the earlier failure stays in pay-events.csv.",
      "disputes.csv        pay disputes you opened and how they were answered",
      "messages.csv        messages you sent, with any edits or deletions",
      "sharing.json        every version of who sees what, and whether you can be found",
      "availability.json   every version of your usual week, dates and note",
      "credentials.csv     every credential row: additions, edits and removals",
      "credential-photos.csv  every certificate photo you added, and when and why each was deleted",
      "credential-photo-looks.csv  each time an organization looked at or downloaded one of them",
      "credential-photos/  the photos you have now, as Turfcut keeps them (re-encoded, no location data)",
      ...(proofs.filesNote ? ["", proofs.filesNote] : []),
      "",
      "Times are UTC (ISO 8601). Nothing here is ever deleted from Turfcut's",
      "ledger — closing your account anonymizes your name and phone and removes",
      "your login; the history stays as it was recorded.",
      "",
    ].join("\n"),
  });
  files.push({ name: "profile.json", text: json({ ...worker, email: actor.email ?? null, profileId: actor.userId }) });
  files.push({ name: "experience.csv", text: csvTable(experience) });
  files.push({ name: "preferences.json", text: json(preferences) });
  files.push({ name: "metrics.json", text: json(metrics) });
  files.push({ name: "sharing.json", text: json(sharing) });
  files.push({ name: "availability.json", text: json(availability) });
  // Which organization verified a row is the worker's to know (others see only that one did).
  const verifiers = await loadVerifiers(w);
  files.push({ name: "credential-photos.csv", text: csvTable(proofs.rows, ["id", "credentialId", "side", "shared", "sha256", "sizeBytes", "width", "height", "createdAt", "deletedAt", "deletionReason"]) });
  files.push({ name: "credential-photo-looks.csv", text: csvTable(proofs.looks, ["photoId", "organization", "at", "downloaded"]) });
  // The profile photo, if there is one (lib/profile-photo). A storage failure leaves it out rather than failing the export.
  const photo = await ownPhoto(actor.userId, photoRecords(), opts.photoStore ?? supabasePhotoStore()).catch((e) => {
    console.error("[turfcut] the profile photo could not be added to a data export", actor.userId, e);
    return null;
  });
  if (photo && !photo.unchanged) files.push({ name: `profile-photo.${photo.type === "image/png" ? "png" : "jpg"}`, text: "", bytes: photo.bytes });
  // Binary entries: the photo bytes, with no text.
  files.push(...proofs.files.map((f) => ({ ...f, text: "" })));
  files.push({ name: "credentials.csv", text: csvTable(credentials.map((c) => ({ ...c, verifiedByOrg: verifiers.get(c.id)?.org ?? "" }))) });
  files.push({ name: "notifications.csv", text: csvTable(notices.map((n) => ({ id: n.id, kind: n.kind, engagementId: n.engagementId ?? "", postId: n.postId ?? "", at: n.createdAt, readAt: n.readAt ?? "" })), ["id", "kind", "engagementId", "postId", "at", "readAt"]) });
  files.push({ name: "mutes.json", text: json(mutes.map((m) => ({ organization: m.org.name, since: m.createdAt }))) });
  files.push({ name: "engagements.csv", text: csvTable(engagements.map((e) => ({ id: e.id, jobId: e.job.id, job: e.job.title, organization: e.job.org.name, pay: payWord(e.job.compensationMethod), status: e.status, createdAt: e.createdAt, updatedAt: e.updatedAt, inviteNote: e.inviteNote ?? "", inviteExpiresAt: e.inviteExpiresAt ?? "", applicationSnapshot: e.applicationSnapshot }))) });
  files.push({
    name: "engagement-history.csv",
    text: csvTable(
      history.map((h) => ({ id: h.id, engagementId: h.engagementId, step: h.type, at: h.createdAt, byMe: h.actorId === actor.userId, reasonCode: h.reasonCode ?? "", note: h.note ?? "" })),
      ["id", "engagementId", "step", "at", "byMe", "reasonCode", "note"]
    ),
  });
  files.push({
    name: "shifts.csv",
    text: csvTable(
      shifts.map((s) => {
        const review = [...s.validations].reverse().find((v) => v.workEventId === null);
        return { id: s.id, job: s.engagement.job.title, organization: s.engagement.job.org.name, pay: payWord(s.engagement.job.compensationMethod), startsAt: s.startsAt, endsAt: s.endsAt, status: s.status, checkInAt: s.checkInAt, checkOutAt: s.checkOutAt, stagingLocation: s.stagingLocation, review: review?.status ?? "", reviewReason: review?.reason ?? "", reviewedAt: review?.createdAt ?? "" };
      }),
      ["id", "job", "organization", "pay", "startsAt", "endsAt", "status", "checkInAt", "checkOutAt", "stagingLocation", "review", "reviewReason", "reviewedAt"]
    ),
  });
  files.push({ name: "work-events.csv", text: csvTable(shifts.flatMap((s) => s.events.map((e) => ({ id: e.id, shiftId: s.id, type: e.type, at: e.createdAt, byMe: e.actorId === actor.userId, payload: e.payload }))), ["id", "shiftId", "type", "at", "byMe", "payload"]) });
  files.push({ name: "reviews.csv", text: csvTable(shifts.flatMap((s) => s.validations.map((v) => ({ id: v.id, shiftId: s.id, workEventId: v.workEventId, status: v.status, reason: v.reason, at: v.createdAt }))), ["id", "shiftId", "workEventId", "status", "reason", "at"]) });
  const openShifts = new Set(disputes.filter((d) => !d.resolution).map((d) => d.shiftId));
  files.push({
    name: "pay-lines.csv",
    text: csvTable(
      lines.map((l) => {
        const st = lineState(l, l.events.map((e) => ({ type: e.type, createdAt: e.createdAt, reason: e.reason, transferId: e.transferId, providerRef: e.providerRef })), !!l.shiftId && openShifts.has(l.shiftId));
        return { id: l.id, organization: l.org.name, shiftId: l.shiftId, kind: l.kind, amountCents: l.amountCents, status: st.status, approvedAt: st.approvedAt, paidAt: st.paidAt, paidRef: st.paidRef, heldReason: st.heldReason, adjustsId: l.adjustsId, basis: l.basis, createdAt: l.createdAt };
      }),
      ["id", "organization", "shiftId", "kind", "amountCents", "status", "approvedAt", "paidAt", "paidRef", "heldReason", "adjustsId", "basis", "createdAt"]
    ),
  });
  files.push({ name: "pay-events.csv", text: csvTable(lines.flatMap((l) => l.events.map((e) => ({ id: e.id, payoutId: l.id, type: e.type, reason: e.reason, transferId: e.transferId, providerRef: e.providerRef, at: e.createdAt }))), ["id", "payoutId", "type", "reason", "transferId", "providerRef", "at"]) });
  // Each transfer's state is the receipt's own reading (#117), from the same read as its row.
  files.push({
    name: "transfers.csv",
    text: csvTable(
      transfers.map((t) => ({ id: t.id, receipt: receiptNumber(t.receiptNo), organization: t.orgName, amountCents: t.amountCents, destination: t.destination, createdAt: t.createdAt, ...transferExportState(t.receipt) })),
      ["id", "receipt", "organization", "amountCents", "destination", "createdAt", ...TRANSFER_EXPORT_COLUMNS]
    ),
  });
  files.push({
    name: "disputes.csv",
    text: csvTable(
      disputes.map((d) => ({ id: d.id, organization: d.org.name, shiftId: d.shiftId, payoutId: d.payoutId, reason: d.reason, openedAt: d.createdAt, outcome: d.resolution?.outcome ?? "", response: d.resolution?.response ?? "", resolvedAt: d.resolution?.createdAt ?? "" })),
      ["id", "organization", "shiftId", "payoutId", "reason", "openedAt", "outcome", "response", "resolvedAt"]
    ),
  });
  files.push({
    name: "messages.csv",
    text: csvTable(
      messages.map((m) => ({ id: m.id, conversationId: m.conversation.id, kind: m.conversation.kind, job: m.conversation.engagement?.job.title ?? "", sentAt: m.createdAt, body: m.body, attachment: m.attachmentName ?? "", revisions: m.revisions.map((r) => ({ kind: r.kind, body: r.body, at: r.createdAt })) })),
      ["id", "conversationId", "kind", "job", "sentAt", "body", "attachment", "revisions"]
    ),
  });
  return files;
}
