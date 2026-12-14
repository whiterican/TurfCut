/**
 * Phone banking slice 2: posting a phone job, remote or on site (docs/product/PHONE_BANKING.md). Switched off: these
 * tests switch it on the way a local dev server does (TURFCUT_PHONE_BANKING=1), except where they check it is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callingHoursText, phoneToForm, readPhone, validatePhone } from "@/lib/job-phone";
import { discoveryLabelFor, jobToForm, offeredJobTypes, parseFeedFilters, phoneBankingLive, PHONE_BANKING_NOT_YET, publishBlockerList, publishBlockers, validateDraft, validateJob, JOB_TYPES, type PublishFacts } from "@/lib/jobs";
import { readFileSync } from "node:fs";
import { jobDiff, materialLabels, materialText } from "@/lib/job-changes";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { JobFacts } from "@/components/JobFacts";

const remote = { workMode: "REMOTE", callTimeZone: "America/Denver", callFrom: "10:00", callUntil: "20:00", callEquipment: "A phone and a headset" };
const onsite = { workMode: "ONSITE", callTimeZone: "America/Denver", callFrom: "09:30", callUntil: "17:00", officeAddress: "1600 Broadway, Denver", officeCheckIn: "Ask for Sam at the front desk" };

const form = {
  type: "PHONE", title: "Evening calls", jurisdictionId: "00000000-0000-0000-0000-000000000021",
  startsAt: "2026-10-05", endsAt: "2026-11-05", city: "Denver", state: "CO",
  compensationMethod: "HOURLY", payRate: "20", headcount: "8", hiringModes: ["application"],
  campaignType: "ballot_measure", affiliation: "nonpartisan", message: "Call supporters about I-305.",
  contactEmergency: "Lead 555-0100", contactDisputes: "ops@frc.example", contactLostMaterials: "Office",
  ...remote,
};

describe("the phone setup (lib/job-phone)", () => {
  it("takes a remote setup, which needs what a caller brings and no office", () => {
    const r = validatePhone(remote);
    expect(r).toEqual({ ok: true, value: { mode: "REMOTE", timeZone: "America/Denver", callFrom: "10:00", callUntil: "20:00", equipment: "A phone and a headset", officeAddress: null, checkIn: null } });
    const bare = validatePhone({ ...remote, callEquipment: "" });
    expect(!bare.ok && bare.errors.callEquipment).toMatch(/what a caller needs/);
    // An office address sent with a remote job is not kept.
    const stray = validatePhone({ ...remote, officeAddress: "Somewhere" });
    expect(stray.ok && stray.value.officeAddress).toBeNull();
  });

  it("takes an office setup, which needs the address; equipment is optional there", () => {
    const r = validatePhone(onsite);
    expect(r.ok && r.value).toMatchObject({ mode: "ONSITE", officeAddress: "1600 Broadway, Denver", checkIn: "Ask for Sam at the front desk", equipment: null });
    const noAddress = validatePhone({ ...onsite, officeAddress: " " });
    expect(!noAddress.ok && noAddress.errors.officeAddress).toBe("Enter the office's address.");
  });

  it("never defaults the place of work", () => {
    const r = validatePhone({ ...remote, workMode: "" });
    expect(!r.ok && r.errors.workMode).toMatch(/remote or at an office/);
    expect(validatePhone({ ...remote, workMode: "FIELD" }).ok).toBe(false);
  });

  it("holds calling hours to 8 a.m.–9 p.m., in order, with a known time zone", () => {
    const early = validatePhone({ ...remote, callFrom: "07:30" });
    expect(!early.ok && early.errors.callFrom).toMatch(/between 8 a.m. and 9 p.m./);
    const late = validatePhone({ ...remote, callUntil: "21:30" });
    expect(!late.ok && late.errors.callUntil).toMatch(/between 8 a.m. and 9 p.m./);
    const backwards = validatePhone({ ...remote, callFrom: "18:00", callUntil: "12:00" });
    expect(!backwards.ok && backwards.errors.callUntil).toBe("The calling hours end before they start.");
    const garbled = validatePhone({ ...remote, callFrom: "ten" });
    expect(!garbled.ok && garbled.errors.callFrom).toMatch(/as times/);
    const zone = validatePhone({ ...remote, callTimeZone: "Europe/Paris" });
    expect(!zone.ok && zone.errors.callTimeZone).toBeTruthy();
    expect(validatePhone({ ...remote, callFrom: "08:00", callUntil: "21:00" }).ok).toBe(true);
  });

  it("refuses a value that isn't text, rather than dropping it", () => {
    const r = validatePhone({ ...remote, callEquipment: ["a", "b"] });
    expect(!r.ok && r.errors.callEquipment).toBe("Enter this as text.");
  });

  it("reads a stored setup strictly, and round-trips through the builder's fields", () => {
    const r = validatePhone(onsite);
    if (!r.ok) throw new Error("setup");
    expect(readPhone({ mode: "SELF", points: [], phone: r.value })).toEqual(r.value);
    expect(validatePhone(phoneToForm(r.value))).toEqual(r);
    expect(readPhone(null)).toBeNull();
    expect(readPhone({ phone: { ...r.value, callFrom: "06:00" } })).toBeNull();
    expect(readPhone({ phone: { ...r.value, officeAddress: null } })).toBeNull();
    expect(readPhone({ phone: { ...r.value, mode: "REMOTE", equipment: null } })).toBeNull();
  });

  it("says the hours the way people read them", () => {
    expect(callingHoursText({ callFrom: "10:00", callUntil: "20:30", timeZone: "America/New_York" })).toBe("10 a.m.–8:30 p.m. Eastern");
    expect(callingHoursText({ callFrom: "12:00", callUntil: "13:00", timeZone: "Pacific/Honolulu" })).toBe("12 p.m.–1 p.m. Hawaii");
  });
});

describe("phone banking is off by default", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off in this build, and a production build ignores the local switch", () => {
    expect(readFileSync("src/lib/jobs.ts", "utf8")).toContain("const PHONE_BANKING_LIVE = false;");
    vi.stubEnv("TURFCUT_PHONE_BANKING", "");
    expect(phoneBankingLive()).toBe(false);
    vi.stubEnv("TURFCUT_PHONE_BANKING", "1");
    expect(phoneBankingLive()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(phoneBankingLive()).toBe(false);
  });

  it("while off: no form or filter offers it, and a phone job is neither saved nor published", () => {
    vi.stubEnv("TURFCUT_PHONE_BANKING", "");
    expect(offeredJobTypes(false)).toBe(JOB_TYPES);
    const saved = validateJob(form);
    expect(!saved.ok && saved.errors.type).toBe(PHONE_BANKING_NOT_YET);
    const draft = validateDraft(form);
    expect(!draft.ok && draft.errors.type).toBe(PHONE_BANKING_NOT_YET);
    expect(parseFeedFilters(new URLSearchParams("type=PHONE&mode=REMOTE"))).toEqual({});
    expect(publishBlockers(phoneFacts(), now)).toContain(PHONE_BANKING_NOT_YET);
  });
});

const now = new Date("2026-10-01T12:00:00Z");
function phoneFacts(launch: unknown = { mode: "SELF", points: [], phone: (validatePhone(remote) as { value: unknown }).value }): PublishFacts {
  return {
    job: {
      status: "DRAFT", type: "PHONE", compensationMethod: "HOURLY", payRateCents: 2000, headcount: 8,
      startsAt: new Date("2026-10-05"), endsAt: new Date("2026-11-05"),
      campaignDisclosure: { campaignType: "ballot_measure", affiliation: "nonpartisan", campaignName: null, issues: {}, message: "Call supporters." },
      supportContacts: { emergency: "Lead", disputes: "Ops", lostMaterials: "Office" },
      hiringMethod: { modes: ["application"] }, geography: { city: "Denver", state: "CO" }, launch,
    },
    jurisdiction: { state: "CO", locality: "Denver", version: 1, approved: true, isCurrent: true, effectiveFrom: null, approvalExpiresAt: null, rules: { compensationAllowed: ["HOURLY"] } },
    org: { approved: true, contractorTermsSignedAt: now, classificationReviewedAt: now },
  };
}

describe("posting a phone job (switched on)", () => {
  beforeEach(() => vi.stubEnv("TURFCUT_PHONE_BANKING", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("saves a remote job: it starts itself, with no staging points and its setup kept", () => {
    const r = validateJob(form);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.value.type).toBe("PHONE");
    expect(r.value.launch).toEqual({ mode: "SELF", points: [] });
    expect(r.value.phone).toMatchObject({ mode: "REMOTE", equipment: "A phone and a headset" });
  });

  it("ignores staging points sent with a phone job: a phone job never checks a location", () => {
    const r = validateJob({ ...form, launchMode: "STAGED", point_0_name: "Park", point_0_lat: "39.7", point_0_lng: "-104.9" });
    expect(r.ok && r.value.launch).toEqual({ mode: "SELF", points: [] });
  });

  it("each phone field's problem is under its own key, so the builder points at it", () => {
    const r = validateJob({ ...form, callUntil: "22:00", callEquipment: "" });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["callEquipment", "callUntil"]);
  });

  it("a phone job can't be volunteer work (canvassing only)", () => {
    vi.stubEnv("TURFCUT_VOLUNTEERS", "");
    const r = validateJob({ ...form, compensationMethod: "VOLUNTEER", payRate: "" });
    expect(!r.ok && r.errors.compensationMethod).toBe("Volunteer jobs are door-to-door canvassing only for now.");
  });

  it("a draft needs the place of work with the type; the rest can wait, and is kept whole or not at all", () => {
    const noMode = validateDraft({ ...form, workMode: "" });
    expect(!noMode.ok && Object.keys(noMode.errors)).toEqual(["workMode"]);
    const partHours = validateDraft({ ...form, callTimeZone: "" });
    if (!partHours.ok) throw new Error("draft");
    expect(partHours.draft.workMode).toBe("REMOTE");
    // Neither the setup nor the launch it lives in is written, so a stored setup isn't wiped by a half-filled one.
    expect("phone" in partHours.draft).toBe(false);
    expect("launch" in partHours.draft).toBe(false);
    const full = validateDraft(form);
    expect(full.ok && full.draft.phone?.mode).toBe("REMOTE");
  });

  it("round-trips through jobToForm", () => {
    const r = validateJob({ ...form, ...onsite, callEquipment: "" });
    if (!r.ok) throw new Error("form");
    const back = jobToForm({
      type: "PHONE", title: r.value.title, description: null, jurisdictionId: r.value.jurisdictionId, startsAt: r.value.startsAt, endsAt: r.value.endsAt,
      geography: { city: "Denver", state: "CO" }, compensationMethod: "HOURLY", payRateCents: 2000, headcount: 8, hiringMethod: { modes: ["application"] },
      requirements: r.value.requirements, campaignDisclosure: r.value.disclosure, supportContacts: r.value.supportContacts, measureIds: [], cancellationNoticeHours: 24,
      launch: { ...r.value.launch, phone: r.value.phone }, workMode: "ONSITE",
    });
    expect(back).toMatchObject(onsite);
    // A draft whose hours weren't complete still shows the place of work it was given.
    expect(jobToForm({ ...({} as Parameters<typeof jobToForm>[0]), type: "PHONE", measureIds: [], launch: { mode: "SELF", points: [] }, workMode: "REMOTE" } as Parameters<typeof jobToForm>[0])).toMatchObject({ workMode: "REMOTE" });
  });

  it("publishes only with a complete setup, and never asks for staging points", () => {
    expect(publishBlockers(phoneFacts(), now)).toEqual([]);
    expect(publishBlockers(phoneFacts({ mode: "SELF", points: [] }), now)).toEqual(["Say where the calls are made and the calling hours."]);
  });

  it("won't publish while the place of work and the stored setup disagree (an office chosen, its address not yet given)", () => {
    const f = phoneFacts();
    expect(publishBlockers({ ...f, job: { ...f.job, workMode: "REMOTE" } }, now)).toEqual([]);
    expect(publishBlockers({ ...f, job: { ...f.job, workMode: "ONSITE" } }, now)).toEqual(["Finish the office details: the address and calling hours."]);
    // The missing hours point at step 2 once the place is chosen; at step 1 before.
    const blank = phoneFacts({ mode: "SELF", points: [] });
    expect(publishBlockerList({ ...blank, job: { ...blank.job, workMode: "REMOTE" } }, now)[0].field).toBe("callFrom");
    expect(publishBlockerList(blank, now)[0].field).toBe("workMode");
  });

  it("a change of place alone is a change, and a material one (workers agreed to where they'd work)", () => {
    const d = jobDiff({ workMode: "REMOTE" }, { workMode: "ONSITE" });
    expect(materialLabels(d)).toEqual(["where the calls are made"]);
    // A field job's place is the column's default: saving one never reports a change of place.
    expect(jobDiff({}, { workMode: "FIELD" })).toEqual({});
    // The release warning every organization reads doesn't name phone work while it is switched off.
    expect(materialText()).not.toMatch(/call/);
  });

  it("the job page's facts say where the calls are made, not a field day", () => {
    const setup = (validatePhone(onsite) as { value: unknown }).value;
    const job = { type: "PHONE" as const, status: "PUBLISHED" as const, hiringMethod: { modes: ["application"] }, compensationMethod: "HOURLY" as const, payRateCents: 2000, requirements: {}, supportContacts: {}, startsAt: null, endsAt: null, headcount: 4, geography: { city: "Denver", state: "CO" }, launch: { mode: "SELF", points: [], phone: setup }, org: { name: "Org" }, jurisdiction: { state: "CO", locality: "Denver", version: 1, approved: true, isCurrent: true, effectiveFrom: null, approvalExpiresAt: null, rules: {} } };
    for (const compact of [true, false]) {
      const t = renderToStaticMarkup(createElement(JobFacts, { job: job as never, acceptedCount: 0, compact })).replace(/<[^>]+>/g, " ");
      expect(t).toContain("Office: 1600 Broadway, Denver");
      expect(t).toContain("9:30 a.m.–5 p.m. Mountain");
      expect(t).not.toMatch(/self-launch|Self-launch|staged|Staged/);
    }
  });

  it("names remote and office phone banking apart, and the feed can tell them apart", () => {
    expect(discoveryLabelFor("PHONE", "ballot_measure", "REMOTE")).toBe("Phone banking · Work from home");
    expect(discoveryLabelFor("PHONE", null, "ONSITE")).toBe("Phone banking · Office");
    expect(offeredJobTypes(true).map((t) => t.value)).toContain("PHONE");
    expect(parseFeedFilters(new URLSearchParams("type=PHONE&mode=ONSITE"))).toEqual({ type: "PHONE", mode: "ONSITE" });
    // The place of work narrows phone banking only; on its own it means phone banking there.
    expect(parseFeedFilters(new URLSearchParams("type=CANVASS&mode=ONSITE"))).toEqual({ type: "CANVASS" });
    expect(parseFeedFilters(new URLSearchParams("mode=REMOTE"))).toEqual({ type: "PHONE", mode: "REMOTE" });
  });
});
