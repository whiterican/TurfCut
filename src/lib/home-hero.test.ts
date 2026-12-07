import { describe, expect, it } from "vitest";
import { laterShifts, nextShiftAction, phoneHref, pickHero } from "./home-hero";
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
    const a = nextShiftAction(start, new Date("2026-12-08T13:59:59Z"));
    expect(a).toMatchObject({ label: "Get ready for this shift", checkInOpen: false });
    expect(a.opensAt.toISOString()).toBe("2026-12-08T14:00:00.000Z");
  });
  it("follows the rule the field day enforces", () => {
    const opens = new Date(start.getTime() - CHECK_IN_EARLY_MIN * 60_000);
    expect(nextShiftAction(start, opens).checkInOpen).toBe(true);
    expect(nextShiftAction(start, new Date(opens.getTime() - 1)).checkInOpen).toBe(false);
  });
});

describe("a support contact's phone link", () => {
  it("finds a US number however it's written", () => {
    for (const t of ["Dana Ruiz, (303) 555-0100", "303-555-0100", "call 303.555.0100 any time", "+1 303 555 0100", "1-303-555-0100"]) expect(phoneHref(t), t).toBe("tel:+13035550100");
  });
  it("links nothing without a full number", () => {
    for (const t of ["Dana Ruiz", "ops@example.org", "ext 5550", "555-0100", "Precinct 30355501001"]) expect(phoneHref(t), t).toBeNull();
  });
});
