import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HiringDesk, type HiringDeskRow } from "./HiringDesk";

const now = new Date("2026-12-14T12:00:00Z");
const row = (o: Partial<HiringDeskRow> = {}): HiringDeskRow => ({
  jobId: "00000000-0000-4000-8000-000000000001", title: "Fixture canvass", status: "PUBLISHED", headcount: 5,
  applied: 2, offered: 0, invited: 0, engaged: 3, completed: 0,
  startsAt: new Date("2026-12-16T15:00:00Z"), onSite: true, activity: "Canvassing", hiringPaused: false, matches: 0, volunteer: false, ...o,
});
const render = (rows: HiringDeskRow[], o: { canCreate?: boolean; canSeeJobs?: boolean } = {}) => renderToStaticMarkup(<HiringDesk rows={rows} now={now} {...o} />);

describe("HiringDesk", () => {
  it("labels unpaid volunteer work wherever the job is named, and only that work", () => {
    const html = render([row({ volunteer: true })]);
    expect(html).toContain("Volunteer · Canvassing");
    expect(html).toContain("Fixture canvass · Volunteer");
    expect(render([row()])).not.toContain("Volunteer");
  });

  it("offers the job list only to a role that can see it", () => {
    expect(render([row()], { canSeeJobs: true })).toContain('href="/jobs"');
    expect(render([row()])).not.toContain('href="/jobs"');
    expect(render([], {})).not.toContain('href="/jobs');
    expect(render([], { canSeeJobs: true })).toContain('href="/jobs"');
    expect(render([], { canCreate: true, canSeeJobs: true })).toContain('href="/jobs/new"');
  });

  it("says staffing as 'of', not a fraction", () => {
    expect(render([row()])).toMatch(/3 of 5<\/strong> staffed/);
  });
});
