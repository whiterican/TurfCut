/* Volunteers, slice 1 (docs/product/VOLUNTEERS.md), on real Postgres: the migration is safe to run twice (run.sh runs
   prisma/v1-volunteers.sql again after the setup), a volunteer job has no pay rate and is a canvass once published,
   no pay line can be written for it whatever the code does, a reviewed volunteer shift gets its validation and no
   payout, a job with people on it cannot turn from paid to volunteer or back, and the worker's volunteer-history
   audience is nobody by default and is carried from one sharing version to the next. */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadFieldWindow, supervisorShiftAction } from "@/lib/field-day-data";
import { loadWorkerEarnings, openDispute } from "@/lib/pay-data";
import { closureFacts, exportAccount } from "@/lib/account-data";
import { closureProblems } from "@/lib/account-closure";
import { loadFeed, publishJob, saveDraftProgress, updatePublishedJob } from "@/lib/jobs-data";
import { validateDraft, validateJob, volunteeringLive, VOLUNTEERING_NOT_YET } from "@/lib/jobs";
import { approveJurisdictionVersion, proposeJurisdictionVersion } from "@/lib/admin-jurisdictions-data";
import { readRules } from "@/lib/jurisdiction-rules";
import { loadSharing, saveSharing } from "@/lib/sharing-data";
import { loadOrgProfile } from "@/lib/org-profile-data";
import { orgHasFitRelationship, orgHasRelationship, savePreferences } from "@/lib/political-fit-data";
import { loadOrgScorecard } from "@/lib/shared-scorecard-data";
import { DEFAULT_SHARING, SHARING_TEXT_VERSION } from "@/lib/sharing";
import { acceptEngagement, applyToJob, claimJob, inviteWorker, moveEngagement } from "@/lib/engagements-data";
import { cancellationOf } from "@/lib/scorecard";
import { loadScorecardShifts, loadVolunteerRecord } from "@/lib/scorecard-data";
import { HIRED_FOR_PAY_NOTE, paidVolunteerMessage, VOLUNTEER_NO_DISPUTE, VOLUNTEER_SHIFT_UNDER_WAY } from "@/lib/volunteer-engagements";

const ORG = "00000000-0000-0000-0000-000000000001";
const W1 = "00000000-0000-0000-0000-000000000101";
const W2 = "00000000-0000-0000-0000-000000000102";
const W3 = "00000000-0000-0000-0000-000000000103";
const JUR = "00000000-0000-0000-0000-000000000021"; // the seeded CO/Denver profile
const OWNER = "00000000-0000-0000-0000-0000000009b1";
const H = 3_600_000;
let fails = 0;
const check = (l: string, c: unknown, d?: unknown) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}`, d ?? ""); } };
/** Whether a write is refused by the database, and what it said. */
const refused = async (work: () => Promise<unknown>): Promise<string | null> => {
  try { await work(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
};

(async () => {
  // On in this build (slice 5c); the first checks are about the emergency stop, TURFCUT_VOLUNTEERS=0.
  delete process.env.TURFCUT_VOLUNTEERS;
  check("volunteering is on by default in this build", volunteeringLive());
  process.env.TURFCUT_VOLUNTEERS = "0";
  const p = db();
  await p.profile.create({ data: { id: OWNER, role: "OWNER", orgId: ORG, displayName: "Vol Owner" } });
  const actor = { profileId: OWNER, orgId: ORG };
  // The organization is ready to publish (approved, terms signed, classification reviewed), and the jobs are complete,
  // so the only thing between a volunteer job and publishing is the volunteer rules.
  await p.organization.update({ where: { id: ORG }, data: { approved: true, contractorTermsSignedAt: new Date(), classificationReviewedAt: new Date() } });
  const disclosure = { campaignType: "candidate", affiliation: "nonpartisan", campaignName: "Neighbors for Denver", issues: {}, message: "Talk to your neighbors about the election." };
  const contacts = { emergency: "Field lead, 555-0100", disputes: "ops@example.org", lostMaterials: "Office, 555-0101" };
  const base = { orgId: ORG, jurisdictionId: JUR, title: "Weekend door knock", hiringMethod: { modes: ["instant_claim"] } as Prisma.InputJsonValue, headcount: 10, geography: { city: "Denver", state: "CO" } as Prisma.InputJsonValue, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * 24 * H), campaignDisclosure: disclosure as Prisma.InputJsonValue, supportContacts: contacts as Prisma.InputJsonValue };
  const job = (over: Partial<Prisma.JobUncheckedCreateInput>) => p.job.create({ data: { ...base, type: "CANVASS", compensationMethod: "VOLUNTEER", status: "DRAFT", ...over } as Prisma.JobUncheckedCreateInput });

  // --- The database's own guards on the job ---
  check("a volunteer job with a pay rate is refused", /Job_volunteer_no_rate/.test((await refused(() => job({ payRateCents: 2500 }))) ?? ""));
  check("…a rate of zero too: none means none", /Job_volunteer_no_rate/.test((await refused(() => job({ payRateCents: 0 }))) ?? ""));
  const vol = await job({});
  check("a volunteer job is stored with no rate", vol.compensationMethod === "VOLUNTEER" && vol.payRateCents === null);
  const petitionDraft = await job({ type: "PETITION", title: "Part-way petition draft" });
  check("a part-way draft may pair volunteer with petition (the builder saves as it goes)", petitionDraft.status === "DRAFT");
  check("…but it cannot be published that way", /Job_volunteer_canvass/.test((await refused(() => p.job.update({ where: { id: petitionDraft.id }, data: { status: "PUBLISHED" } }))) ?? ""));
  check("…nor created published", /Job_volunteer_canvass/.test((await refused(() => job({ type: "PETITION", status: "PUBLISHED" }))) ?? ""));
  const paid = await job({ compensationMethod: "HOURLY", payRateCents: 2500, title: "Paid canvass", status: "PUBLISHED" });
  check("paid jobs are as they were: a rate, any status", paid.payRateCents === 2500);

  // --- The emergency stop (TURFCUT_VOLUNTEERS=0): nothing below can be reached while it is set ---
  const form = { type: "CANVASS", title: "Weekend door knock", jurisdictionId: JUR, city: "Denver", state: "CO", compensationMethod: "VOLUNTEER", payRate: "", headcount: "10", hiringModes: ["instant_claim"] };
  const profile = await p.jurisdictionProfile.findUniqueOrThrow({ where: { id: JUR } });
  const rules = profile.rules as Record<string, unknown>;
  const offForm = validateJob(form);
  check("while volunteering is stopped, the form refuses a volunteer job", !offForm.ok && offForm.errors.compensationMethod === VOLUNTEERING_NOT_YET, offForm);
  const offPublish = await publishJob(vol.id, ORG, OWNER);
  check("…a stored one cannot be published", !offPublish.ok && offPublish.reasons.includes(VOLUNTEERING_NOT_YET), offPublish);
  const versionsBefore = await p.jurisdictionProfile.count();
  const offRules = await proposeJurisdictionVersion({ userId: OWNER, staff: true }, { state: "CO", locality: "Denver", rules: { ...readRules(profile.rules), compensationAllowed: ["HOURLY", "VOLUNTEER"] }, effectiveFrom: null, reason: "A crafted request" });
  check("…and staff cannot list it on a rule profile, whatever is posted", !offRules.ok && offRules.message.includes("can't be allowed on a rule profile right now"), offRules);
  check("…no version was written", (await p.jurisdictionProfile.count()) === versionsBefore);

  // --- From here on: the rules with volunteering on, as in production (no stop set) ---
  delete process.env.TURFCUT_VOLUNTEERS;

  // --- The app's rules: the form, the draft writer, the publish gate ---
  const withRate = validateJob({ ...form, payRate: "25" });
  check("the form refuses a rate on a volunteer job", !withRate.ok && /no pay rate/.test(withRate.errors.payRate ?? ""), withRate);
  const asPetition = validateJob({ ...form, type: "PETITION" });
  check("…and volunteer petition circulation", !asPetition.ok && /canvassing only/.test(asPetition.errors.compensationMethod ?? ""), asPetition);
  // A paid draft turned into a volunteer one loses its rate (the database would refuse it otherwise).
  const paidDraft = await job({ compensationMethod: "HOURLY", payRateCents: 2500, title: "Was paid" });
  const d = validateDraft({ ...form, title: "Was paid" });
  check("(the draft reads as volunteer with no rate)", d.ok && d.draft.compensationMethod === "VOLUNTEER" && d.draft.payRateCents === null, d);
  if (d.ok) await saveDraftProgress(ORG, OWNER, paidDraft.id, d.draft);
  const turned = await p.job.findUniqueOrThrow({ where: { id: paidDraft.id } });
  check("a paid draft saved as volunteer loses its rate", turned.compensationMethod === "VOLUNTEER" && turned.payRateCents === null, { method: turned.compensationMethod, rate: turned.payRateCents });
  // A later save that sends a rate but no usable method (a stale or tampered page) must not put a rate back on it.
  const stale = validateDraft({ ...form, title: "Was paid", compensationMethod: "", payRate: "25" });
  check("(a save with no method but a rate reads as: rate 2500, method left alone)", stale.ok && stale.draft.payRateCents === 2500 && !("compensationMethod" in stale.draft), stale);
  const staleSave = stale.ok ? await refused(() => saveDraftProgress(ORG, OWNER, paidDraft.id, stale.draft)) : "not ok";
  const after = await p.job.findUniqueOrThrow({ where: { id: paidDraft.id } });
  check("…and the volunteer draft keeps no rate: saved without an error", staleSave === null && after.compensationMethod === "VOLUNTEER" && after.payRateCents === null, { staleSave, rate: after.payRateCents });

  const noRule = await publishJob(vol.id, ORG, OWNER);
  check("no rule profile lists volunteer work yet, so it cannot publish: a clear reason, never a silent default", !noRule.ok && noRule.reasons.some((r) => /rules don't cover volunteer work yet/.test(r)), noRule);
  check("…and it stayed a draft", (await p.job.findUniqueOrThrow({ where: { id: vol.id } })).status === "DRAFT");
  await p.jurisdictionProfile.update({ where: { id: JUR }, data: { rules: { ...rules, compensationAllowed: ["HOURLY", "VOLUNTEER"] } } });
  const withRule = await publishJob(vol.id, ORG, OWNER);
  check("once the profile lists it, the volunteer job publishes, with no pay rate asked for", withRule.ok && (await p.job.findUniqueOrThrow({ where: { id: vol.id } })).status === "PUBLISHED", withRule);

  // --- Finding it (slice 2): the feed's volunteer filter, straight from the database ---
  const volFeed = await loadFeed(null, { pay: "volunteer" });
  const paidFeed = await loadFeed(null, { pay: "paid" });
  const allFeed = await loadFeed(null, {});
  check("the feed's volunteer filter lists volunteer jobs only, and they are in the unfiltered feed too", volFeed.jobs.length > 0 && volFeed.jobs.every((j) => j.compensationMethod === "VOLUNTEER") && volFeed.jobs.some((j) => j.id === vol.id) && allFeed.jobs.some((j) => j.id === vol.id), volFeed.jobs.map((j) => j.compensationMethod));
  const withMin = await loadFeed(null, { pay: "volunteer", minRateCents: 2000 });
  check("a minimum rate doesn't empty the volunteer filter (it is about paid work)", withMin.jobs.length === volFeed.jobs.length, { withMin: withMin.jobs.length, vol: volFeed.jobs.length });
  check("…and the paid filter leaves every volunteer job out", paidFeed.jobs.every((j) => j.compensationMethod !== "VOLUNTEER") && paidFeed.jobs.length === allFeed.jobs.length - volFeed.jobs.length, { paid: paidFeed.jobs.length, all: allFeed.jobs.length });

  // --- No pay for volunteer work ---
  const eng = await p.engagement.create({ data: { jobId: vol.id, workerId: W1, status: "ACTIVE" } });
  const start = new Date(Date.now() - 6 * H);
  const shift = await p.shift.create({ data: { engagementId: eng.id, startsAt: start, endsAt: new Date(start.getTime() + 4 * H), status: "COMPLETED", checkInAt: start, checkOutAt: new Date(start.getTime() + 4 * H) } });
  await p.workEvent.createMany({ data: [{ type: "CHECK_IN", at: 0 }, { type: "DOOR_KNOCK", at: 1 }, { type: "DOOR_KNOCK", at: 2 }, { type: "CONTACT", at: 2.1 }, { type: "CHECK_OUT", at: 4 }].map((e) => ({ shiftId: shift.id, type: e.type as never, payload: {}, createdAt: new Date(start.getTime() + e.at * H) })) });
  const line = { workerId: W1, orgId: ORG, kind: "SHIFT" as const, amountCents: 1000, createdById: OWNER };
  check("the database refuses a pay line for a volunteer engagement", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, engagementId: eng.id, shiftId: shift.id } }))) ?? ""));
  check("…named by its shift alone", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, shiftId: shift.id } }))) ?? ""));
  check("…an adjustment too", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, kind: "ADJUSTMENT", engagementId: eng.id } }))) ?? ""));

  const review = await supervisorShiftAction(actor, shift.id, { kind: "closeout", status: "APPROVED", reason: null });
  check("a volunteer shift is reviewed like any other", review.ok, review);
  const validations = await p.validation.findMany({ where: { shiftId: shift.id, workEventId: null } });
  check("…its approval is on record, so the doors are verified", validations.length === 1 && validations[0].status === "APPROVED" && validations[0].reviewerId === OWNER, validations);
  // The third thing a pay line can name is the approval it pays.
  check("a pay line naming only that approval is refused", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, validationId: validations[0]?.id } }))) ?? ""));
  check("…and no pay line was written", (await p.payout.count({ where: { OR: [{ shiftId: shift.id }, { engagementId: eng.id }] } })) === 0);
  const again = await supervisorShiftAction(actor, shift.id, { kind: "closeout", status: "REJECTED", reason: "Wrong turf" });
  check("…it can be re-reviewed, still with no pay line", again.ok && (await p.payout.count({ where: { shiftId: shift.id } })) === 0, again);

  // --- Paid work is untouched ---
  const paidEng = await p.engagement.create({ data: { jobId: paid.id, workerId: W1, status: "ACTIVE" } });
  const paidShift = await p.shift.create({ data: { engagementId: paidEng.id, startsAt: start, endsAt: new Date(start.getTime() + 4 * H), status: "COMPLETED", checkInAt: start, checkOutAt: new Date(start.getTime() + 4 * H) } });
  await p.workEvent.createMany({ data: [{ type: "CHECK_IN", at: 0 }, { type: "CHECK_OUT", at: 4 }].map((e) => ({ shiftId: paidShift.id, type: e.type as never, payload: {}, createdAt: new Date(start.getTime() + e.at * H) })) });
  const paidReview = await supervisorShiftAction(actor, paidShift.id, { kind: "closeout", status: "APPROVED", reason: null });
  const paidLines = await p.payout.findMany({ where: { shiftId: paidShift.id } });
  check("a paid shift still gets its pay line: 4 hours at $25", paidReview.ok && paidLines.length === 1 && paidLines[0].amountCents === 10_000, { paidReview, paidLines: paidLines.map((l) => l.amountCents) });
  // A line is refused if EITHER thing it names is volunteer work: a paid engagement cannot lend its name to a volunteer shift.
  check("a pay line naming a paid engagement and a volunteer shift is refused", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, engagementId: paidEng.id, shiftId: shift.id } }))) ?? ""));
  check("…and one naming a volunteer engagement and a paid shift", /volunteer job has no pay/.test((await refused(() => p.payout.create({ data: { ...line, engagementId: eng.id, shiftId: paidShift.id } }))) ?? ""));

  // --- The day and after: no pay anywhere for volunteer work (slice 4) ---
  const earnings = await loadWorkerEarnings(W1);
  const listed = earnings.campaigns.flatMap((c) => c.shifts.map((x) => x.shiftId));
  check("Earnings never list a volunteer shift, not even at $0; the paid one is there", !listed.includes(shift.id) && listed.includes(paidShift.id), listed);
  check("…and no campaign there is the volunteer job", !earnings.campaigns.some((c) => c.jobId === vol.id));
  // --- The record (slice 5): volunteer work apart from the paid scorecard ---
  const reApproved = await supervisorShiftAction(actor, shift.id, { kind: "closeout", status: "APPROVED", reason: null });
  const paidInput = (await loadScorecardShifts(W1)).map((x) => x.id);
  const volInput = (await loadScorecardShifts(W1, "volunteer")).map((x) => x.id);
  check("the scorecard (and so every shared view, Matches and Applicants) reads paid work only", reApproved.ok && paidInput.includes(paidShift.id) && !paidInput.includes(shift.id), { reApproved, paidInput });
  check("…and volunteer work is read on its own", volInput.length === 1 && volInput[0] === shift.id, volInput);
  const volRecord = await loadVolunteerRecord(W1);
  check("the volunteer record counts the verified shift, its doors and contacts, and the organization", !!volRecord && volRecord.verifiedShifts === 1 && volRecord.doorsAttempted === 2 && volRecord.contacts === 1 && volRecord.organizationsCount === 1 && volRecord.campaigns.some((c) => c.jobId === vol.id), volRecord);
  check("a worker with no volunteer shift has no volunteer record", (await loadVolunteerRecord(W3)) === null);
  const exported = await exportAccount({ userId: W1, workerId: W1 });
  const shiftsCsv = exported.find((f) => f.name === "shifts.csv")?.text ?? "";
  const engCsv = exported.find((f) => f.name === "engagements.csv")?.text ?? "";
  const rowOf = (csv: string, id: string) => csv.split("\n").find((l) => l.startsWith(`"${id}"`)) ?? "";
  check("the data export says which shifts and engagements were volunteer work", shiftsCsv.split("\n")[0].includes('"pay"') && rowOf(shiftsCsv, shift.id).includes('"volunteer"') && rowOf(shiftsCsv, paidShift.id).includes('"paid"') && rowOf(engCsv, eng.id).includes('"volunteer"'), { head: shiftsCsv.split("\n")[0], row: rowOf(shiftsCsv, shift.id), eng: rowOf(engCsv, eng.id) });
  const disputeVol = await openDispute({ workerId: W1, profileId: W1 }, shift.id, "The count on this shift was wrong by ten doors.");
  check("a pay dispute can't be opened on a volunteer shift, and says why", !disputeVol.ok && disputeVol.reason === VOLUNTEER_NO_DISPUTE, disputeVol);
  check("…none was written", (await p.payDispute.count({ where: { shiftId: shift.id } })) === 0);
  const board = await loadFieldWindow(ORG, new Date(start.getTime() - H), new Date(start.getTime() + 5 * H));
  check("the field board marks the volunteer shift, and not the paid one", board.find((r) => r.shiftId === shift.id)?.volunteer === true && board.find((r) => r.shiftId === paidShift.id)?.volunteer === false, board.map((r) => [r.jobTitle, r.volunteer]));

  // --- People signed up for one or the other ---
  check("a volunteer job with people on it cannot become paid", /can't change between paid and volunteer/.test((await refused(() => p.job.update({ where: { id: vol.id }, data: { compensationMethod: "HOURLY", payRateCents: 2500 } }))) ?? ""));
  check("…nor a paid one become volunteer", /can't change between paid and volunteer/.test((await refused(() => p.job.update({ where: { id: paid.id }, data: { compensationMethod: "VOLUNTEER", payRateCents: null } }))) ?? ""));
  check("…a paid job can still change how it pays", (await refused(() => p.job.update({ where: { id: paid.id }, data: { compensationMethod: "SHIFT_RATE" } }))) === null);
  // Through the app, the same switch is a reason on the form, not an error page.
  const full = validateJob({ ...form, startsAt: new Date(Date.now() + 24 * H).toISOString().slice(0, 10), endsAt: new Date(Date.now() + 20 * 24 * H).toISOString().slice(0, 10), campaignType: "candidate", affiliation: "nonpartisan", campaignName: "Neighbors for Denver", message: "Talk to your neighbors about the election.", contactEmergency: "Field lead, 555-0100", contactDisputes: "ops@example.org", contactLostMaterials: "Office, 555-0101", cancellationNoticeHours: "12" });
  check("(the complete volunteer form is valid)", full.ok, full);
  const viaApp = full.ok ? await updatePublishedJob(paid.id, ORG, OWNER, full.value) : null;
  check("editing a paid job with people on it into a volunteer one is refused with a reason", !!viaApp && !viaApp.ok && /can't change between paid and volunteer/.test(viaApp.reasons.join(" ")), viaApp);
  check("…and the job is as it was", (await p.job.findUniqueOrThrow({ where: { id: paid.id } })).compensationMethod === "SHIFT_RATE");
  const empty = await job({ compensationMethod: "HOURLY", payRateCents: 2500, title: "Nobody on it" });
  check("…and a job nobody is on may still be turned into a volunteer one", (await refused(() => p.job.update({ where: { id: empty.id }, data: { compensationMethod: "VOLUNTEER", payRateCents: null } }))) === null);
  // --- Signing up: paid or volunteer, never both, per organization (slice 3) ---
  // W1 has paid work with this organization (above), so its volunteer places are closed to them, however they start.
  const claimW1 = await claimJob(W1, W1, vol.id);
  check("someone with paid work for the organization can't claim a volunteer place with it, and is told why", !claimW1.ok && claimW1.reason === paidVolunteerMessage("worker"), claimW1);
  const volApply = await job({ status: "PUBLISHED", hiringMethod: { modes: ["application"] } as Prisma.InputJsonValue });
  const applyW1 = await applyToJob(W1, W1, volApply.id);
  check("…nor sign up on one that takes applications", !applyW1.ok && applyW1.reason === paidVolunteerMessage("worker"), applyW1);
  const inviteW1 = await inviteWorker(ORG, OWNER, volApply.id, W1);
  check("…and the organization can't invite them to one: it is told why in its own words", !inviteW1.ok && inviteW1.reason === paidVolunteerMessage("org"), inviteW1);
  check("…nothing was written for any of it", (await p.engagement.count({ where: { workerId: W1, jobId: { in: [vol.id, volApply.id] } } })) === 1);

  // W2 volunteers first, then is hired for pay: their volunteer sign-ups with the organization end, nothing is rewritten.
  const claimW2 = await claimJob(W2, W2, vol.id);
  check("someone with no paid work for the organization volunteers for it", claimW2.ok && claimW2.status === "CLAIMED", claimW2);
  const appliedW2 = await applyToJob(W2, W2, volApply.id);
  check("…and signs up on a second volunteer job of its", appliedW2.ok, appliedW2);
  const volEngW2 = claimW2.ok ? claimW2.engagementId : "";
  const soon = new Date(Date.now() + 48 * H);
  const futureShift = await p.shift.create({ data: { engagementId: volEngW2, startsAt: soon, endsAt: new Date(soon.getTime() + 4 * H), status: "SCHEDULED" } });
  const begunStart = new Date(Date.now() - H);
  const begunShift = await p.shift.create({ data: { engagementId: volEngW2, startsAt: begunStart, endsAt: new Date(begunStart.getTime() + 4 * H), status: "SCHEDULED", createdAt: new Date(Date.now() - 72 * H) } });
  const pastStart = new Date(Date.now() - 30 * H);
  const missedShift = await p.shift.create({ data: { engagementId: volEngW2, startsAt: pastStart, endsAt: new Date(pastStart.getTime() + 4 * H), status: "SCHEDULED" } });
  const paidClaim = await job({ compensationMethod: "HOURLY", payRateCents: 2500, status: "PUBLISHED" });
  const paidAppliedW2 = await applyToJob(W2, W2, (await job({ compensationMethod: "HOURLY", payRateCents: 2500, status: "PUBLISHED", hiringMethod: { modes: ["application"] } as Prisma.InputJsonValue })).id);
  check("applying for paid work leaves their volunteer places as they are (only a hire ends them)", paidAppliedW2.ok && (await p.engagement.findUniqueOrThrow({ where: { id: volEngW2 } })).status === "CLAIMED", paidAppliedW2);
  const hiredW2 = await claimJob(W2, W2, paidClaim.id);
  check("a volunteer may be hired for pay by the same organization", hiredW2.ok && hiredW2.status === "CLAIMED", hiredW2);
  const volRows = await p.engagement.findMany({ where: { workerId: W2, job: { compensationMethod: "VOLUNTEER" } }, include: { events: { orderBy: { createdAt: "asc" } } } });
  check("…which ends both their volunteer sign-ups with it", volRows.length === 2 && volRows.every((e) => e.status === "WITHDRAWN"), volRows.map((e) => e.status));
  check("…each with a new history line saying why, the earlier lines kept", volRows.every((e) => e.events.length === 2 && e.events[1].type === "WITHDRAWN" && e.events[1].note === HIRED_FOR_PAY_NOTE), volRows.map((e) => e.events.map((x) => x.type)));
  const cancelled = await p.shift.findUniqueOrThrow({ where: { id: futureShift.id }, include: { events: true, validations: true } });
  const why = cancelled.events.find((e) => e.type === "SHIFT_CANCELLED");
  check("…its unstarted volunteer shift is cancelled, with the reason on the shift", cancelled.status === "CANCELLED" && !!why && (why.payload as { hiredForPay?: boolean }).hiredForPay === true, { status: cancelled.status, why });
  check("…and the scorecard excuses it: taking paid work is never a no-show", cancellationOf({ ...cancelled, scheduledAt: cancelled.createdAt, events: cancelled.events, validations: cancelled.validations } as never) === "excused");
  const begun = await p.shift.findUniqueOrThrow({ where: { id: begunShift.id }, include: { events: true, validations: true } });
  check("…one under way but not checked in is cancelled too, so it can't be started on an ended place", begun.status === "CANCELLED");
  check("…but not excused: its start had passed, so the job's notice rule reads it as late", cancellationOf({ ...begun, scheduledAt: begun.createdAt, cancellationNoticeHours: 24, events: begun.events, validations: begun.validations } as never) === "late");
  check("…a shift whose time already passed is left as it stands (cancelling it now would read as a no-show)", (await p.shift.findUniqueOrThrow({ where: { id: missedShift.id } })).status === "SCHEDULED");
  const againW2 = await claimJob(W2, W2, (await job({ status: "PUBLISHED" })).id);
  check("…and from then on they can't volunteer for the organization", !againW2.ok && againW2.reason === paidVolunteerMessage("worker"), againW2);

  // W3 is out volunteering when the paid hire comes: it waits for the check-out, and nothing moves meanwhile.
  const claimW3 = await claimJob(W3, W3, vol.id);
  const volEngW3 = claimW3.ok ? claimW3.engagementId : "";
  const nowStart = new Date(Date.now() - H);
  await p.shift.create({ data: { engagementId: volEngW3, startsAt: nowStart, endsAt: new Date(nowStart.getTime() + 4 * H), status: "ACTIVE", checkInAt: nowStart } });
  const paidInvite = await job({ compensationMethod: "HOURLY", payRateCents: 2500, status: "PUBLISHED", hiringMethod: { modes: ["invite"] } as Prisma.InputJsonValue });
  const inviteW3 = await inviteWorker(ORG, OWNER, paidInvite.id, W3);
  check("an organization may invite its volunteer to paid work", claimW3.ok && inviteW3.ok, { claimW3, inviteW3 });
  const acceptW3 = inviteW3.ok ? await acceptEngagement(inviteW3.engagementId, { kind: "worker", profileId: W3, workerId: W3 }) : null;
  check("accepting it while a volunteer shift with the organization is under way waits for the check-out", !!acceptW3 && !acceptW3.ok && acceptW3.reason === VOLUNTEER_SHIFT_UNDER_WAY, acceptW3);
  check("…and nothing moved: the invitation is open, the volunteer place stands", inviteW3.ok && (await p.engagement.findUniqueOrThrow({ where: { id: inviteW3.engagementId } })).status === "INVITED" && (await p.engagement.findUniqueOrThrow({ where: { id: volEngW3 } })).status === "CLAIMED");
  // The open paid invitation already counts as paid work: an offer on a volunteer application is refused too.
  const appliedW3 = await applyToJob(W3, W3, volApply.id);
  check("once invited to paid work, a new volunteer sign-up is refused", !appliedW3.ok && appliedW3.reason === paidVolunteerMessage("worker"), appliedW3);
  const appW2 = await p.engagement.findFirstOrThrow({ where: { workerId: W2, jobId: volApply.id } });
  const offerW2 = await moveEngagement(appW2.id, "offer", { kind: "org", profileId: OWNER, orgId: ORG });
  check("…and an offer on an ended volunteer application can't be made", !offerW2.ok, offerW2);

  // W4 signs up to volunteer, then applies for paid work: the organization can no longer offer the volunteer place.
  // W5 holds a volunteer invitation and a volunteer offer when they accept a paid offer: both are declined for them.
  const W4 = "00000000-0000-0000-0000-000000000104";
  const W5 = "00000000-0000-0000-0000-000000000105";
  await p.profile.createMany({ data: [{ id: W4, role: "WORKER" }, { id: W5, role: "WORKER" }] });
  await p.worker.createMany({ data: [{ id: W4, profileId: W4, displayName: "Vol Four" }, { id: W5, profileId: W5, displayName: "Vol Five" }] });
  const appliedW4 = await applyToJob(W4, W4, volApply.id);
  const paidApply = await job({ compensationMethod: "HOURLY", payRateCents: 2500, status: "PUBLISHED", hiringMethod: { modes: ["application"] } as Prisma.InputJsonValue });
  const paidAppW4 = await applyToJob(W4, W4, paidApply.id);
  const offerW4 = appliedW4.ok ? await moveEngagement(appliedW4.engagementId, "offer", { kind: "org", profileId: OWNER, orgId: ORG }) : null;
  check("a volunteer application can't be offered once the worker has applied for paid work, and the organization is told why", appliedW4.ok && paidAppW4.ok && !!offerW4 && !offerW4.ok && offerW4.reason === paidVolunteerMessage("org"), { appliedW4, paidAppW4, offerW4 });
  check("…and it is still an application: nothing moved", appliedW4.ok && (await p.engagement.findUniqueOrThrow({ where: { id: appliedW4.engagementId } })).status === "APPLIED");

  const volInvite = await job({ status: "PUBLISHED", hiringMethod: { modes: ["invite"] } as Prisma.InputJsonValue });
  // An organization reaches a worker once they've signed up with it (no directory), so the application comes first.
  const volAppW5 = await applyToJob(W5, W5, volApply.id);
  const volInviteW5 = await inviteWorker(ORG, OWNER, volInvite.id, W5);
  const volOfferW5 = volAppW5.ok ? await moveEngagement(volAppW5.engagementId, "offer", { kind: "org", profileId: OWNER, orgId: ORG }) : null;
  const paidAppW5 = await applyToJob(W5, W5, paidApply.id);
  const paidOfferW5 = paidAppW5.ok ? await moveEngagement(paidAppW5.engagementId, "offer", { kind: "org", profileId: OWNER, orgId: ORG }) : null;
  check("(W5 holds a volunteer invitation and a volunteer offer, and has a paid offer)", volInviteW5.ok && !!volOfferW5?.ok && !!paidOfferW5?.ok, { volInviteW5, volOfferW5, paidOfferW5 });
  const acceptPaidW5 = paidAppW5.ok ? await acceptEngagement(paidAppW5.engagementId, { kind: "worker", profileId: W5, workerId: W5 }) : null;
  check("accepting a paid offer hires the volunteer", !!acceptPaidW5?.ok, acceptPaidW5);
  const w5Vol = await p.engagement.findMany({ where: { workerId: W5, job: { compensationMethod: "VOLUNTEER" } }, include: { events: { orderBy: { createdAt: "asc" } } } });
  const lastType = (jobId: string) => w5Vol.find((e) => e.jobId === jobId)?.events.at(-1)?.type;
  check("…which ends the volunteer invitation and offer: both declined in their name, with the reason", w5Vol.length === 2 && w5Vol.every((e) => e.status === "DECLINED" && e.events.at(-1)?.note === HIRED_FOR_PAY_NOTE) && lastType(volInvite.id) === "INVITE_DECLINED" && lastType(volApply.id) === "OFFER_DECLINED", w5Vol.map((e) => [e.status, e.events.at(-1)?.type]));


  // A volunteer shift owes nothing, so its review never holds an account open (slice 4 review).
  const W6 = "00000000-0000-0000-0000-000000000106";
  await p.profile.create({ data: { id: W6, role: "WORKER" } });
  await p.worker.create({ data: { id: W6, profileId: W6, displayName: "Vol Six" } });
  const eng6 = await p.engagement.create({ data: { jobId: vol.id, workerId: W6, status: "ACTIVE" } });
  const s6Start = new Date(Date.now() - 8 * H);
  const shift6 = await p.shift.create({ data: { engagementId: eng6.id, startsAt: s6Start, endsAt: new Date(s6Start.getTime() + 4 * H), status: "COMPLETED", checkInAt: s6Start, checkOutAt: new Date(s6Start.getTime() + 4 * H) } });
  await p.workEvent.createMany({ data: [{ type: "CHECK_IN", at: 0 }, { type: "DOOR_KNOCK", at: 1 }, { type: "CHECK_OUT", at: 4 }].map((e) => ({ shiftId: shift6.id, type: e.type as never, payload: {}, createdAt: new Date(s6Start.getTime() + e.at * H) })) });
  const unreviewed = await closureFacts(W6);
  check("an unreviewed volunteer shift doesn't hold an account open", unreviewed.pendingReviews === 0 && closureProblems(unreviewed).length === 0, unreviewed);
  const approved6 = await supervisorShiftAction(actor, shift6.id, { kind: "closeout", status: "APPROVED", reason: null });
  const after6 = await closureFacts(W6);
  check("…nor an approved one, which never gets a pay line", approved6.ok && after6.pendingReviews === 0 && closureProblems(after6).every((x) => !/pay/i.test(x)), { approved6, after6 });

  // --- Who may see volunteer history: the worker's choice, nobody until they make one ---
  const first = await saveSharing(W1, W1, DEFAULT_SHARING);
  const row1 = await p.workerSharing.findFirstOrThrow({ where: { workerId: W1 }, orderBy: { version: "desc" } });
  check("a first sharing save shows volunteer history to nobody", first.ok && row1.volunteerAudience === "NOBODY", row1.volunteerAudience);
  // A later slice lets the worker choose; a version written with a choice must keep it through saves that don't touch it.
  const { id: _id, createdAt: _at, ...copy } = row1;
  void _id; void _at;
  await p.workerSharing.create({ data: { ...copy, version: row1.version + 1, volunteerAudience: "RELATIONSHIP" } });
  // A caller that leaves the volunteer audience out entirely (from before slice 5b) keeps the saved choice.
  const { volunteer: _v, ...withoutVolunteer } = DEFAULT_SHARING.audiences;
  void _v;
  const next = await saveSharing(W1, W1, { ...DEFAULT_SHARING, audiences: withoutVolunteer, readReceipts: !DEFAULT_SHARING.readReceipts });
  const row3 = await p.workerSharing.findFirstOrThrow({ where: { workerId: W1 }, orderBy: { version: "desc" } });
  check("a save that doesn't touch it carries the worker's choice to the new version", next.ok && row3.version === row1.version + 2 && row3.volunteerAudience === "RELATIONSHIP", { v: row3.version, a: row3.volunteerAudience, next });

  // --- The sharing setting (slice 5b): the worker chooses, organizations see totals only ---
  const loaded3 = await loadSharing(W1);
  check("the saved choice is read back as the volunteer part", loaded3.choices.audiences.volunteer === "RELATIONSHIP", loaded3.choices.audiences);
  const shownTo = await loadOrgProfile(W1, ORG);
  const sharedVol = shownTo?.volunteer;
  check("shared with organizations they work with: the organization sees totals of verified volunteer work", !!sharedVol && sharedVol !== "withheld" && sharedVol.verifiedShifts === 1 && sharedVol.doorsAttempted === 2 && sharedVol.organizationsCount === 1, sharedVol);
  check("…and never which campaigns", !JSON.stringify(sharedVol).includes(vol.title) && !JSON.stringify(sharedVol).includes("campaign"), sharedVol);
  const hide = await saveSharing(W1, W1, { ...DEFAULT_SHARING, audiences: { ...DEFAULT_SHARING.audiences, volunteer: "NOBODY" } }, { textVersion: SHARING_TEXT_VERSION });
  check("the worker can take it back with a new version (nothing rewritten)", hide.ok && hide.changed && (await p.workerSharing.count({ where: { workerId: W1 } })) === row1.version + 3, hide);
  check("…and the organization then sees it withheld", (await loadOrgProfile(W1, ORG))?.volunteer === "withheld");
  const bad = await saveSharing(W1, W1, { ...DEFAULT_SHARING, audiences: { ...DEFAULT_SHARING.audiences, volunteer: "EVERYONE" } });
  check("an unknown volunteer audience is refused, not defaulted", !bad.ok && "volunteer" in bad.errors, bad);
  const oldPage = await saveSharing(W1, W1, DEFAULT_SHARING, { textVersion: "c3-2026-10-09" });
  check("a save from a page drawn under the old wording is refused (everyone is asked again)", !oldPage.ok && "reworded" in oldPage.errors, oldPage);
  // Political fit counts paid work only: its consent never mentions volunteering (working agreement 4).
  const W7 = "00000000-0000-0000-0000-000000000107";
  await p.profile.create({ data: { id: W7, role: "WORKER" } });
  await p.worker.create({ data: { id: W7, profileId: W7, displayName: "Vol Seven" } });
  await savePreferences(W7, W7, { visibilityMode: "APPLIED_TO", identityLabels: [{ label: "independent", shared: true }], partyRelationship: null, issuePositions: {}, campaignBoundaries: [], ideologyScales: null, customIssues: null }, null);
  const appliedW7 = await applyToJob(W7, W7, volApply.id);
  check("a volunteer sign-up is a relationship for the sharing audiences (signing up counts as applying)", appliedW7.ok && (await orgHasRelationship(W7, ORG)), appliedW7);
  check("…but never for political-fit answers, which count paid work only", !(await orgHasFitRelationship(W7, ORG)));
  const fitShared = (fit: unknown) => !!(fit as { fields?: { identity?: { shared?: boolean } } } | null)?.fields?.identity?.shared;
  const volSnap = (await p.engagement.findFirstOrThrow({ where: { workerId: W7, jobId: volApply.id } })).applicationSnapshot as { fit?: unknown } | null;
  check("…so the volunteer sign-up's hiring snapshot holds none of the shared fit answers", !!volSnap && !fitShared(volSnap.fit), volSnap?.fit);
  check("…nor does the organization's view of the worker", !fitShared((await loadOrgProfile(W7, ORG))?.fit));
  const paidW7 = await applyToJob(W7, W7, paidApply.id);
  const paidSnap = (await p.engagement.findFirstOrThrow({ where: { workerId: W7, jobId: paidApply.id } })).applicationSnapshot as { fit?: unknown } | null;
  check("a paid application still carries the fit answers the worker shared, in its snapshot and the organization's view", paidW7.ok && fitShared(paidSnap?.fit) && fitShared((await loadOrgProfile(W7, ORG))?.fit), { paidW7, fit: paidSnap?.fit });
  const paidOnly = await loadOrgScorecard(W1, ORG);
  check("the shared scorecard still has no volunteer work in it (the paid canvass shift had no doors; the volunteer one had 2)", paidOnly.segments.filter((sg) => sg.workType === "CANVASS").every((sg) => sg.history !== null && sg.history.doorsAttempted === 0), paidOnly.segments.map((sg) => [sg.workType, sg.history?.doorsAttempted]));

  // --- The stop leaves running volunteer jobs alone: it blocks new ones, never strands live ones ---
  const proposed = await proposeJurisdictionVersion({ userId: OWNER, staff: true }, { state: "CO", locality: "Denver", rules: { ...readRules(rules), compensationAllowed: ["HOURLY", "VOLUNTEER"] }, effectiveFrom: null, reason: "Next version, still listing volunteer work" });
  process.env.TURFCUT_VOLUNTEERS = "0";
  const approved = proposed.ok ? await approveJurisdictionVersion({ userId: OWNER, staff: true }, proposed.id, { approvalExpiresAt: null, reason: "Approved while volunteering is stopped" }) : null;
  const liveVol = await p.job.findUniqueOrThrow({ where: { id: vol.id } });
  check("while stopped, approving a version that lists volunteer work moves the live volunteer job onto it, still published", proposed.ok && !!approved?.ok && liveVol.jurisdictionId === proposed.id && liveVol.status === "PUBLISHED", { proposed, approved, at: liveVol.jurisdictionId, status: liveVol.status });
  const W8 = "00000000-0000-0000-0000-000000000108";
  await p.profile.create({ data: { id: W8, role: "WORKER" } });
  await p.worker.create({ data: { id: W8, profileId: W8, displayName: "Vol Eight" } });
  const claimW8 = await claimJob(W8, W8, vol.id);
  check("…and it keeps taking volunteers", claimW8.ok && claimW8.status === "CLAIMED", claimW8);
  delete process.env.TURFCUT_VOLUNTEERS;

  await p.$disconnect();
  if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
