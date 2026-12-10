import { describe, expect, it } from "vitest";
import { hasCredentialNeeds, laterShifts, missingForShift, nextShiftAction, phoneIn, pickHero, readinessFacts } from "./home-hero";
import { CHECK_IN_EARLY_MIN } from "./field-day";

const s = (id: string) => ({ id });

describe("Home's hero (P0 state truth)", () => {
  it("puts a shift under way first, with an old missing check-out as a separate alert, never instead of it", () => {
    expect(pickHero(s("tue"), s("mon"), s("wed"))).toEqual({ kind: "live", shiftId: "tue", overdueAlert: "mon" });
    expect(pickHero(s("tue"), null, s("wed"))).toEqual({ kind: "live", shiftId: "tue", overdueAlert: null });
  });

  it("shows a missing check-out before the next shift, and the next shift then stays in Coming up", () => {
    const hero = pickHero(null, s("mon"), s("wed"));
    expect(hero).toEqual({ kind: "overdue", shiftId: "mon" });
    expect(laterShifts([s("wed"), s("thu")], hero)).toEqual([s("wed"), s("thu")]);
  });

  it("shows the next shift, and Coming up skips only that one", () => {
    const hero = pickHero(null, null, s("wed"));
    expect(hero).toEqual({ kind: "next", shiftId: "wed" });
    expect(laterShifts([s("wed"), s("thu"), s("fri"), s("sat"), s("sun")], hero)).toEqual([s("thu"), s("fri"), s("sat")]);
  });

  it("has nothing to show without shifts", () => {
    expect(pickHero(null, null, null)).toEqual({ kind: "none" });
    expect(laterShifts([], { kind: "none" })).toEqual([]);
  });
});

describe("the next shift's one action (M2)", () => {
  const start = new Date("2026-12-08T15:00:00Z");
  it("says Check in from the moment check-in opens, an hour before the start", () => {
    expect(nextShiftAction(start, new Date("2026-12-08T14:00:00Z"))).toMatchObject({ label: "Check in", checkInOpen: true });
    expect(nextShiftAction(start, new Date("2026-12-08T15:30:00Z")).checkInOpen).toBe(true);
  });
  it("says Get ready before then, and when check-in opens", () => {
    expect(nextShiftAction(start, new Date("2026-12-08T13:59:59Z"))).toEqual({ label: "Get ready for this shift", checkInOpen: false });
  });
  it("follows the rule the field day enforces", () => {
    const opens = new Date(start.getTime() - CHECK_IN_EARLY_MIN * 60_000);
    expect(nextShiftAction(start, opens).checkInOpen).toBe(true);
    expect(nextShiftAction(start, new Date(opens.getTime() - 1)).checkInOpen).toBe(false);
  });
});

describe("a support contact's phone number", () => {
  it("finds a US number however it's written, and says which it dials", () => {
    for (const t of ["Dana Ruiz, (303) 555-0100", "303-555-0100", "call 303.555.0100 any time", "+1 303 555 0100", "1-303-555-0100", "303\u2013555\u20130100", "303/555-0100", "303-555-0100 x12"])
      expect(phoneIn(t), t).toEqual({ href: "tel:+13035550100", display: "(303) 555-0100" });
    expect(phoneIn("Call 911, then Dana 720-555-0199")?.display).toBe("(720) 555-0199");
  });
  it("links nothing that isn't a whole US number (the Fable review, Dec 7)", () => {
    for (const t of ["Dana Ruiz", "ops@example.org", "ext 5550", "555-0100", "Precinct 30355501001", "+49 301 234 5678", "011 52 555 123 4567", "+52 155 512 3456", "+353 871 234 5678", "+61 412 345 6789", "Shift code 100 200 3000, call Dana", "ID 12-345-678-9012", "012-345-6789", "+44 20 7946 0958"])
      expect(phoneIn(t), t).toBeNull();
  });
});

describe("readiness for the next shift (M2)", () => {
  const job = (requirements: unknown, providesTraining = false) => readinessFacts({ type: "PETITION", requirements, geography: { state: "CO" }, providesTraining, jurisdiction: { rules: {} } });
  const badgeJob = job({ badge: true });
  let n = 0;
  const cred = (expiresOn: string | null, extra: Partial<{ removed: boolean; supersedesId: string | null; id: string }> = {}) => ({
    id: extra.id ?? `c${++n}`, kind: "OTHER" as const, label: "Badge", state: "CO", expiresOn: expiresOn ? new Date(`${expiresOn}T00:00:00Z`) : null,
    supersedesId: extra.supersedesId ?? null, removed: extra.removed ?? false, createdAt: new Date(`2026-01-0${(n % 9) + 1}T00:00:00Z`),
  });
  const ends = new Date("2026-12-09T02:00:00Z"); // 7 pm Dec 8 in Denver, Dec 8 in Hawaii

  it("has nothing to say for a job with no needs, or needs the organization's training covers", () => {
    expect(hasCredentialNeeds(job({}))).toBe(false);
    expect(hasCredentialNeeds(job({ badge: true, training: "basics" }, true))).toBe(false);
    expect(hasCredentialNeeds(badgeJob)).toBe(true);
  });
  it("counts a credential through the shift's last day, and one that lapses before then as missing now", () => {
    expect(missingForShift(badgeJob, [cred("2026-12-08")], ends)).toEqual([]);
    expect(missingForShift(badgeJob, [cred("2026-12-07")], ends)).toEqual(["Badge"]);
    expect(missingForShift(badgeJob, [cred(null)], ends)).toEqual([]);
  });
  it("counts an overnight shift on the day it ends", () => {
    expect(missingForShift(badgeJob, [cred("2026-12-08")], new Date("2026-12-09T14:00:00Z"))).toEqual(["Badge"]);
  });
  it("ignores a removed or superseded row", () => {
    expect(missingForShift(badgeJob, [cred("2027-01-01", { removed: true })], ends)).toEqual(["Badge"]);
    const old = cred("2027-01-01", { id: "old" });
    expect(missingForShift(badgeJob, [old, cred("2026-12-01", { supersedesId: "old" })], ends)).toEqual(["Badge"]);
  });
});
