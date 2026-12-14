/**
 * Phone banking, switched off (prisma/pb1-phone-banking.sql): the rules a
 * PHONE job follows once it can exist. Counted as calls made (CALL) and
 * conversations reached (CONTACT), never doors or signatures; paid per
 * conversation, never per dial.
 */
import { describe, expect, it } from "vitest";
import { computeShiftPay } from "@/lib/pay";
import { verifiedWork } from "@/lib/scorecard";
import { shiftState, timelineProblem, workerAction, ENTERABLE, correctionAction, CONVERSATIONS_OVER_CALLS, type FieldEvent, type ShiftFacts } from "@/lib/field-day";
import { availableColumns, defaultColumns } from "@/lib/applicants";
import { sharingFromRow, DEFAULT_SHARING } from "@/lib/sharing";
import { JOB_TYPES, PHONE_BANKING_NOT_YET, payParts, validateJob } from "@/lib/jobs";
import { readQueued } from "@/lib/offline-sync";

const T0 = new Date("2026-10-05T15:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const ev = (type: string, min: number, payload: Record<string, unknown> = {}): FieldEvent & { id: string } => ({ id: `${type}-${min}`, type, payload, actorId: "w", createdAt: at(min) });
const shift = (events: FieldEvent[] = [], workType: ShiftFacts["workType"] = "PHONE"): ShiftFacts => ({ status: "ACTIVE", startsAt: T0, endsAt: at(4 * 60), workType, events, validations: [] });
const onShift = (workType: ShiftFacts["workType"] = "PHONE") => shift([ev("CHECK_IN", 0, { locationChecked: false })], workType);
const log = (unit: "signatures" | "doors" | "calls" | "contacts", count = 1) => ({ kind: "log" as const, unit, count });

describe("phone banking: what a worker logs", () => {
  it("a phone shift logs calls made and conversations reached", () => {
    expect(workerAction(onShift(), log("calls", 12), at(30))).toEqual({ ok: true, event: { type: "CALL", payload: { count: 12 } } });
    const dialed = shift([ev("CHECK_IN", 0, { locationChecked: false }), ev("CALL", 10, { count: 12 })]);
    expect(workerAction(dialed, log("contacts", 3), at(30))).toEqual({ ok: true, event: { type: "CONTACT", payload: { count: 3 } } });
  });

  it("a phone shift refuses doors and signatures; other shifts refuse calls", () => {
    expect(workerAction(onShift(), log("doors"), at(30))).toEqual({ ok: false, reason: "Doors are for canvass shifts." });
    expect(workerAction(onShift(), log("signatures"), at(30))).toEqual({ ok: false, reason: "Signatures are for petition shifts." });
    expect(workerAction(onShift("CANVASS"), log("calls"), at(30))).toEqual({ ok: false, reason: "Calls are for phone banking shifts." });
    expect(workerAction(onShift("PETITION"), log("calls"), at(30))).toEqual({ ok: false, reason: "Calls are for phone banking shifts." });
    expect(workerAction(onShift("PETITION"), log("contacts"), at(30))).toEqual({ ok: false, reason: "Contacts are for canvass and phone banking shifts." });
  });

  it("the petition and canvass rules are unchanged", () => {
    expect(workerAction(onShift("PETITION"), log("signatures"), at(30)).ok).toBe(true);
    expect(workerAction(onShift("CANVASS"), log("doors"), at(30)).ok).toBe(true);
    expect(workerAction(onShift("CANVASS"), log("contacts"), at(30)).ok).toBe(true);
    expect(workerAction(onShift("CANVASS"), log("signatures"), at(30)).ok).toBe(false);
  });

  it("an unknown unit is refused, not written", () => {
    expect(workerAction(onShift(), { kind: "log", unit: "texts" as never, count: 1 }, at(30))).toEqual({ ok: false, reason: "Pick what to log." });
  });

  it("the shift's tally keeps calls and conversations apart", () => {
    const st = shiftState(shift([ev("CHECK_IN", 0), ev("CALL", 5, { count: 10 }), ev("CONTACT", 6, { count: 2 }), ev("CALL", 20), ev("CONTACT", 21)]));
    expect([st.calls, st.contacts, st.doors, st.signatures]).toEqual([11, 3, 0, 0]);
  });

  it("area sharing and app totals stay with their own kinds of work", () => {
    expect(workerAction(onShift(), { kind: "share_area", on: true, consent: 2 }, at(30)).ok).toBe(false);
    expect(workerAction(onShift(), { kind: "app_counts", app: "minivan" as never, doors: 1, contacts: 1 }, at(30)).ok).toBe(false);
  });
});

describe("phone banking: a supervisor's record", () => {
  it("calls can be entered and corrected like any count", () => {
    expect(ENTERABLE).toContain("CALL");
    const r = correctionAction(shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 120)]), { kind: "enter_event", type: "CALL", at: at(60), count: 40, reason: "Dialer export" }, "sup", at(200));
    expect(r).toMatchObject({ ok: true, event: { type: "CALL", payload: { count: 40, enteredBy: "sup", reason: "Dialer export" } } });
    const onCanvass = correctionAction(shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 120)], "CANVASS"), { kind: "enter_event", type: "CALL", at: at(60), count: 40, reason: "Dialer export" }, "sup", at(200));
    expect(onCanvass).toEqual({ ok: false, reason: "Calls are for phone banking shifts." });
  });

  it("a timeline is checked against the kind of shift", () => {
    const base = [ev("CHECK_IN", 0), ev("CHECK_OUT", 120)];
    const s = { startsAt: T0, endsAt: at(240) };
    expect(timelineProblem([...base, ev("CALL", 30, { count: 5 }), ev("CONTACT", 31, { count: 1 })], { ...s, workType: "PHONE" })).toBeNull();
    expect(timelineProblem([...base, ev("DOOR_KNOCK", 30, { count: 5 })], { ...s, workType: "PHONE" })).toBe("Doors are for canvass shifts.");
    expect(timelineProblem([...base, ev("CALL", 30, { count: 5 })], { ...s, workType: "CANVASS" })).toBe("Calls are for phone banking shifts.");
    expect(timelineProblem([...base, ev("CALL", 130, { count: 5 })], { ...s, workType: "PHONE" })).toBe("Work has to be logged while on shift.");
    expect(timelineProblem([...base, ev("CALL", 30, { count: 501 })], { ...s, workType: "PHONE" })).toBe("Counts are whole numbers from 1 to 500.");
  });
});

describe("phone banking: pay", () => {
  const done = [ev("CHECK_IN", 0), ev("CALL", 10, { count: 80 }), ev("CONTACT", 11, { count: 6 }), ev("CHECK_OUT", 180)];

  it("per unit pays verified conversations, never dials", () => {
    const work = verifiedWork(done, []);
    const r = computeShiftPay({ method: "PER_UNIT", rateCents: 400, workType: "PHONE", work, jurisdictionVersion: 3 });
    expect(r).toMatchObject({ ok: true, amountCents: 2400, basis: { unit: "conversation", quantity: 6, formula: "6 verified conversations × $4.00" } });
  });

  it("a shift of calls with no conversation earns nothing per unit, however many calls", () => {
    const work = verifiedWork([ev("CHECK_IN", 0), ev("CALL", 10, { count: 300 }), ev("CHECK_OUT", 180)], []);
    expect(computeShiftPay({ method: "PER_UNIT", rateCents: 400, workType: "PHONE", work, jurisdictionVersion: 3 })).toMatchObject({ ok: true, amountCents: 0 });
  });

  it("a conversation review rejected isn't paid", () => {
    const work = verifiedWork(done, [{ workEventId: "CONTACT-11", status: "REJECTED", createdAt: at(200) }]);
    expect(computeShiftPay({ method: "PER_UNIT", rateCents: 400, workType: "PHONE", work, jurisdictionVersion: 3 })).toMatchObject({ ok: true, amountCents: 0 });
  });

  it("hourly and shift-rate phone work pay as any other", () => {
    const work = verifiedWork(done, []);
    expect(computeShiftPay({ method: "HOURLY", rateCents: 2000, workType: "PHONE", work, jurisdictionVersion: 1 })).toMatchObject({ ok: true, amountCents: 6000 });
    expect(computeShiftPay({ method: "SHIFT_RATE", rateCents: 9000, workType: "PHONE", work, jurisdictionVersion: 1 })).toMatchObject({ ok: true, amountCents: 9000 });
  });

  it("the rate reads as per conversation", () => {
    expect(payParts("PER_UNIT", 400, "PHONE")).toEqual({ amount: "$4", unit: "verified conversation", short: "verified conversation" });
  });
});

describe("phone banking stays off", () => {
  it("no form or filter offers it, and a job can't be posted as one", () => {
    expect(JOB_TYPES.map((t) => t.value)).not.toContain("PHONE");
    const v = validateJob({ type: "PHONE" });
    expect(!v.ok && v.errors.type).toBe(PHONE_BANKING_NOT_YET);
  });

  it("a recruiter's applicant table shows no door or signature columns for it", () => {
    const job = { type: "PHONE" as const, startsAt: null, endsAt: null, requirements: {} as never, state: "CO" };
    expect(availableColumns(job)).toEqual(["applied", "stage", "showRate", "shifts"]);
    expect(defaultColumns(job)).toEqual(["applied", "showRate", "stage"]);
  });

  it("sharing keeps only the work types its page offers", () => {
    const row = { outputAudience: "RELATIONSHIP", qualityAudience: "RELATIONSHIP", reliabilityAudience: "RELATIONSHIP", historyAudience: "RELATIONSHIP", availabilityAudience: "RELATIONSHIP", credentialsAudience: "RELATIONSHIP", volunteerAudience: "NOBODY", readReceipts: true, findable: true, workTypes: ["PHONE", "PETITION"], homeArea: "Denver", travelMiles: 10 } as const;
    expect(sharingFromRow(row).workTypes).toEqual(["PETITION"]);
    expect(DEFAULT_SHARING.workTypes).toEqual([]);
  });

  it("calls logged offline sync like any other count", () => {
    const clientId = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
    expect(readQueued({ clientId, at: T0.getTime(), action: { kind: "log", unit: "calls", count: 4 } })?.action).toEqual({ kind: "log", unit: "calls", count: 4 });
  });
});

describe("phone banking: review fixes", () => {
  it("a supervisor can correct a call's count and time", () => {
    const s = shift([ev("CHECK_IN", 0), ev("CALL", 30, { count: 800 }), ev("CHECK_OUT", 120)]);
    const r = correctionAction(s, { kind: "correct_event", eventId: "CALL-30", count: 80, at: at(40), reason: "Typo: 80 dials" }, "sup", at(200));
    expect(r.ok).toBe(true);
  });

  it("conversations can't run ahead of the calls logged", () => {
    expect(workerAction(onShift(), log("contacts", 500), at(30))).toEqual({ ok: false, reason: CONVERSATIONS_OVER_CALLS });
    const dialed = shift([ev("CHECK_IN", 0, { locationChecked: false }), ev("CALL", 10, { count: 3 }), ev("CONTACT", 11, { count: 2 })]);
    expect(workerAction(dialed, log("contacts", 1), at(30)).ok).toBe(true);
    expect(workerAction(dialed, log("contacts", 2), at(30))).toEqual({ ok: false, reason: CONVERSATIONS_OVER_CALLS });
    const s = { startsAt: T0, endsAt: at(240), workType: "PHONE" as const };
    expect(timelineProblem([ev("CHECK_IN", 0), ev("CALL", 10, { count: 2 }), ev("CONTACT", 11, { count: 400 }), ev("CHECK_OUT", 120)], s)).toBe(CONVERSATIONS_OVER_CALLS);
    const r = correctionAction(shift([ev("CHECK_IN", 0), ev("CALL", 10, { count: 2 }), ev("CONTACT", 11, { count: 1 }), ev("CHECK_OUT", 120)]), { kind: "correct_event", eventId: "CONTACT-11", count: 400, reason: "Recount from the call sheet" }, "sup", at(200));
    expect(r).toEqual({ ok: false, reason: CONVERSATIONS_OVER_CALLS });
    // A supervisor's entries are judged on the shift's totals, not their order: a conversation timed before its call is fine.
    expect(timelineProblem([ev("CHECK_IN", 0), ev("CONTACT", 9, { count: 1 }), ev("CALL", 10, { count: 1 }), ev("CHECK_OUT", 120)], s)).toBeNull();
    // Lowering the calls below the conversations is refused: lower the conversations first.
    const lower = correctionAction(shift([ev("CHECK_IN", 0), ev("CALL", 10, { count: 5 }), ev("CONTACT", 11, { count: 4 }), ev("CHECK_OUT", 120)]), { kind: "correct_event", eventId: "CALL-10", count: 3, reason: "Recount from the call sheet" }, "sup", at(200));
    expect(lower).toEqual({ ok: false, reason: CONVERSATIONS_OVER_CALLS });
    // Canvass contacts are not tied to calls.
    expect(workerAction(onShift("CANVASS"), log("contacts", 5), at(30)).ok).toBe(true);
  });

  it("a unit named like an object property is refused, not thrown", () => {
    for (const unit of ["constructor", "toString", "__proto__"]) expect(workerAction(onShift(), { kind: "log", unit: unit as never, count: 1 }, at(30))).toEqual({ ok: false, reason: "Pick what to log." });
  });
});
