import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HiringList } from "./HiringList";
import type { HiringJob } from "@/lib/campaign-social-data";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Weekend door knock",
  type: "CANVASS",
  startsAt: new Date("2026-10-24T00:00:00Z"),
  endsAt: new Date("2026-10-25T00:00:00Z"),
  geography: { city: "Denver", state: "CO" },
} as unknown as HiringJob;
const text = (job: Partial<HiringJob>) => renderToStaticMarkup(<HiringList jobs={[{ ...base, ...job } as HiringJob]} more={false} signedIn />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("HiringList pay", () => {
  it("a volunteer job reads Volunteer, unpaid: never a rate, never gross, never 'Rate not set'", () => {
    const t = text({ compensationMethod: "VOLUNTEER", payRateCents: null });
    expect(t).toContain("Volunteer unpaid");
    expect(t).not.toMatch(/gross|Rate not set|\$/);
  });

  it("a paid job keeps its gross rate, and a missing rate says so", () => {
    expect(text({ compensationMethod: "HOURLY", payRateCents: 2500 })).toContain("$25/hr gross");
    expect(text({ compensationMethod: "HOURLY", payRateCents: null })).toContain("Rate not set");
  });
});
