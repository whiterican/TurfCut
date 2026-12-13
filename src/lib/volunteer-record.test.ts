import { describe, expect, it } from "vitest";
import { volunteerRecord, type ScorecardShift } from "./scorecard";
import { SEED_SHIFT_EVENTS } from "../../prisma/seed-fixture";

const checkIn = new Date("2026-09-28T09:00:00Z");
const now = new Date("2026-10-28T18:00:00Z");
const at = (min: number, base = checkIn) => new Date(base.getTime() + min * 60_000);

const shift = (id: string, over: Partial<ScorecardShift> = {}): ScorecardShift => ({
  id,
  engagementId: `eng-${id}`,
  engagementStatus: "ACTIVE",
  workType: "CANVASS",
  state: "CO",
  status: "COMPLETED",
  startsAt: checkIn,
  endsAt: at(480),
  scheduledAt: at(-7 * 24 * 60),
  events: SEED_SHIFT_EVENTS.map((e) => ({ id: `${id}-${e.id}`, type: e.type, payload: e.payload, createdAt: new Date(checkIn.getTime() + e.offsetMs) })),
  validations: [{ workEventId: null, status: "APPROVED", createdAt: at(300) }],
  jobId: `job-${id}`,
  jobTitle: `Job ${id}`,
  orgId: "org-a",
  ...over,
});

describe("volunteerRecord (VOLUNTEERS.md slice 5)", () => {
  it("is null with no volunteer shift at all", () => {
    expect(volunteerRecord([], now)).toBeNull();
  });

  it("counts verified shifts only, with doors, contacts, hours and organizations", () => {
    const r = volunteerRecord(
      [
        shift("a"),
        shift("b", { orgId: "org-b", startsAt: at(60 * 24 * 3), endsAt: at(60 * 24 * 3 + 480) }),
        shift("pending", { validations: [] }),
        shift("rejected", { orgId: "org-c", validations: [{ workEventId: null, status: "REJECTED", createdAt: at(300) }] }),
      ],
      now
    )!;
    expect(r).toMatchObject({ verifiedShifts: 2, pendingReviewShifts: 1, doorsAttempted: 80, contacts: 36, activeHours: 7, organizationsCount: 2 });
    expect(r.dateLabel).toBe("Sep 28 – Oct 1, 2026");
    expect(r.campaigns.map((c) => c.jobId).sort()).toEqual(["job-a", "job-b"]);
  });

  it("leaves out cancelled shifts and shifts not yet started", () => {
    const r = volunteerRecord([shift("future", { startsAt: at(60 * 24 * 60), endsAt: at(60 * 24 * 60 + 480) }), shift("x", { status: "CANCELLED" })], now)!;
    expect(r.verifiedShifts).toBe(0);
    expect(r.organizationsCount).toBe(0);
    expect(r.dateLabel).toBeNull();
  });

  it("leaves a verified shift cancelled afterwards out of every number, the campaigns list included", () => {
    const cancelled = shift("c", {
      events: [...shift("c").events, { id: "c-cancel", type: "SHIFT_CANCELLED", payload: { by: "ORG" }, createdAt: at(-60) }],
    });
    const r = volunteerRecord([shift("a"), cancelled], now)!;
    expect(r.verifiedShifts).toBe(1);
    expect(r.campaigns.map((c) => c.jobId)).toEqual(["job-a"]);
  });

  it("leaves out shifts on an engagement that was never accepted", () => {
    const r = volunteerRecord([shift("a", { engagementStatus: "APPLIED" })], now)!;
    expect(r).toMatchObject({ verifiedShifts: 0, organizationsCount: 0, campaigns: [] });
  });

  it("counts shifts waiting for review when none is verified yet", () => {
    const r = volunteerRecord([shift("p1", { validations: [] }), shift("p2", { validations: [] })], now)!;
    expect(r).toMatchObject({ verifiedShifts: 0, pendingReviewShifts: 2, campaigns: [] });
  });

  it("lists every campaign, so the list always adds up to the verified shifts", () => {
    const many = Array.from({ length: 7 }, (_, i) => shift(`m${i}`, { startsAt: at(60 * 24 * i), endsAt: at(60 * 24 * i + 480) }));
    const r = volunteerRecord(many, now)!;
    expect(r.campaigns).toHaveLength(7);
    expect(r.campaigns.reduce((a, c) => a + c.verifiedShifts, 0)).toBe(r.verifiedShifts);
  });

  it("has no rate, rank or score: counts only", () => {
    const r = volunteerRecord([shift("a")], now)!;
    expect(JSON.stringify(r)).not.toMatch(/rate|rank|score|average/i);
  });
});
