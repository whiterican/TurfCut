import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  cardAffiliation,
  jobDiscoveryLabel,
  discoveryLabelFor,
  fitReasons,
  payParts,
  payShort,
  jobToForm,
  parseFeedFilters,
  canScheduleShift,
  compensationProblem,
  jobFreezeReasons,
  COMPENSATION_METHODS,
  isVolunteer,
  PAID_METHODS,
  volunteeringLive,
  VOLUNTEERING_NOT_YET,
  payText,
  exclusionReasons,
  jobCardAnswers,
  jobCredentials,
  jobRulesLabel,
  jurisdictionLocalityProblem,
  hiringPausedMessage,
  hiringPausedReasons,
  publishBlockerList,
  publishBlockers,
  readHiringModes,
  validateDraft,
  validateJob,
  type JobDisclosure,
  type JurisdictionFacts,
  type PublishFacts,
} from "./jobs";
import type { FitPreferences } from "./political-fit";

const now = new Date("2026-10-01T12:00:00Z");
const SEED_RULES = { compensationAllowed: ["HOURLY", "SHIFT_RATE"], perUnitAllowed: false, workerRegistrationRequired: true, badgeRequired: true, affidavitRequired: true };
const denver: JurisdictionFacts = { state: "CO", locality: "Denver", version: 1, approved: true, isCurrent: true, effectiveFrom: null, approvalExpiresAt: null, rules: SEED_RULES };
const disclosure: JobDisclosure = {
  campaignType: "ballot_measure",
  affiliation: "nonpartisan",
  campaignName: "Initiative 305",
  issues: { housing_affordability: "support" },
  message: "Put affordable housing on the ballot.",
};
const contacts = { emergency: "Field lead, 555-0100", disputes: "ops@frc.example", lostMaterials: "Office, 555-0101" };

const ready = (): PublishFacts => ({
  job: {
    status: "DRAFT",
    compensationMethod: "HOURLY",
    payRateCents: 2500,
    headcount: 10,
    startsAt: new Date("2026-10-05"),
    endsAt: new Date("2026-11-05"),
    campaignDisclosure: disclosure,
    supportContacts: contacts,
    hiringMethod: { modes: ["application"] },
    geography: { city: "Denver", state: "CO" },
  },
  jurisdiction: { ...denver },
  org: { approved: true, contractorTermsSignedAt: now, classificationReviewedAt: now },
});

describe("publish gate (jurisdiction hard stop, spec p.15)", () => {
  it("lets a complete job in an approved, current jurisdiction publish", () => {
    expect(publishBlockers(ready(), now)).toEqual([]);
  });

  it("blocks an end date before the start date (a part-way draft could hold one)", () => {
    const f = ready();
    f.job.startsAt = new Date("2026-11-10");
    expect(publishBlockers(f, now)).toEqual(["The end date is before the start date."]);
  });

  it("blocks unknown, unapproved, superseded, not-yet-effective and expired jurisdictions — with reasons", () => {
    const cases: Array<[Partial<JurisdictionFacts> | null, RegExp]> = [
      [null, /unknown/],
      [{ approved: false }, /hasn't been approved/],
      [{ isCurrent: false }, /superseded/],
      [{ effectiveFrom: new Date("2026-12-01") }, /isn't effective until 2026-12-01/],
      [{ approvalExpiresAt: new Date("2026-09-30") }, /expired on 2026-09-30/],
      [{ rules: {} }, /no compensation rules/],
    ];
    for (const [patch, msg] of cases) {
      const f = ready();
      f.jurisdiction = patch === null ? null : { ...denver, ...patch };
      const blockers = publishBlockers(f, now);
      expect(blockers.some((b) => msg.test(b)), `${msg}`).toBe(true);
    }
  });

  it("blocks until the org is approved, has signed terms and finished classification review", () => {
    const f = ready();
    f.org = { approved: false, contractorTermsSignedAt: null, classificationReviewedAt: null };
    expect(publishBlockers(f, now)).toEqual([
      "Your organization is awaiting Turfcut approval.",
      "Sign the contractor terms in organization settings.",
      "Complete the worker-classification review in organization settings.",
    ]);
  });

  it("requires disclosure, support contacts, rate, headcount, dates and a hiring mode", () => {
    const f = ready();
    Object.assign(f.job, { campaignDisclosure: null, supportContacts: { emergency: "x" }, payRateCents: null, headcount: 0, startsAt: null, hiringMethod: {} });
    expect(publishBlockers(f, now)).toHaveLength(6);
  });

  it("returns every blocker at once, not just the first", () => {
    const f = ready();
    f.org.contractorTermsSignedAt = null;
    f.job.compensationMethod = "PER_UNIT";
    expect(publishBlockers(f, now)).toHaveLength(2);
  });

  it("blocks a job whose state isn't the rule profile's state", () => {
    const f = ready();
    f.job.geography = { city: "Austin", state: "TX" };
    expect(publishBlockers(f, now)).toEqual(["The job is in TX but the rule profile is for CO. Pick a TX profile."]);
  });

  it("blocks a job in another city filed under a city's profile; a statewide profile covers any city (demo audit 4)", () => {
    const f = ready();
    f.job.geography = { city: "Aurora", state: "CO" };
    expect(publishBlockerList(f, now)).toEqual([
      { text: "The job is in Aurora, but the rule profile is for Denver, CO. Pick Aurora's profile or a statewide CO one.", fixer: "job", field: "jurisdictionId" },
    ]);
    f.jurisdiction = { ...denver, locality: null };
    expect(publishBlockers(f, now)).toEqual([]);
    f.jurisdiction = { ...denver };
    f.job.geography = { city: " denver ", state: "co" };
    expect(publishBlockers(f, now)).toEqual([]);
    f.job.geography = { city: "New  York", state: "CO" };
    f.jurisdiction = { ...denver, locality: "New York" };
    expect(publishBlockers(f, now)).toEqual([]);
    f.jurisdiction = { ...denver };
    f.job.geography = { state: "CO" };
    expect(publishBlockerList(f, now)).toEqual([
      { text: "The job doesn't name a city. Name the city it's in.", fixer: "job", field: "city" },
    ]);
  });

  it("keeps a job open through its whole end date, US time", () => {
    // End date Oct 2 is stored as 2026-10-02T00:00Z (6 pm Oct 1 in Denver).
    const f = ready();
    f.job.endsAt = new Date("2026-10-02T00:00:00Z");
    f.job.startsAt = new Date("2026-10-01T00:00:00Z");
    expect(publishBlockers(f, new Date("2026-10-02T20:00:00Z"))).toEqual([]); // 2 pm Oct 2 in Denver
    expect(publishBlockers(f, new Date("2026-10-03T09:59:00Z"))).toEqual([]); // still Oct 2 in Hawaii
    expect(publishBlockers(f, new Date("2026-10-03T10:00:00Z"))).toEqual(["The job's end date has passed."]);
  });

  it("won't re-publish a published job", () => {
    const f = ready();
    f.job.status = "PUBLISHED";
    expect(publishBlockers(f, now)).toEqual(["Only draft or paused jobs can be published."]);
  });
});

describe("compensation engine (spec p.13)", () => {
  it("always allows hourly, even with no listed methods", () => {
    expect(compensationProblem("HOURLY", {})).toBeNull();
  });
  it("allows shift rate only where listed", () => {
    expect(compensationProblem("SHIFT_RATE", SEED_RULES)).toBeNull();
    expect(compensationProblem("SHIFT_RATE", { compensationAllowed: ["HOURLY"] })).toMatch(/doesn't allow per shift/);
  });
  it("requires per-unit to be listed AND explicitly approved", () => {
    expect(compensationProblem("PER_UNIT", SEED_RULES)).toMatch(/doesn't allow per accepted unit/);
    expect(compensationProblem("PER_UNIT", { compensationAllowed: ["PER_UNIT"], perUnitAllowed: false })).toMatch(/explicit per-unit approval/);
    expect(compensationProblem("PER_UNIT", { compensationAllowed: ["PER_UNIT"], perUnitAllowed: true })).toBeNull();
  });
});

describe("volunteering's switch: on since its last slice, with an emergency stop (docs/product/VOLUNTEERS.md, Switching it on)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is on in this build, in production too, and a stop value switches it off anywhere", () => {
    expect(readFileSync("src/lib/jobs.ts", "utf8")).toContain("const VOLUNTEERING_LIVE = true;");
    vi.stubEnv("TURFCUT_VOLUNTEERS", "");
    expect(volunteeringLive()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(volunteeringLive()).toBe(true);
    vi.stubEnv("TURFCUT_VOLUNTEERS", "0");
    expect(volunteeringLive()).toBe(false);
    // It fails safe: only unset, empty, 1, on or true keeps it live; any other value (a typo too) stops it.
    for (const live of ["1", "on", "TRUE", " true "]) {
      vi.stubEnv("TURFCUT_VOLUNTEERS", live);
      expect(volunteeringLive()).toBe(true);
    }
    for (const stop of ["false", "off", "no", "stop", "O", " 0 "]) {
      vi.stubEnv("TURFCUT_VOLUNTEERS", stop);
      expect(volunteeringLive()).toBe(false);
    }
  });
});

describe("while volunteering is stopped (TURFCUT_VOLUNTEERS=0)", () => {
  beforeEach(() => vi.stubEnv("TURFCUT_VOLUNTEERS", "0"));
  afterEach(() => vi.unstubAllEnvs());
  const listed = { compensationAllowed: ["HOURLY", "VOLUNTEER"] };

  it("while off: no volunteer job is saved or published, even where a profile somehow lists it", () => {
    const form = { type: "CANVASS", title: "Door knock", jurisdictionId: "00000000-0000-0000-0000-000000000021", city: "Denver", state: "CO", compensationMethod: "VOLUNTEER", payRate: "", headcount: "5", hiringModes: ["instant_claim"] };
    const saved = validateJob(form);
    expect(!saved.ok && saved.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
    const draft = validateDraft(form);
    expect(draft.ok).toBe(true);
    expect(draft.ok && "compensationMethod" in draft.draft).toBe(false);
    // The rules check ignores the stop, so live volunteer jobs neither freeze nor stay behind on an old version.
    expect(compensationProblem("VOLUNTEER", listed)).toBeNull();
    expect(jobFreezeReasons({ compensationMethod: "VOLUNTEER", jurisdictionId: "filed" }, denver, { id: "newer", rules: listed }, now)).toEqual([]);
    const f = ready();
    expect(publishBlockers({ ...f, job: { ...f.job, compensationMethod: "VOLUNTEER", payRateCents: null, type: "CANVASS" }, jurisdiction: { ...denver, rules: listed } }, now)).toEqual([VOLUNTEERING_NOT_YET]);
    // Paid jobs are untouched by the switch.
    expect(publishBlockers(ready(), now)).toEqual([]);
  });
});

describe("volunteer jobs: unpaid, canvass only, and only where the rule profile says so (docs/product/VOLUNTEERS.md)", () => {
  // These are the rules once volunteering is on.
  beforeAll(() => vi.stubEnv("TURFCUT_VOLUNTEERS", "1"));
  afterAll(() => vi.unstubAllEnvs());
  const volunteer = (over: Partial<PublishFacts["job"]> = {}): PublishFacts => {
    const f = ready();
    return { ...f, job: { ...f.job, compensationMethod: "VOLUNTEER", payRateCents: null, type: "CANVASS", ...over }, jurisdiction: { ...denver, rules: { ...SEED_RULES, compensationAllowed: ["HOURLY", "VOLUNTEER"] } } };
  };

  it("is a method of its own, beside the three that pay", () => {
    expect(COMPENSATION_METHODS.map((m) => m.value)).toEqual(["HOURLY", "SHIFT_RATE", "PER_UNIT", "VOLUNTEER"]);
    expect(PAID_METHODS.map((m) => m.value)).toEqual(["HOURLY", "SHIFT_RATE", "PER_UNIT"]);
    expect(isVolunteer("VOLUNTEER")).toBe(true);
    for (const m of ["HOURLY", "SHIFT_RATE", "PER_UNIT", "", null, undefined, "volunteer"]) expect(isVolunteer(m)).toBe(false);
  });

  it("the jurisdiction hard stop: no profile lists it by default, and the gate says who can fix that", () => {
    expect(compensationProblem("VOLUNTEER", {})).toMatch(/rules don't cover volunteer work yet\. Counsel has to add it/);
    expect(compensationProblem("VOLUNTEER", SEED_RULES)).toMatch(/rules don't cover volunteer work yet/);
    expect(compensationProblem("VOLUNTEER", null)).toMatch(/rules don't cover volunteer work yet/);
    expect(compensationProblem("VOLUNTEER", { compensationAllowed: ["HOURLY", "VOLUNTEER"] })).toBeNull();
    // Per-unit approval has nothing to do with it, either way.
    expect(compensationProblem("VOLUNTEER", { compensationAllowed: ["VOLUNTEER"], perUnitAllowed: false })).toBeNull();
    const f = volunteer();
    expect(publishBlockers({ ...f, jurisdiction: { ...denver } }, now)).toEqual([expect.stringMatching(/rules don't cover volunteer work yet/)]);
  });

  it("publishes with no pay rate, and is refused one", () => {
    expect(publishBlockers(volunteer(), now)).toEqual([]);
    expect(publishBlockers(volunteer({ payRateCents: 2500 }), now)).toEqual(["A volunteer job has no pay rate. Remove it."]);
    // A paid job still needs its rate.
    const paid = ready();
    expect(publishBlockers({ ...paid, job: { ...paid.job, payRateCents: null } }, now)).toEqual(["Set the gross pay rate."]);
  });

  it("is door canvassing only: volunteer petition circulation has its own state rules and is not offered", () => {
    expect(publishBlockers(volunteer({ type: "PETITION" }), now)).toEqual(["Volunteer jobs are door-to-door canvassing only for now."]);
    expect(publishBlockerList(volunteer({ type: "PETITION" }), now)[0]).toMatchObject({ fixer: "job", field: "compensationMethod" });
  });

  it("never reads as paid: no amount anywhere pay is worded", () => {
    expect(payText("VOLUNTEER", null)).toBe("Volunteer (unpaid)");
    // Whatever is stored: a rate on a volunteer job is never shown as pay.
    expect(payText("VOLUNTEER", 2500)).toBe("Volunteer (unpaid)");
    expect(payShort("VOLUNTEER", 2500, "CANVASS")).toBe("Volunteer (unpaid)");
    expect(payParts("VOLUNTEER", 2500, "CANVASS")).toBeNull();
    expect(payText("HOURLY", 2500)).toBe("$25.00 / hour (gross)");
  });
});

describe("shift freeze on rule change (spec p.13)", () => {
  it("blocks new shifts while a job is filed under a superseded version", () => {
    expect(canScheduleShift(denver, now).ok).toBe(true);
    expect(canScheduleShift({ ...denver, isCurrent: false }, now)).toMatchObject({ ok: false });
  });
});

describe("validateJob", () => {
  const form = {
    type: "PETITION", title: "Denver signature drive", jurisdictionId: "00000000-0000-0000-0000-000000000021",
    startsAt: "2026-10-05", endsAt: "2026-11-05", city: "Denver", state: "co",
    compensationMethod: "HOURLY", payRate: "25.50", headcount: "10", hiringModes: ["application", "invite"],
    badge: "on", training: "Petition basics", campaignType: "ballot_measure", affiliation: "nonpartisan",
    campaignName: "Initiative 305", issue_housing_affordability: "support", issue_gun_rights: "",
    message: "Put affordable housing on the ballot.", contactEmergency: "Lead 555-0100",
    contactDisputes: "ops@frc.example", contactLostMaterials: "Office", measureIds: "I-305, I-305 ,I-12", cancellationNoticeHours: "12",
  };

  it("round-trips through jobToForm, so editing a draft loses nothing", () => {
    const r = validateJob(form);
    if (!r.ok) throw new Error("form");
    const v = r.value;
    const stored = {
      type: v.type, title: v.title, description: v.description, jurisdictionId: v.jurisdictionId,
      startsAt: v.startsAt, endsAt: v.endsAt, geography: { city: v.city, state: v.state },
      compensationMethod: v.compensationMethod, payRateCents: v.payRateCents, headcount: v.headcount,
      hiringMethod: { modes: v.hiringModes }, requirements: v.requirements, campaignDisclosure: v.disclosure,
      supportContacts: v.supportContacts, measureIds: v.measureIds, cancellationNoticeHours: v.cancellationNoticeHours,
      providesTraining: v.providesTraining,
    };
    expect(validateJob(jobToForm(stored))).toEqual(r);
    const flagged = validateJob({ ...form, providesTraining: "on" });
    expect(flagged.ok && flagged.value.providesTraining).toBe(true);
    if (!flagged.ok) return;
    expect(validateJob(jobToForm({ ...stored, providesTraining: true }))).toEqual(flagged);
  });

  it("parses a complete form", () => {
    const r = validateJob(form);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      state: "CO",
      payRateCents: 2550,
      hiringModes: ["application", "invite"],
      requirements: { badge: true, registration: false, training: "Petition basics" },
      providesTraining: false,
      disclosure: { issues: { housing_affordability: "support" } },
      measureIds: ["I-305", "I-12"],
      cancellationNoticeHours: 12,
    });
  });

  it("reads a JSON client's numbers and lists the way it reads the form's text", () => {
    const r = validateJob({ ...form, payRate: 25.5, headcount: 10, measureIds: ["I-305", " I-12 ", "I-305"], cancellationNoticeHours: 12 });
    expect(r.ok && r.value).toMatchObject({ payRateCents: 2550, headcount: 10, measureIds: ["I-305", "I-12"], cancellationNoticeHours: 12 });
    const none = validateJob({ ...form, measureIds: [] });
    expect(none.ok && none.value.measureIds).toEqual([]);
  });
  it("refuses a value it can't read instead of storing a default", () => {
    // Before: a list with a non-text entry became no measure IDs at all, and an object became 24 hours' notice.
    const r = validateJob({ ...form, measureIds: ["I-305", 12], cancellationNoticeHours: { hours: 2 } });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["cancellationNoticeHours", "measureIds"]);
    const t = validateJob({ ...form, measureIds: true, headcount: Number.NaN });
    expect(!t.ok && Object.keys(t.errors).sort()).toEqual(["headcount", "measureIds"]);
    const u = validateJob({ ...form, badge: "yes", affidavit: 1, campaignName: ["Yes on 305"], training: 5, hiringModes: ["application", 5] });
    expect(!u.ok && Object.keys(u.errors).sort()).toEqual(["affidavit", "badge", "campaignName", "hiringModes", "training"]);
  });
  it("splits a comma-separated item in a measure-ID list, so do-not-match checks see each ID", () => {
    const r = validateJob({ ...form, measureIds: ["I-305, I-12", "I-7"] });
    expect(r.ok && r.value.measureIds).toEqual(["I-305", "I-12", "I-7"]);
  });
  it("keeps text fields as text: a JSON number isn't turned into a different string", () => {
    const r = validateJob({ ...form, contactEmergency: 12345678901234567890 });
    expect(!r.ok && r.errors.contactEmergency).toBeTruthy();
  });
  it("takes requirement flags from a JSON client as well as a form", () => {
    const r = validateJob({ ...form, badge: true, registration: false, affidavit: "true" });
    expect(r.ok && r.value.requirements).toMatchObject({ badge: true, registration: false, affidavit: true });
  });

  it("rejects bad input with a message per field", () => {
    const r = validateJob({ ...form, type: "PHONEBANK", payRate: "-1", headcount: "0", endsAt: "2026-10-01", hiringModes: [], affiliation: "whig", issue_gun_rights: "maybe" });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["affiliation", "endsAt", "headcount", "hiringModes", "issues", "payRate", "type"]);
  });

  describe("a volunteer job in the form", () => {
    beforeAll(() => vi.stubEnv("TURFCUT_VOLUNTEERS", "1"));
    afterAll(() => vi.unstubAllEnvs());
    const vol = { ...form, type: "CANVASS", compensationMethod: "VOLUNTEER", payRate: "" };
    it("needs no rate and is stored with none", () => {
      const r = validateJob(vol);
      expect(r.ok && r.value.compensationMethod).toBe("VOLUNTEER");
      expect(r.ok && r.value.payRateCents).toBeNull();
      // A zero typed into the box is no rate too.
      expect(validateJob({ ...vol, payRate: "0" }).ok).toBe(true);
    });
    it("refuses a rate, and refuses petition circulation", () => {
      const rated = validateJob({ ...vol, payRate: "25" });
      expect(!rated.ok && rated.errors).toEqual({ payRate: "A volunteer job has no pay rate. Leave it empty." });
      const petition = validateJob({ ...vol, type: "PETITION" });
      expect(!petition.ok && petition.errors).toEqual({ compensationMethod: "Volunteer jobs are door-to-door canvassing only for now." });
    });
    it("a paid job still needs its rate", () => {
      const r = validateJob({ ...form, payRate: "" });
      expect(!r.ok && r.errors.payRate).toMatch(/gross rate/);
    });
    it("round-trips through jobToForm with its empty rate", () => {
      const r = validateJob(vol);
      if (!r.ok) throw new Error("form");
      const v = r.value;
      const stored = {
        type: v.type, title: v.title, description: v.description, jurisdictionId: v.jurisdictionId,
        startsAt: v.startsAt, endsAt: v.endsAt, geography: { city: v.city, state: v.state },
        compensationMethod: v.compensationMethod, payRateCents: v.payRateCents, headcount: v.headcount,
        hiringMethod: { modes: v.hiringModes }, requirements: v.requirements, campaignDisclosure: v.disclosure,
        supportContacts: v.supportContacts, measureIds: v.measureIds, cancellationNoticeHours: v.cancellationNoticeHours,
        providesTraining: v.providesTraining,
      };
      expect(validateJob(jobToForm(stored))).toEqual(r);
    });
    it("a draft keeps volunteer with no rate, and drops a volunteer petition's method rather than save the pair", () => {
      const d = validateDraft(vol);
      expect(d.ok && d.draft.compensationMethod).toBe("VOLUNTEER");
      expect(d.ok && d.draft.payRateCents).toBeNull();
      const bad = validateDraft({ ...vol, type: "PETITION" });
      expect(bad.ok).toBe(true);
      expect(bad.ok && "compensationMethod" in bad.draft).toBe(false);
    });
  });

  describe("validateDraft (autosave, P0 3)", () => {
    it("keeps a draft from the first step: title, type and place are enough", () => {
      const r = validateDraft({ title: "Denver signature drive", type: "PETITION", jurisdictionId: form.jurisdictionId });
      if (!r.ok) throw new Error("draft");
      expect(r.draft).toMatchObject({ title: "Denver signature drive", type: "PETITION", jurisdictionId: form.jurisdictionId, description: null, launch: null, tools: null });
      expect(r.draft.hiringModes).toBeUndefined();
      expect(r.draft.startsAt).toBeUndefined();
      expect(r.draft.payRateCents).toBeUndefined();
      expect(r.draft.disclosure).toBeUndefined();
      expect(r.draft.supportContacts).toBeUndefined();
      expect(r.dropped).not.toContain("title");
    });

    it("needs the title, type and place first, and says which is missing", () => {
      expect(validateDraft({ type: "PETITION", jurisdictionId: form.jurisdictionId })).toEqual({ ok: false, errors: { title: "Title is required." } });
      expect(validateDraft({ title: "x", type: "PHONEBANK", jurisdictionId: "nope" })).toMatchObject({ ok: false, errors: { type: expect.any(String), jurisdictionId: expect.any(String) } });
    });

    it("drops a field with a problem and keeps the rest; an invalid rate is never saved", () => {
      const r = validateDraft({ ...form, payRate: "-1", endsAt: "2026-10-01", training: "x".repeat(121), campaignName: "y".repeat(121) });
      if (!r.ok) throw new Error("draft");
      expect(r.draft.payRateCents).toBeUndefined();
      expect(r.draft.compensationMethod).toBe("HOURLY");
      expect(r.draft.headcount).toBe(10);
      expect(r.draft.startsAt).toBeUndefined(); // the end is before the start: the pair waits
      expect(r.draft.endsAt).toBeUndefined();
      // One bad name inside a group drops that name only: the badge box and the message survive.
      expect(r.draft.requirements).toEqual({ badge: true, registration: false, affidavit: false, training: null, script: null });
      expect(r.draft.disclosure).toMatchObject({ campaignType: "ballot_measure", campaignName: null, message: "Put affordable housing on the ballot." });
      expect(r.dropped.sort()).toEqual(["campaignName", "endsAt", "payRate", "training"]);
    });

    it("keeps the dates, and the city and state, as pairs, so a start moved past the stored end is never saved alone", () => {
      const r = validateDraft({ ...form, startsAt: "2026-11-20" }); // after the end date
      if (!r.ok) throw new Error("draft");
      expect(r.draft.startsAt).toBeUndefined();
      expect(r.draft.endsAt).toBeUndefined();
      const g = validateDraft({ ...form, state: "Colorado" });
      if (!g.ok) throw new Error("draft");
      expect(g.draft.city).toBeUndefined();
      expect(g.draft.state).toBeUndefined();
    });

    it("is the full job when the form is complete, so the final save and the autosave agree", () => {
      const full = validateJob(form);
      const draft = validateDraft(form);
      if (!full.ok || !draft.ok) throw new Error("form");
      expect(draft.draft).toEqual(full.value);
      expect(draft.dropped).toEqual([]);
    });
  });
});

describe("job card answers the five questions (spec p.7)", () => {
  it("names who, what, payable work, credentials and contacts", () => {
    const a = jobCardAnswers({
      type: "PETITION", compensationMethod: "HOURLY", payRateCents: 2500,
      requirements: { training: "Petition basics" }, supportContacts: contacts, orgName: "Front Range Circulators", jurisdictionRules: SEED_RULES,
    });
    expect(a.who).toBe("Front Range Circulators");
    expect(a.paidFor).toBe("$25.00 / hour (gross)");
    expect(a.payable).toMatch(/supervisor approves/);
    expect(a.credentials).toEqual(["Circulator registration", "Badge", "Signed affidavit", "Training: Petition basics"]);
    expect(a.contacts).toEqual(contacts);
  });
  it("applies the jurisdiction's circulator rules to petition jobs only", () => {
    const canvass = { type: "CANVASS" as const, compensationMethod: "HOURLY" as const, payRateCents: 2500, supportContacts: contacts, orgName: "Front Range Circulators", jurisdictionRules: SEED_RULES };
    expect(jobCardAnswers({ ...canvass, requirements: {} }).credentials).toEqual(["None beyond the job's onboarding"]);
    // What the organization itself asks for still counts on a canvass job.
    expect(jobCardAnswers({ ...canvass, requirements: { badge: true, training: "Canvass basics" } }).credentials).toEqual(["Badge", "Training: Canvass basics"]);
    expect(jobCardAnswers({ ...canvass, requirements: { registration: true, affidavit: true } }).credentials).toEqual(["Circulator registration", "Signed affidavit"]);
  });
  it("lists the jurisdiction's rules only when they are really set", () => {
    expect(jobCredentials({ type: "PETITION", requirements: {}, jurisdictionRules: SEED_RULES })).toEqual(["Circulator registration", "Badge", "Signed affidavit"]);
    expect(jobCredentials({ type: "PETITION", requirements: { affidavit: true }, jurisdictionRules: {} })).toEqual(["Signed affidavit"]);
    expect(jobCredentials({ type: "PETITION", requirements: {}, jurisdictionRules: { badgeRequired: "true" } })).toEqual([]);
    expect(jobCredentials({ type: "PETITION", requirements: null, jurisdictionRules: null })).toEqual([]);
  });
  it("gives the No-credentials filter exactly the card's answer", () => {
    // Every combination: the filter's "nothing needed" must match the card's "None beyond…" line.
    const flags = [{}, { badge: true }, { registration: true }, { affidavit: true }, { training: "Basics" }, { badge: true, training: "Basics" }, { script: "Hi" }];
    const rules = [{}, SEED_RULES, { badgeRequired: true }, { affidavitRequired: true }, { workerRegistrationRequired: true }];
    for (const type of ["PETITION", "CANVASS"] as const)
      for (const requirements of flags)
        for (const jurisdictionRules of rules) {
          const card = jobCardAnswers({ type, compensationMethod: "HOURLY", payRateCents: 2500, requirements, supportContacts: contacts, orgName: "X", jurisdictionRules });
          const none = card.credentials.length === 1 && card.credentials[0].startsWith("None");
          expect(jobCredentials({ type, requirements, jurisdictionRules }).length === 0).toBe(none);
        }
  });
  it("reads the M0 seed's hiring shape", () => {
    expect(readHiringModes({ mode: "application" })).toEqual(["application"]);
  });
});

describe("worker exclusions — explicit 'do not match me' only", () => {
  const job = { disclosure, orgName: "Front Range Circulators", measureIds: ["I-305"] };
  const pref = (b: FitPreferences["campaignBoundaries"], mode: FitPreferences["visibilityMode"] = "MATCHING_ONLY"): FitPreferences => ({
    visibilityMode: mode, identityLabels: null, partyRelationship: null, issuePositions: null, campaignBoundaries: b, ideologyScales: null, customIssues: null,
  });

  it("hides a job that hits a do-not-match boundary, and says why", () => {
    for (const b of [
      { kind: "campaign_type", target: "ballot_measure" },
      { kind: "party", target: "nonpartisan" },
      { kind: "issue", target: "housing_affordability" },
      { kind: "organization", target: "front range circulators" },
      { kind: "measure", target: "i-305" },
    ] as const) {
      const r = exclusionReasons(pref([{ ...b, stance: "do_not_match" }]), job);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatch(/^You asked not to be matched/);
    }
  });

  it("ignores every other stance, unanswered boundaries and PRIVATE preferences", () => {
    expect(exclusionReasons(pref([{ kind: "issue", target: "housing_affordability", stance: "ask_me_first" }]), job)).toEqual([]);
    expect(exclusionReasons(pref(null), job)).toEqual([]);
    expect(exclusionReasons(null, job)).toEqual([]);
    expect(exclusionReasons(pref([{ kind: "issue", target: "housing_affordability", stance: "do_not_match" }], "PRIVATE"), job)).toEqual([]);
  });

  it("an organization boundary applies even when a job has no campaign disclosure; the others need one", () => {
    const bare = { ...job, disclosure: null };
    expect(exclusionReasons(pref([{ kind: "organization", target: "Front Range Circulators", stance: "do_not_match" }]), bare)).toHaveLength(1);
    expect(exclusionReasons(pref([{ kind: "party", target: "nonpartisan", stance: "do_not_match" }]), bare)).toEqual([]);
    expect(exclusionReasons(pref([{ kind: "organization", target: "Front Range Circulators", stance: "do_not_match" }], "PRIVATE"), bare)).toEqual([]);
  });

  it("never excludes on a job's position — only on the worker's own exclusion of the issue", () => {
    // Worker opposes housing measures but set no boundary: still shown.
    const p: FitPreferences = { ...pref(null), issuePositions: { housing_affordability: { position: "oppose" } } };
    expect(exclusionReasons(p, job)).toEqual([]);
  });
});

describe("feed filters", () => {
  it("parses known filters and ignores malformed ones", () => {
    expect(parseFeedFilters(new URLSearchParams("type=CANVASS&minRate=20.5&startsBefore=2026-11-01&noCredentials=1"))).toEqual({
      type: "CANVASS",
      minRateCents: 2050,
      startsBefore: new Date("2026-11-01T23:59:59Z"),
      noCredentials: true,
    });
    expect(parseFeedFilters(new URLSearchParams("type=DROP TABLE&minRate=-3&startsBefore=soon"))).toEqual({});
    // The campaign category: one of the five the campaign can disclose; anything else is ignored, never passed on to the query.
    expect(parseFeedFilters(new URLSearchParams("campaign=candidate"))).toEqual({ campaign: "candidate" });
    expect(parseFeedFilters(new URLSearchParams("type=CANVASS&campaign=ballot_measure"))).toEqual({ type: "CANVASS", campaign: "ballot_measure" });
    for (const bad of ["Candidate", "candidates", "'; DROP TABLE", "", "party", "ballot_measure,candidate"]) expect(parseFeedFilters(new URLSearchParams({ campaign: bad }))).toEqual({});
    // The search box: trimmed, whitespace collapsed, cut at 80 characters; blank means no search.
    expect(parseFeedFilters(new URLSearchParams("q=  front   range "))).toEqual({ q: "front range" });
    expect(parseFeedFilters(new URLSearchParams("q=%20%20"))).toEqual({});
    expect(parseFeedFilters(new URLSearchParams("q=%25_front%25"))).toEqual({ q: "front" });
    expect(parseFeedFilters(new URLSearchParams(`q=${"x".repeat(100)}`)).q).toHaveLength(80);
    // "This week" quick filter: the next 7 days from now.
    const now = new Date("2026-10-01T12:00:00Z");
    expect(parseFeedFilters(new URLSearchParams("week=1"), now)).toEqual({ startsBefore: new Date("2026-10-08T12:00:00Z") });
    expect(parseFeedFilters(new URLSearchParams("week=1&startsBefore=2026-12-01"), now).startsBefore).toEqual(new Date("2026-12-01T23:59:59Z"));
  });
});

describe("payShort", () => {
  it("is compact, without trailing cents on whole dollars", () => {
    expect(payShort("HOURLY", 2800)).toBe("$28/hr");
    expect(payShort("SHIFT_RATE", 12050)).toBe("$120.50/completed shift");
    expect(payShort("SHIFT_RATE", 120050)).toBe("$1,200.50/completed shift");
    // Says what's paid for: accepted units, not collected ones.
    expect(payShort("PER_UNIT", 150, "PETITION")).toBe("$1.50/accepted signature");
    expect(payShort("PER_UNIT", 200, "CANVASS")).toBe("$2/accepted contact");
    expect(payShort("HOURLY", null)).toBe("Rate not set");
  });
});

describe("fitReasons", () => {
  const base = { type: "PETITION" as const, state: "CO", verifiedShiftsOfType: 0, statesWorked: [], credentials: ["None beyond the job's onboarding"], noExtraCredentials: true, spotsLeft: 3, hasBoundaries: false };
  it("explains fit from the worker's own record — checks and plain info, never a score", () => {
    const r = fitReasons({ ...base, verifiedShiftsOfType: 34, statesWorked: ["CO"] });
    expect(r.map((x) => [x.kind, x.title])).toEqual([
      ["yes", "Petition experience"],
      ["yes", "Worked in CO before"],
      ["yes", "No extra credentials"],
      ["yes", "3 spots open"],
    ]);
    expect(r[0].detail).toBe("34 verified shifts on your scorecard");
    expect(JSON.stringify(r)).not.toMatch(/%|score:/);
  });
  it("frames gaps as information, not marks against the worker", () => {
    const r = fitReasons({ ...base, credentials: ["Badge", "Signed affidavit"], noExtraCredentials: false, spotsLeft: 0, hasBoundaries: true });
    expect(r.filter((x) => x.kind === "info").map((x) => x.title)).toEqual(["New to petition work", "First job in CO", "Credentials needed", "Every spot is filled"]);
    expect(r.at(-1)).toMatchObject({ kind: "yes", title: "Within your boundaries" });
  });
  it("an invitation-only job doesn't invite applying or claiming", () => {
    const spots = (canJoin?: boolean) => fitReasons({ ...base, canJoin }).find((x) => x.title === "3 spots open")?.detail;
    expect(spots(false)).toBe("Filled by invitation");
    expect(spots(true)).toBe("Apply or claim while there's room");
    expect(spots(undefined)).toBe("Apply or claim while there's room");
  });
  it("splits pay for big displays", () => {
    expect(payParts("HOURLY", 2800)).toEqual({ amount: "$28", unit: "hour", short: "hr" });
    expect(payParts("PER_UNIT", 150, "CANVASS")?.unit).toBe("accepted contact");
  });
});

describe("cardAffiliation (the job card's colour)", () => {
  const disclosure = (affiliation: string) => ({ campaignType: "candidate", affiliation, message: "Hi", issues: {} });
  it("takes only what the campaign disclosed, and names it", () => {
    expect(cardAffiliation(disclosure("democratic"))).toEqual({ affiliation: "democratic", label: "Democratic party" });
    expect(cardAffiliation(disclosure("republican"))).toEqual({ affiliation: "republican", label: "Republican party" });
    expect(cardAffiliation(disclosure("libertarian"))).toEqual({ affiliation: "libertarian", label: "Libertarian party" });
    expect(cardAffiliation(disclosure("green"))).toEqual({ affiliation: "green", label: "Green party" });
    expect(cardAffiliation(disclosure("other"))).toEqual({ affiliation: "other", label: "Other party" });
    expect(cardAffiliation(disclosure("nonpartisan"))).toEqual({ affiliation: "nonpartisan", label: "Nonpartisan" });
  });
  it("is null without a readable disclosure or with an unknown affiliation (never a guess)", () => {
    for (const v of [null, undefined, {}, "democratic", disclosure("whig"), disclosure("")]) expect(cardAffiliation(v)).toBeNull();
  });
});

describe("publish blocker for a missing campaign disclosure points at the step that has the gap", () => {
  const blockerField = (disclosure: unknown) => {
    const f = ready();
    f.job.campaignDisclosure = disclosure;
    return publishBlockerList(f, now).find((b) => /Disclose the campaign/.test(b.text))?.field;
  };
  it("sends a missing type to step 1 and a missing affiliation or message to step 5", () => {
    expect(blockerField(null)).toBe("campaignType");
    expect(blockerField({ affiliation: "nonpartisan", message: "m" })).toBe("campaignType");
    expect(blockerField({ campaignType: "candidate", message: "m" })).toBe("affiliation");
    expect(blockerField({ campaignType: "candidate", affiliation: "nonpartisan" })).toBe("message");
    expect(blockerField({ campaignType: "candidate", affiliation: "nonpartisan", message: "m" })).toBeUndefined();
  });
});

describe("job discovery category labels", () => {
  const disclosed = (campaignType: string) => ({ campaignType, affiliation: "nonpartisan", message: "Public campaign disclosure" });
  it("distinguishes canvassing purpose while preserving the work type", () => {
    expect(jobDiscoveryLabel("CANVASS", disclosed("candidate"))).toBe("Candidate campaign canvassing");
    expect(jobDiscoveryLabel("CANVASS", disclosed("ballot_measure"))).toBe("Ballot initiative canvassing");
    expect(jobDiscoveryLabel("CANVASS", disclosed("issue_advocacy"))).toBe("Issue advocacy canvassing");
    expect(jobDiscoveryLabel("CANVASS", disclosed("party_committee"))).toBe("Party committee canvassing");
    expect(jobDiscoveryLabel("CANVASS", disclosed("nonpartisan_civic"))).toBe("Nonpartisan civic canvassing");
    expect(jobDiscoveryLabel("PETITION", disclosed("candidate"))).toBe("Petition circulation");
  });
  it("names every pair of work type and category accurately (the category and the work stay separate dimensions)", () => {
    // Candidate campaign canvassing is CANVASS in the candidate category and nothing else.
    expect(discoveryLabelFor("CANVASS", "candidate")).toBe("Candidate campaign canvassing");
    expect(discoveryLabelFor("PETITION", "ballot_measure")).toBe("Petition circulation");
    expect(discoveryLabelFor("CANVASS", "ballot_measure")).toBe("Ballot initiative canvassing");
    expect(discoveryLabelFor("CANVASS", "nonpartisan_civic")).toBe("Nonpartisan civic canvassing");
    // The same label whether it comes from a stored disclosure or from the builder's two fields.
    expect(discoveryLabelFor("CANVASS", "candidate")).toBe(jobDiscoveryLabel("CANVASS", disclosed("candidate")));
  });
  it("shows a missing, unknown or malformed category neutrally, never a guess", () => {
    for (const c of [undefined, null, "", "candidates", "Candidate", "party"]) expect(discoveryLabelFor("CANVASS", c)).toBe("Door-to-door canvassing");
    expect(jobDiscoveryLabel("CANVASS", { campaignType: "candidate", affiliation: "x" })).toBe("Door-to-door canvassing");
    expect(jobDiscoveryLabel("CANVASS", "candidate")).toBe("Door-to-door canvassing");
    expect(jobDiscoveryLabel("CANVASS", [])).toBe("Door-to-door canvassing");
  });
  it("does not infer a category from incomplete or absent disclosure", () => {
    expect(jobDiscoveryLabel("CANVASS", null)).toBe("Door-to-door canvassing");
    expect(jobDiscoveryLabel("CANVASS", { campaignType: "candidate" })).toBe("Door-to-door canvassing");
  });
});

describe("publish blockers grouped by who fixes them (#126, PLAN §2)", () => {
  const blocked = (): PublishFacts => {
    const f = ready();
    f.org = { approved: false, contractorTermsSignedAt: null, classificationReviewedAt: null };
    f.jurisdiction = { ...denver, approved: false };
    f.job = { ...f.job, payRateCents: null, headcount: 0, startsAt: null, campaignDisclosure: null, supportContacts: null, hiringMethod: {} };
    return f;
  };

  it("keeps publishBlockers' words and order, written out", () => {
    expect(publishBlockers(blocked(), now)).toEqual([
      "Your organization is awaiting Turfcut approval.",
      "Sign the contractor terms in organization settings.",
      "Complete the worker-classification review in organization settings.",
      "Denver, CO (rules v1) hasn't been approved by counsel.",
      "Set the gross pay rate.",
      "Set the headcount.",
      "Set the start and end dates.",
      "Disclose the campaign's type, affiliation and message.",
      "Name who handles emergencies, disputes and lost materials.",
      "Pick at least one way to hire.",
    ]);
    const f = ready();
    f.jurisdiction = { ...denver, isCurrent: false, effectiveFrom: new Date("2026-12-01"), approvalExpiresAt: new Date("2026-09-30") };
    f.job.geography = { city: "Austin", state: "TX" };
    f.job.endsAt = new Date("2026-09-20");
    f.job.startsAt = new Date("2026-09-10");
    f.job.launch = { mode: "STAGED", points: [] };
    expect(publishBlockers(f, now)).toEqual([
      "Denver, CO (rules v1) has been superseded by a newer version; the organization has to file the job under the current rules.",
      "Denver, CO (rules v1) isn't effective until 2026-12-01.",
      "Counsel approval for Denver, CO (rules v1) expired on 2026-09-30.",
      "The job is in TX but the rule profile is for CO. Pick a TX profile.",
      "The job's end date has passed.",
      "Add at least one staging point, or switch the job to self-launch.",
    ]);
    const g = ready();
    g.jurisdiction = null;
    expect(publishBlockers(g, now)).toEqual(["The jurisdiction rule profile is unknown. Pick an approved jurisdiction."]);
    for (const x of [ready(), blocked(), f, g]) expect(publishBlockerList(x, now).map((b) => b.text)).toEqual(publishBlockers(x, now));
  });

  it("puts organization reasons with settings, rule-profile reasons with counsel, the rest with the job", () => {
    const by = (fixer: string) => publishBlockerList(blocked(), now).filter((b) => b.fixer === fixer).map((b) => b.text);
    expect(by("settings")).toEqual([
      "Your organization is awaiting Turfcut approval.",
      "Sign the contractor terms in organization settings.",
      "Complete the worker-classification review in organization settings.",
    ]);
    expect(by("counsel")).toEqual([expect.stringMatching(/hasn't been approved by counsel/)]);
    expect(by("job")).toEqual([
      "Set the gross pay rate.",
      "Set the headcount.",
      "Set the start and end dates.",
      "Disclose the campaign's type, affiliation and message.",
      "Name who handles emergencies, disputes and lost materials.",
      "Pick at least one way to hire.",
    ]);
  });

  it("names the builder field for every job reason it can", () => {
    const f = blocked();
    f.job.startsAt = new Date("2026-11-10"); // end before start
    f.job.geography = { city: "Austin", state: "TX" };
    f.job.compensationMethod = "PER_UNIT";
    f.job.launch = { mode: "STAGED", points: [] };
    const jobReasons = publishBlockerList(f, now).filter((b) => b.fixer === "job");
    expect(jobReasons.length).toBeGreaterThan(6);
    for (const b of jobReasons) expect(b.field, b.text).toBeTruthy();
  });

  it("gives the job what it fixes in step 1: an unknown or superseded profile, a profile for another state", () => {
    const f = ready();
    f.jurisdiction = null;
    const unknown = publishBlockerList(f, now).find((b) => /unknown/.test(b.text));
    expect(unknown).toMatchObject({ fixer: "job", field: "jurisdictionId" });

    const g = ready();
    g.jurisdiction = { ...denver, isCurrent: false };
    g.job.geography = { city: "Austin", state: "TX" };
    const list = publishBlockerList(g, now);
    expect(list.find((b) => /superseded/.test(b.text))).toMatchObject({ fixer: "job", field: "jurisdictionId" });
    expect(list.find((b) => /Pick a TX profile/.test(b.text))).toMatchObject({ fixer: "job", field: "jurisdictionId" });

    const h = ready();
    h.job.geography = { city: "Denver" };
    expect(publishBlockerList(h, now).find((b) => /Set the job's state/.test(b.text))).toMatchObject({ fixer: "job", field: "state" });
  });

  it("leaves approval, effective-date, expiry and missing-rules problems with counsel", () => {
    const f = ready();
    f.jurisdiction = { ...denver, approved: false, effectiveFrom: new Date("2026-12-01"), approvalExpiresAt: new Date("2026-09-30"), rules: {} };
    const counsel = publishBlockerList(f, now).filter((b) => b.fixer === "counsel");
    expect(counsel.map((b) => b.text)).toEqual([
      expect.stringMatching(/hasn't been approved/),
      expect.stringMatching(/isn't effective until/),
      expect.stringMatching(/expired on/),
      expect.stringMatching(/no compensation rules/),
    ]);
    for (const b of counsel) expect(b.field).toBeUndefined();
  });

  it("leaves a non-draft status with the job, unlabelled", () => {
    const f = ready();
    f.job.status = "CLOSED";
    const b = publishBlockerList(f, now).find((x) => /Only draft or paused/.test(x.text));
    expect(b?.fixer).toBe("job");
    expect(b?.field).toBeUndefined();
  });
});

describe("the rules line names the job's own place (demo audit 4)", () => {
  it("a city profile on a job in that city reads as before", () => {
    expect(jobRulesLabel({ city: "Denver", state: "CO" }, denver)).toBe("Denver, CO (rules v1)");
    expect(jobRulesLabel({ city: "denver", state: "co" }, denver)).toBe("Denver, CO (rules v1)");
  });
  it("a statewide profile names the job's city", () => {
    expect(jobRulesLabel({ city: "Aurora", state: "CO" }, { ...denver, locality: null, version: 2 })).toBe("Aurora, CO (statewide rules v2)");
  });
  it("a job filed under another city's profile says so instead of passing as that city", () => {
    expect(jobRulesLabel({ city: "Lakewood", state: "CO" }, denver)).toBe("Lakewood, CO · filed under Denver rules v1");
    // A profile from another state never reads as this state's rules.
    expect(jobRulesLabel({ city: "Austin", state: "TX" }, { ...denver, locality: null })).toBe("Austin, TX · filed under CO rules v1");
    expect(jobRulesLabel({ city: "Austin", state: "TX" }, denver)).toBe("Austin, TX · filed under Denver, CO rules v1");
  });
  it("with no city on the job, it's the profile's own label", () => {
    expect(jobRulesLabel({ state: "CO" }, denver)).toBe("Denver, CO (rules v1)");
    expect(jobRulesLabel(null, { ...denver, locality: null })).toBe("CO (rules v1)");
  });
  it("only a city profile can be the wrong city; a missing city is always blocked; inner spaces are ignored", () => {
    expect(jurisdictionLocalityProblem("Aurora", { state: "CO", locality: null })).toBeNull();
    expect(jurisdictionLocalityProblem("New  York", { state: "NY", locality: "New York" })).toBeNull();
    expect(jurisdictionLocalityProblem(null, denver)).toMatch(/doesn't name a city/);
    expect(jurisdictionLocalityProblem("   ", denver)).toMatch(/doesn't name a city/);
    expect(jurisdictionLocalityProblem(null, { state: "CO", locality: null })).toMatch(/doesn't name a city/);
    expect(jurisdictionLocalityProblem("Aurora", denver)).toMatch(/is in Aurora, but the rule profile is for Denver, CO/);
  });
});

describe("hiring pauses with the organization's approval and the job's rules (demo audit 5)", () => {
  it("is open for an approved organization under current, approved rules", () => {
    expect(hiringPausedReasons({ approved: true }, denver, now)).toEqual([]);
  });
  it("pauses when Turfcut's approval of the organization is withdrawn", () => {
    expect(hiringPausedReasons({ approved: false }, denver, now)).toEqual(["Turfcut's approval of this organization is on hold."]);
  });
  it("pauses with every reason the rules fail the gate: lapsed, unapproved, superseded, not yet effective, unknown", () => {
    expect(hiringPausedReasons({ approved: true }, { ...denver, approvalExpiresAt: new Date("2026-09-30T00:00:00Z") }, now)).toEqual(["Counsel approval for Denver, CO (rules v1) expired on 2026-09-30."]);
    expect(hiringPausedReasons({ approved: true }, { ...denver, approved: false }, now)).toEqual(["Denver, CO (rules v1) hasn't been approved by counsel."]);
    expect(hiringPausedReasons({ approved: true }, { ...denver, isCurrent: false }, now)[0]).toMatch(/superseded/);
    expect(hiringPausedReasons({ approved: true }, { ...denver, effectiveFrom: new Date("2026-12-01T00:00:00Z") }, now)[0]).toMatch(/isn't effective until 2026-12-01/);
    expect(hiringPausedReasons({ approved: true }, null, now)[0]).toMatch(/unknown/);
  });
  it("lists the organization first, then the rules, and says hiring is paused", () => {
    const reasons = hiringPausedReasons({ approved: false }, { ...denver, approvalExpiresAt: new Date("2026-09-30T00:00:00Z") }, now);
    expect(reasons).toHaveLength(2);
    expect(hiringPausedMessage(reasons)).toBe("Hiring is paused on this job: Turfcut's approval of this organization is on hold. Counsel approval for Denver, CO (rules v1) expired on 2026-09-30.");
  });
  it("an approval that expires later doesn't pause it yet", () => {
    expect(hiringPausedReasons({ approved: true }, { ...denver, approvalExpiresAt: new Date("2026-10-02T00:00:00Z") }, now)).toEqual([]);
  });
});
