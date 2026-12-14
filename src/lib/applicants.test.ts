import { describe, expect, it } from "vitest";
import { applicantCells, applicantJob, availableColumns, defaultColumns, filtersActive, fitCampaignAllowed, freeCell, freeDays, heldCredentials, keepApplicant, parseColumns, parseFilters, type ApplicantFacts, type ApplicantJob } from "./applicants";
import { pipeline } from "./hiring";
import { EMPTY_AVAILABILITY, type Availability } from "./availability";
import { shareScorecard, ALL_SHARED } from "./shared-scorecard";
import { computeScorecard } from "./scorecard";
import type { OrgCredentialView } from "./credentials";

const petition: ApplicantJob = {
  type: "PETITION",
  // Mon Oct 12 – Sun Oct 18, 2026
  startsAt: new Date("2026-10-12T00:00:00Z"),
  endsAt: new Date("2026-10-18T00:00:00Z"),
  requirements: { badge: false, registration: true, affidavit: false, training: null, script: null },
  state: "CO",
};
const canvass: ApplicantJob = { ...petition, type: "CANVASS", requirements: { ...petition.requirements, registration: true } };
const weekends: Availability = { weekly: { sat: [{ from: "09:00", to: "15:00" }], sun: [{ from: "00:00", to: "24:00" }] }, exceptions: [{ date: "2026-10-17", ranges: [] }, { date: "2026-10-14", ranges: [{ from: "18:00", to: "21:00" }] }], note: null };
const empty = shareScorecard(computeScorecard([]), ALL_SHARED);
const none = shareScorecard(computeScorecard([]), { output: false, quality: false, reliability: false, history: false, availability: false, credentials: false, volunteer: false });
const facts = (over: Partial<ApplicantFacts> = {}): ApplicantFacts => ({
  engagementId: "e1", name: "Alex Rivera", closed: false, status: "APPLIED", stage: "Applied",
  appliedAt: new Date("2026-10-02T15:00:00Z"), scorecard: empty, availability: weekends, credentials: [], ...over,
});
const reg = (over: Partial<OrgCredentialView> = {}): OrgCredentialView => ({ kind: "CIRCULATOR_REGISTRATION", label: null, state: "CO", verification: "PLATFORM", verificationMethod: "REGISTRY_LOOKUP", expiresOn: new Date("2027-06-30T00:00:00Z"), ...over });

describe("applicant columns", () => {
  it("offer only the job's work-type metrics, and dates/credentials only when the job has them", () => {
    expect(availableColumns(petition)).toContain("signaturesPerActiveHour");
    expect(availableColumns(petition)).not.toContain("doorsPerActiveHour");
    // Circulator rules are petition-only (#43): a canvass job has no credentials column.
    expect(availableColumns(canvass)).not.toContain("credentials");
    expect(availableColumns({ ...petition, startsAt: null })).not.toContain("free");
    expect(defaultColumns(petition)).toEqual(["applied", "free", "credentials", "signaturesPerActiveHour", "showRate", "stage"]);
  });
  it("keep only known columns for this job, in a fixed order; fall back to the defaults", () => {
    expect(parseColumns("stage,applied,doorsPerActiveHour,politics", petition)).toEqual(["applied", "stage"]);
    expect(parseColumns("", petition)).toEqual(defaultColumns(petition));
    expect(parseColumns("nonsense", canvass)).toEqual(defaultColumns(canvass));
  });
  it("never offer anything political", () => {
    for (const j of [petition, canvass]) for (const c of availableColumns(j)) expect(c).not.toMatch(/fit|party|issue|ident|polit|boundar/i);
  });
});

describe("free on the job's dates", () => {
  it("counts days free at some time, a dated exception winning over the usual week", () => {
    // Sat 17 is marked unavailable; Wed 14 is an extra evening; Sun 18 usual.
    expect(freeDays(weekends, petition.startsAt!, petition.endsAt!)).toEqual({ free: 2, total: 7, capped: false });
    expect(freeDays(EMPTY_AVAILABILITY, petition.startsAt!, petition.endsAt!).free).toBe(0);
  });
  it("caps a season-long job", () => {
    const f = freeDays(weekends, new Date("2026-01-01T00:00:00Z"), new Date("2026-12-31T00:00:00Z"));
    expect(f.total).toBe(62);
    expect(f.capped).toBe(true);
  });
});

describe("required credentials", () => {
  const today = "2026-10-09";
  it("picks the best one held: verified, then self-reported, then expired, then none", () => {
    expect(heldCredentials([reg()], petition, today)[0]).toMatchObject({ rank: 3, text: "CO registration: verified · exp 2027" });
    expect(heldCredentials([reg({ verification: "SELF_REPORTED" }), reg({ expiresOn: new Date("2025-01-01T00:00:00Z") })], petition, today)[0]).toMatchObject({ rank: 2, text: "CO registration: self-reported · exp 2027" });
    expect(heldCredentials([reg({ expiresOn: new Date("2025-01-01T00:00:00Z") })], petition, today)[0]).toMatchObject({ rank: 1, text: "CO registration: expired" });
    expect(heldCredentials([], petition, today)[0]).toMatchObject({ rank: 0, text: "CO registration: none added" });
  });
  it("a registration counts only for the job's state", () => {
    expect(heldCredentials([reg({ state: "AZ" })], petition, today)[0].rank).toBe(0);
  });
});

describe("applicant rows", () => {
  const today = "2026-10-09";
  it("withheld values read 'Not shared', carry no sort value and are flagged withheld", () => {
    const cells = applicantCells(facts({ scorecard: none, availability: "withheld", credentials: "withheld" }), petition, ["free", "credentials", "signaturesPerActiveHour", "showRate", "shifts"], today, "/x");
    for (const k of ["free", "credentials", "signaturesPerActiveHour", "showRate", "shifts"]) expect(cells[k]).toEqual({ text: "Not shared", sort: null, withheld: true });
  });
  it("shared but empty reads 'No data yet', never zero or 'Not shared'", () => {
    const cells = applicantCells(facts(), petition, ["signaturesPerActiveHour", "showRate", "shifts"], today, "/x");
    expect(cells.signaturesPerActiveHour).toEqual({ text: "No data yet", sort: null });
    expect(cells.showRate).toEqual({ text: "No data yet", sort: null });
    expect(cells.shifts).toEqual({ text: "0", sort: 0 });
  });
  it("links the name to the applicant page and marks closed accounts", () => {
    expect(applicantCells(facts({ closed: true }), petition, [], today, "/hiring/j/people/e1").who).toMatchObject({ href: "/hiring/j/people/e1", text: "Alex Rivera (account closed)" });
  });
});

describe("applicant filters", () => {
  const today = "2026-10-09";
  it("parse safely", () => {
    expect(parseFilters(new URLSearchParams("stage=all&free=1&creds=1&since=2026-10-01"))).toEqual({ stage: "all", free: true, credentials: true, since: "2026-10-01" });
    const none = parseFilters(new URLSearchParams("since=yesterday"));
    expect(none).toEqual({ stage: "all", free: false, credentials: false, since: null });
    expect(filtersActive(none)).toBe(false);
    expect(filtersActive(parseFilters(new URLSearchParams("stage=open")))).toBe(true);
    expect(parseFilters(new URLSearchParams("stage=applied")).stage).toBe("applied");
    expect(parseFilters(new URLSearchParams("stage=offered")).stage).toBe("offered");
  });
  it("narrow what was shared, and never drop someone for not sharing", () => {
    const f = { stage: "open" as const, free: true, credentials: true, since: null };
    const weekdaysOnly: Availability = { weekly: { mon: [{ from: "09:00", to: "17:00" }] }, exceptions: [{ date: "2026-10-12", ranges: [] }], note: null };
    expect(keepApplicant(facts({ availability: weekdaysOnly, credentials: [reg()] }), petition, f, today)).toBe(false); // shared: no free days
    expect(keepApplicant(facts({ credentials: [] }), petition, f, today)).toBe(false); // shared: no registration
    expect(keepApplicant(facts({ credentials: [reg()] }), petition, f, today)).toBe(true);
    expect(keepApplicant(facts({ availability: "withheld", credentials: "withheld" }), petition, f, today)).toBe(true);
    // Shared but not set says nothing about the job's days: it stays.
    expect(keepApplicant(facts({ availability: EMPTY_AVAILABILITY, credentials: [reg()] }), { ...petition, requirements: { ...petition.requirements, registration: false } }, { ...f, credentials: false }, today)).toBe(true);
  });
  it("stage and date", () => {
    const f = { stage: "open" as const, free: false, credentials: false, since: "2026-10-03" };
    expect(keepApplicant(facts(), petition, f, today)).toBe(false);
    expect(keepApplicant(facts({ appliedAt: new Date("2026-10-03T01:00:00Z") }), petition, f, today)).toBe(true);
    expect(keepApplicant(facts({ status: "DECLINED", appliedAt: new Date("2026-10-05T00:00:00Z") }), petition, f, today)).toBe(false);
    expect(keepApplicant(facts({ status: "DECLINED", appliedAt: new Date("2026-10-05T00:00:00Z") }), petition, { ...f, stage: "all" }, today)).toBe(true);
  });
  it("keeps exact links for applications and live offers, while history remains in All", () => {
    const now = new Date("2026-10-09T12:00:00Z");
    const applied = parseFilters(new URLSearchParams("stage=applied"));
    const offered = parseFilters(new URLSearchParams("stage=offered"));
    const expired = { ...facts({ status: "OFFERED" }), offerExpiresAt: now };
    const live = { ...expired, offerExpiresAt: new Date(now.getTime() + 1000) };
    expect(keepApplicant(facts(), petition, applied, today, now)).toBe(true);
    expect(keepApplicant(live, petition, applied, today, now)).toBe(false);
    expect(keepApplicant(live, petition, offered, today, now)).toBe(true);
    expect(keepApplicant(expired, petition, offered, today, now)).toBe(false);
    expect(keepApplicant(expired, petition, { ...offered, stage: "all" }, today, now)).toBe(true);
  });
  it("shows counts equal to both destination queues across expiry and history", () => {
    const now = new Date("2026-10-09T12:00:00Z");
    const withExpiry = (offset: number) => ({ ...facts({ status: "OFFERED" }), offerExpiresAt: new Date(now.getTime() + offset) });
    const candidates = [facts(), withExpiry(-1000), withExpiry(0), withExpiry(1000), facts({ status: "OFFERED" }), facts({ status: "WITHDRAWN" }), facts({ status: "DECLINED" })];
    const [desk] = pipeline(
      [{ id: "job", title: "Petition", headcount: 5, startsAt: petition.startsAt, status: "PUBLISHED" }],
      candidates.map((candidate) => ({ ...candidate, jobId: "job" })),
      now,
    );
    for (const stage of ["applied", "offered"] as const) {
      const filters = parseFilters(new URLSearchParams({ stage }));
      const queue = candidates.filter((candidate) => keepApplicant(candidate, petition, filters, today, now));
      expect(queue).toHaveLength(1);
      expect(desk[stage]).toBe(queue.length);
    }
    expect(candidates.filter((candidate) => keepApplicant(candidate, petition, parseFilters(new URLSearchParams()), today, now))).toHaveLength(7);
  });
});

describe("C3.2 review fixes", () => {
  const today = "2026-10-09";
  const someShared = shareScorecard(computeScorecard([]), { output: true, quality: true, reliability: true, history: false, availability: true, credentials: true, volunteer: false });
  it("without hours and history, a metric with no work reads 'Not shared', never 'No data yet' (that would reveal history)", () => {
    const cells = applicantCells(facts({ scorecard: someShared }), petition, ["signaturesPerActiveHour", "acceptanceRate", "showRate", "shifts"], today, "/x");
    for (const k of ["signaturesPerActiveHour", "acceptanceRate", "showRate", "shifts"]) expect(cells[k]).toMatchObject({ text: "Not shared", withheld: true });
  });
  it("the jurisdiction's rules add required credentials, circulator ones on petition jobs only", () => {
    const base = { startsAt: null, endsAt: null, requirements: {}, jurisdiction: { state: "CO", rules: { workerRegistrationRequired: true, affidavitRequired: true } } };
    const p = applicantJob({ ...base, type: "PETITION" });
    expect(availableColumns(p)).toContain("credentials");
    expect(heldCredentials([reg()], p, today).map((h) => h.kind)).toEqual(["CIRCULATOR_REGISTRATION", "NOTARY_OR_AFFIDAVIT"]);
    expect(availableColumns(applicantJob({ ...base, type: "CANVASS" }))).not.toContain("credentials");
  });
  it("issue overlap with this job only on the worker's own open or worked engagement", () => {
    expect(fitCampaignAllowed("APPLIED")).toBe(true);
    expect(fitCampaignAllowed("ACTIVE")).toBe(true); // including an accepted invitation, as the consent says
    expect(fitCampaignAllowed("INVITED")).toBe(false);
    expect(fitCampaignAllowed("DECLINED")).toBe(false);
    expect(fitCampaignAllowed("WITHDRAWN")).toBe(false);
    expect(fitCampaignAllowed("CANCELLED")).toBe(false);
  });
  it("free days count only the days left; 'Not set' and 'Dates passed' are their own answers", () => {
    // From Thu 15: Sat 17 off, Sun 18 free → 1 of 4.
    expect(freeDays(weekends, petition.startsAt!, petition.endsAt!, "2026-10-15")).toEqual({ free: 1, total: 4, capped: false });
    expect(freeCell(weekends, petition, "2026-10-20")).toEqual({ text: "Dates passed", sort: null });
    expect(freeCell(EMPTY_AVAILABILITY, petition, today)).toEqual({ text: "Not set", sort: null });
  });
  it("a rate's sample is its own denominator", () => {
    const m = { value: 0.9, formula: "", numerator: 18, denominator: 20, evidence: "" };
    const sc = { ...empty, segments: [{ workType: "PETITION" as const, history: null, averages: { doorsPerActiveHour: null, doorsPerCompletedShift: null, contactRate: null, signaturesPerActiveHour: null, acceptanceRate: m } }] };
    expect(applicantCells(facts({ scorecard: sc }), petition, ["acceptanceRate"], today, "/x").acceptanceRate.text).toBe("90% · 20 reviewed");
  });
});
