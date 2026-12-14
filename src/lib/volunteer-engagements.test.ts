import { describe, expect, it } from "vitest";
import { HIRED_FOR_PAY_NOTE, joinLabels, paidVolunteerMessage, VOLUNTEER_SHIFT_UNDER_WAY } from "./volunteer-engagements";

describe("volunteer sign-up words (VOLUNTEERS.md, slice 3)", () => {
  it("a volunteer job is signed up for: never 'apply' or 'claim', which read as paid work", () => {
    const v = joinLabels(true);
    expect(Object.values(v).join(" ")).not.toMatch(/apply|claim/i);
    expect(v.apply).toBe("Sign up to volunteer");
  });

  it("a paid job keeps its words", () => {
    expect(joinLabels(false)).toEqual({ apply: "Apply for This Job", applying: "Applying…", claim: "Claim a spot", claiming: "Claiming…" });
  });

  it("each side is told the rule in its own words, and never shown a score or a reason beyond the rule", () => {
    expect(paidVolunteerMessage("worker")).toMatch(/^You've .* never both\.$/);
    expect(paidVolunteerMessage("org")).toMatch(/^This worker has .* your organization.* never both\.$/);
  });

  it("the history line and the wait say what happens and why", () => {
    expect(HIRED_FOR_PAY_NOTE).toMatch(/hired for pay/);
    expect(VOLUNTEER_SHIFT_UNDER_WAY).toMatch(/^Check out/);
  });
});
