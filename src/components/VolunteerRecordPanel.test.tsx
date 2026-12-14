import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VolunteerRecordPanel } from "./VolunteerRecordPanel";
import type { VolunteerRecord } from "@/lib/scorecard";

const record: VolunteerRecord = { verifiedShifts: 1, pendingReviewShifts: 0, activeHours: 3.5, doorsAttempted: 40, contacts: 12, organizationsCount: 1, dateLabel: "Oct 1, 2026", campaigns: [] };
const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

describe("VolunteerRecordPanel: who sees it", () => {
  it("shared with nobody: only the worker sees the totals, and the organizations still see the shifts they ran", () => {
    const html = decode(renderToStaticMarkup(<VolunteerRecordPanel record={record} seenBy={null} />));
    expect(html).toContain("Only you see these totals. Each organization you volunteered for still sees the shifts it ran.");
    expect(html).not.toContain("Seen by:");
  });

  it("shared: names the audience, totals only", () => {
    const html = decode(renderToStaticMarkup(<VolunteerRecordPanel record={record} seenBy="Any approved organization" />));
    expect(html).toContain("Seen by: Any approved organization, as totals only, never which campaigns or organizations.");
  });

  it("uses the singular for one shift", () => {
    expect(renderToStaticMarkup(<VolunteerRecordPanel record={record} seenBy={null} />)).toContain("Verified volunteer shift<");
  });
});
