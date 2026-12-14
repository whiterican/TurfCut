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

describe("JobCard on a phone job (PHONE_BANKING.md, slice 2)", () => {
  const phone = { mode: "REMOTE", timeZone: "America/Chicago", callFrom: "10:00", callUntil: "20:00", equipment: "A phone and a headset", officeAddress: null, checkIn: null };

  it("says where the calls are made and when, in place of how a field day starts", () => {
    const t = text({ type: "PHONE", launch: { mode: "SELF", points: [], phone } });
    expect(t).toContain("Remote / work from home: no location check, ever");
    expect(t).toContain("10 a.m.–8 p.m. Central");
    expect(t).toContain("between 8 a.m. and 9 p.m., in the time zone of the person called");
    expect(t).toContain("A phone and a headset");
    expect(t).not.toMatch(/How each day starts|staging point|Self-launch/);
  });

  it("an office job names the office and how to check in", () => {
    const t = text({ type: "PHONE", launch: { mode: "SELF", points: [], phone: { ...phone, mode: "ONSITE", equipment: null, officeAddress: "1600 Broadway, Denver", checkIn: "Ask for Sam" } } });
    expect(t).toContain("Office / on site: 1600 Broadway, Denver");
    expect(t).toContain("Ask for Sam");
    expect(t).not.toContain("What you need");
  });

  it("a field job is unchanged", () => {
    expect(text()).toContain("How each day starts");
  });
});
