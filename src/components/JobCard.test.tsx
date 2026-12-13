import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JobCard } from "./JobCard";

const job = {
  type: "CANVASS" as const,
  compensationMethod: "HOURLY" as const,
  payRateCents: 2500,
  requirements: {},
  supportContacts: { emergency: "Field lead, 555-0100", disputes: "ops@example.org", lostMaterials: "Office, 555-0101" },
  campaignDisclosure: null,
  measureIds: [],
  startsAt: new Date("2026-10-24T00:00:00Z"),
  endsAt: new Date("2026-10-25T00:00:00Z"),
  headcount: 4,
  cancellationNoticeHours: 24,
  orgName: "Fixture Org",
  jurisdictionRules: {},
};
const text = (o: Partial<typeof job> | Record<string, unknown> = {}) =>
  renderToStaticMarkup(<JobCard job={{ ...job, ...o } as typeof job} />).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("JobCard on volunteer work (VOLUNTEERS.md, slice 4)", () => {
  it("never promises pay or offers a pay dispute", () => {
    const t = text({ compensationMethod: "VOLUNTEER", payRateCents: null });
    expect(t).toContain("Volunteer (unpaid)");
    expect(t).not.toMatch(/What you're paid|What counts as payable|Pay disputes|gross/);
    expect(t).toContain("What gets verified");
  });

  it("a paid job keeps its questions and its disputes contact", () => {
    const t = text();
    expect(t).toContain("What you're paid");
    expect(t).toContain("Pay disputes: ops@example.org");
  });
});
