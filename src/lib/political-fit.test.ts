import { describe, expect, it } from "vitest";
import {
  consentStatus,
  CONSENT_TEXT_VERSION,
  effectivePreference,
  employerFitView,
  resolveExpiry,
  FLOW_STEPS,
  fromRow,
  NOT_SHARED_BASIS,
  samePreferences,
  SHARED_BASIS,
  validatePreferences,
  toColumns,
  isListedIssue,
  ISSUES,
  IDENTITY_LABELS,
  IDEOLOGY_SCALES,
  type CampaignDisclosure,
  type FitPreferences,
} from "./political-fit";

const full: FitPreferences = {
  visibilityMode: "APPLIED_TO",
  identityLabels: [{ label: "independent", shared: true }, { label: "other", text: "pro-labor Catholic" }],
  partyRelationship: { relationship: "cross_partisan", shared: true },
  issuePositions: {
    housing_affordability: { position: "support", importance: "high", shared: true },
    renewable_energy: { position: "lean_support", importance: "medium", shared: true },
    gun_rights: { position: "oppose", shared: true },
    minimum_wage: { position: "support" }, // answered, not shared
    abortion_access: { position: "private" },
  },
  campaignBoundaries: [
    { kind: "campaign_type", target: "ballot_measure", stance: "actively_interested", shared: true },
    { kind: "campaign_type", target: "candidate", stance: "ask_me_first", shared: true },
    { kind: "party", target: "libertarian", stance: "do_not_match", shared: true },
    { kind: "measure", target: "Denver Initiative 305", stance: "open_to" },
  ],
  ideologyScales: null,
  customIssues: null,
};

const campaign: CampaignDisclosure = {
  issues: { housing_affordability: "support", renewable_energy: "support", gun_rights: "support", minimum_wage: "support" },
};

describe("flow order", () => {
  it("runs visibility → identity → party → issues → boundaries → review", () => {
    expect(FLOW_STEPS).toEqual(["visibility", "identity", "party", "issues", "boundaries", "review"]);
  });
});

describe("validatePreferences — explicit answers only (spec p.8)", () => {
  it("accepts a complete set of spec-shaped answers", () => {
    const r = validatePreferences(full);
    expect(r.ok && r.value).toEqual(full);
  });

  it("requires an explicit visibility mode — there is no default", () => {
    expect(validatePreferences({ ...full, visibilityMode: undefined }).ok).toBe(false);
  });

  it("stores skipped steps as null (not answered), never a guess", () => {
    const r = validatePreferences({ visibilityMode: "MATCHING_ONLY" });
    expect(r.ok && r.value).toEqual({
      visibilityMode: "MATCHING_ONLY",
      identityLabels: null,
      partyRelationship: null,
      issuePositions: null,
      campaignBoundaries: null,
      ideologyScales: null,
      customIssues: null,
    });
  });

  it("allows free text for identity 'other', trimmed and length-limited", () => {
    const r = validatePreferences({ visibilityMode: "PRIVATE", identityLabels: [{ label: "other", text: "  green   conservative " }] });
    expect(r.ok && r.value.identityLabels).toEqual([{ label: "other", text: "green conservative" }]);
    expect(validatePreferences({ visibilityMode: "PRIVATE", identityLabels: [{ label: "other" }] }).ok).toBe(false);
    expect(validatePreferences({ visibilityMode: "PRIVATE", identityLabels: [{ label: "other", text: "x".repeat(61) }] }).ok).toBe(false);
  });

  it("describes party relationship, not voter registration", () => {
    const ok = [
      { relationship: "member_supporter", party: "democratic" },
      { relationship: "leans_toward", party: "republican" },
      { relationship: "leans_toward", party: "other", text: "Working Families" },
      { relationship: "no_affiliation" },
      { relationship: "cross_partisan" },
      { relationship: "other", text: "It's complicated" },
    ];
    for (const p of ok) expect(validatePreferences({ visibilityMode: "PRIVATE", partyRelationship: p }).ok).toBe(true);
    const bad = [
      { registered: "unaffiliated" }, // the old registration shape
      { relationship: "leans_toward" }, // missing party
      { relationship: "no_affiliation", party: "green" },
      { relationship: "other" }, // missing text
    ];
    for (const p of bad) expect(validatePreferences({ visibilityMode: "PRIVATE", partyRelationship: p }).ok).toBe(false);
  });

  it("uses the seven-point scale with optional importance, and a private answer can't be shared", () => {
    expect(validatePreferences({ visibilityMode: "PRIVATE", issuePositions: { gun_rights: { position: "lean_oppose", importance: "low" } } }).ok).toBe(true);
    expect(validatePreferences({ visibilityMode: "PRIVATE", issuePositions: { gun_rights: { position: "unsure" } } }).ok).toBe(true);
    expect(validatePreferences({ visibilityMode: "PRIVATE", issuePositions: { gun_rights: { position: "private", shared: true } } }).ok).toBe(false);
    expect(validatePreferences({ visibilityMode: "PRIVATE", issuePositions: { gun_rights: { position: "strongly oppose" } } }).ok).toBe(false);
  });

  it("accepts boundaries for campaign types, parties, issues and named targets", () => {
    const r = validatePreferences({
      visibilityMode: "PRIVATE",
      campaignBoundaries: [
        { kind: "issue", target: "immigration", stance: "do_not_match" },
        { kind: "organization", target: "Acme Strategies", stance: "ask_me_first" },
        { kind: "candidate", target: "Jane Doe for Council", stance: "actively_interested" },
      ],
    });
    expect(r.ok).toBe(true);
    for (const b of [
      { kind: "party", target: "whig", stance: "open_to" },
      { kind: "issue", target: "made_up", stance: "open_to" },
      { kind: "measure", target: "   ", stance: "open_to" },
      { kind: "campaign_type", target: "candidate", stance: "maybe" },
    ]) {
      expect(validatePreferences({ visibilityMode: "PRIVATE", campaignBoundaries: [b] }).ok).toBe(false);
    }
  });

  it("rejects fields nobody asked for, like a score", () => {
    expect(validatePreferences({ ...full, ideologyScore: 0.7 }).ok).toBe(false);
    expect(validatePreferences({ ...full, identityLabels: [{ label: "independent", inferred: true }] }).ok).toBe(false);
  });
});

describe("samePreferences", () => {
  it("ignores ordering so re-consenting identical answers is a no-op", () => {
    const shuffled: FitPreferences = {
      ...full,
      identityLabels: [...full.identityLabels!].reverse(),
      campaignBoundaries: [...full.campaignBoundaries!].reverse(),
    };
    expect(samePreferences(full, shuffled)).toBe(true);
    expect(samePreferences(full, { ...full, visibilityMode: "MATCHING_ONLY" })).toBe(false);
    expect(samePreferences(full, { ...full, partyRelationship: { relationship: "cross_partisan" } })).toBe(false);
  });
});

describe("employerFitView — worker-authorized overlap only", () => {
  const notShared = {
    fields: { identity: { shared: false }, views: { shared: false }, party: { shared: false }, issues: { shared: false }, custom: { shared: false }, boundaries: { shared: false } },
    basis: NOT_SHARED_BASIS,
  };

  it("never shows the full issue questionnaire — only agreement with disclosed positions", () => {
    const view = employerFitView(full, { orgHasRelationship: true, campaign });
    expect(view.fields.issues).toEqual({
      shared: true,
      lines: [
        "Agrees with the campaign's position on housing affordability (high importance)",
        "Leans toward the campaign's position on renewable energy",
      ],
    });
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/gun|minimum|abortion|oppose/i); // disagreement, unshared and private answers stay out
  });

  it("shows no issues at all when the campaign hasn't disclosed positions", () => {
    expect(employerFitView(full, { orgHasRelationship: true }).fields.issues).toEqual({ shared: false });
    expect(employerFitView(full, { orgHasRelationship: true, campaign: null }).fields.issues).toEqual({ shared: false });
  });

  it("shows only answers the worker marked shared, and only positive campaign interests", () => {
    const view = employerFitView(full, { orgHasRelationship: true, campaign });
    expect(view.fields.identity).toEqual({ shared: true, lines: ["independent"] });
    expect(view.fields.party).toEqual({ shared: true, lines: ["Cross-partisan"] });
    expect(view.fields.boundaries).toEqual({ shared: true, lines: ["Actively interested: ballot measures"] });
    expect(JSON.stringify(view)).not.toMatch(/libertarian|do not match|ask me first|Initiative 305|pro-labor/i);
    expect(view.basis).toBe(SHARED_BASIS);
  });

  it("shows nothing for MATCHING_ONLY, even to an org the worker applied to", () => {
    expect(employerFitView({ ...full, visibilityMode: "MATCHING_ONLY" }, { orgHasRelationship: true, campaign })).toEqual(notShared);
  });

  it("makes every not-shared case indistinguishable, so withholding is never a signal", () => {
    const nothingShared: FitPreferences = {
      ...full,
      identityLabels: full.identityLabels!.map((a) => ({ label: a.label, ...(a.text ? { text: a.text } : {}) })),
      partyRelationship: { relationship: "cross_partisan" },
      issuePositions: { gun_rights: { position: "oppose", shared: true } }, // disagrees with campaign
      campaignBoundaries: [{ kind: "party", target: "green", stance: "do_not_match", shared: true }],
    };
    const cases = [
      employerFitView(null, { orgHasRelationship: true, campaign }),
      employerFitView({ ...full, visibilityMode: "PRIVATE" }, { orgHasRelationship: true, campaign }),
      employerFitView({ ...full, visibilityMode: "MATCHING_ONLY" }, { orgHasRelationship: false, campaign }),
      employerFitView({ ...full, visibilityMode: "APPROVED_RECRUITERS" }, { orgHasRelationship: true, campaign }),
      employerFitView(full, { orgHasRelationship: false, campaign }),
      employerFitView(nothingShared, { orgHasRelationship: true, campaign }),
    ];
    for (const c of cases) expect(c).toEqual(notShared);
  });

  it("never exposes the visibility mode", () => {
    expect(JSON.stringify(employerFitView(full, { orgHasRelationship: true, campaign }))).not.toMatch(
      /APPLIED_TO|MATCHING_ONLY|PRIVATE|visibility/i
    );
  });
});

describe("fromRow", () => {
  it("reads the M0 seeded row without adding anything", () => {
    expect(
      fromRow({ visibilityMode: "MATCHING_ONLY", identityLabels: ["unaffiliated"], partyRelationship: null, issuePositions: null, campaignBoundaries: null })
    ).toEqual({
      visibilityMode: "MATCHING_ONLY",
      identityLabels: [{ label: "other", text: "unaffiliated" }],
      partyRelationship: null,
      issuePositions: null,
      campaignBoundaries: null,
      ideologyScales: null,
      customIssues: null,
    });
    expect(fromRow({ visibilityMode: "PRIVATE", identityLabels: ["independent"], partyRelationship: null, issuePositions: null, campaignBoundaries: null }).identityLabels).toEqual([
      { label: "independent" },
    ]);
  });

  it("drops stored values that no longer validate instead of guessing", () => {
    const p = fromRow({ visibilityMode: "PRIVATE", identityLabels: null, partyRelationship: { registered: "democratic" }, issuePositions: null, campaignBoundaries: null });
    expect(p.partyRelationship).toBeNull();
  });
});

describe("consent expiry and reconfirmation (spec p.8 step 6)", () => {
  const now = new Date("2026-09-30T12:00:00Z");

  it("requires an explicit expiry choice — no default", () => {
    expect(resolveExpiry(null, now).ok).toBe(false);
    expect(resolveExpiry({}, now).ok).toBe(false);
    expect(resolveExpiry({ kind: "months", months: 3 }, now).ok).toBe(false);
  });

  it("resolves months, a chosen date, or no expiry", () => {
    expect(resolveExpiry({ kind: "months", months: 6 }, now)).toEqual({ ok: true, value: new Date("2027-03-30T12:00:00Z") });
    expect(resolveExpiry({ kind: "months", months: 12 }, now)).toEqual({ ok: true, value: new Date("2027-09-30T12:00:00Z") });
    expect(resolveExpiry({ kind: "date", date: "2026-11-03" }, now)).toEqual({ ok: true, value: new Date("2026-11-03T23:59:59.999Z") });
    expect(resolveExpiry({ kind: "none" }, now)).toEqual({ ok: true, value: null });
  });

  it("rejects past, impossible and far-future dates", () => {
    for (const date of ["2026-09-29", "2026-02-30", "2030-01-01", "11/03/2026"]) {
      expect(resolveExpiry({ kind: "date", date }, now).ok).toBe(false);
    }
  });

  it("treats a consent as current only under today's wording and before expiry", () => {
    const later = new Date("2027-01-01T00:00:00Z");
    expect(consentStatus({ expiresAt: later, consentTextVersion: CONSENT_TEXT_VERSION }, now)).toEqual({ state: "current", expiresAt: later });
    expect(consentStatus({ expiresAt: null, consentTextVersion: CONSENT_TEXT_VERSION }, now).state).toBe("current");
    expect(consentStatus({ expiresAt: new Date("2026-09-01T00:00:00Z"), consentTextVersion: CONSENT_TEXT_VERSION }, now).state).toBe("expired");
    expect(consentStatus({ expiresAt: null, consentTextVersion: "m0-old" }, now)).toEqual({ state: "reconfirm", reason: "consent wording changed" });
    expect(consentStatus({ expiresAt: null, consentTextVersion: null }, now)).toEqual({ state: "reconfirm", reason: "consent wording not recorded" });
  });

  it("shares nothing from an expired or outdated consent — identical to no answers", () => {
    const notShared = employerFitView(null, { orgHasRelationship: true, campaign });
    const stale = [
      { ...full, expiresAt: new Date("2026-09-01T00:00:00Z"), consentTextVersion: CONSENT_TEXT_VERSION },
      { ...full, expiresAt: null, consentTextVersion: null },
      { ...full, expiresAt: null, consentTextVersion: "m0-old" },
    ];
    for (const s of stale) {
      expect(effectivePreference(s, now)).toBeNull();
      expect(employerFitView(effectivePreference(s, now), { orgHasRelationship: true, campaign })).toEqual(notShared);
    }
    const current = { ...full, expiresAt: null, consentTextVersion: CONSENT_TEXT_VERSION };
    expect(effectivePreference(current, now)).toEqual(full);
  });
});

describe("ideology scales and issues in the worker's own words (Dec 15 2026)", () => {
  const more: FitPreferences = {
    ...full,
    ideologyScales: { economic: { point: "lean_a", shared: true }, social: { point: "b" } },
    customIssues: [
      { text: "Broadband for rural towns", position: "support", importance: "high", shared: true },
      { text: "Daylight saving time", position: "oppose" },
      { text: "Something personal", position: "private" },
    ],
  };

  it("validates and keeps them", () => {
    const r = validatePreferences(more);
    expect(r.ok && r.value).toEqual(more);
  });

  it("refuses an unknown scale, an unknown point, a shared private issue, hidden characters and too many issues", () => {
    expect(validatePreferences({ ...more, ideologyScales: { religion: { point: "a" } } }).ok).toBe(false);
    expect(validatePreferences({ ...more, ideologyScales: { economic: { point: "far_left" } } }).ok).toBe(false);
    expect(validatePreferences({ ...more, customIssues: [{ text: "X", position: "private", shared: true }] }).ok).toBe(false);
    expect(validatePreferences({ ...more, customIssues: [{ text: "a‮b", position: "support" }] }).ok).toBe(false);
    expect(validatePreferences({ ...more, customIssues: [{ text: "", position: "support" }] }).ok).toBe(false);
    expect(validatePreferences({ ...more, customIssues: [{ text: "x".repeat(81), position: "support" }] }).ok).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ text: `Issue ${i}`, position: "support" }));
    expect(validatePreferences({ ...more, customIssues: eleven }).ok).toBe(false);
  });

  it("keeps one of two issues with the same words (the later one)", () => {
    const r = validatePreferences({ ...more, customIssues: [{ text: "Parks", position: "support" }, { text: "parks", position: "oppose" }] });
    expect(r.ok && r.value.customIssues).toEqual([{ text: "parks", position: "oppose" }]);
  });

  it("round-trips through the stored columns without a new column", () => {
    const cols = toColumns(more);
    expect(Object.keys(cols).sort()).toEqual(["campaignBoundaries", "identityLabels", "issuePositions", "partyRelationship"]);
    expect(cols.issuePositions).toHaveProperty("_scales");
    expect(cols.issuePositions).toHaveProperty("_custom");
    expect(fromRow({ visibilityMode: more.visibilityMode, ...cols })).toEqual(more);
    expect(samePreferences(fromRow({ visibilityMode: more.visibilityMode, ...cols }), more)).toBe(true);
  });

  it("reads a row written before them as not answered", () => {
    const old = fromRow({ visibilityMode: "PRIVATE", identityLabels: null, partyRelationship: null, issuePositions: { gun_rights: { position: "oppose" } }, campaignBoundaries: null });
    expect(old.ideologyScales).toBeNull();
    expect(old.customIssues).toBeNull();
    expect(old.issuePositions).toEqual({ gun_rights: { position: "oppose" } });
    const onlyExtras = fromRow({ visibilityMode: "PRIVATE", identityLabels: null, partyRelationship: null, issuePositions: { _scales: { social: { point: "middle" } } }, campaignBoundaries: null });
    expect(onlyExtras.issuePositions).toBeNull();
    expect(onlyExtras.ideologyScales).toEqual({ social: { point: "middle" } });
  });

  it("shows an organization the worker works with only the shared ones", () => {
    const v = employerFitView(more, { orgHasRelationship: true, campaign });
    expect(v.fields.views).toEqual({ shared: true, lines: ["Economic views: lean left"] });
    expect(v.fields.custom).toEqual({ shared: true, lines: ["Broadband for rural towns: support · high importance"] });
    const none = employerFitView(more, { orgHasRelationship: false, campaign });
    expect(none.fields.views).toEqual({ shared: false });
    expect(none.fields.custom).toEqual({ shared: false });
    const matchingOnly = employerFitView({ ...more, visibilityMode: "MATCHING_ONLY" }, { orgHasRelationship: true, campaign });
    expect(matchingOnly.fields.custom).toEqual({ shared: false });
  });

  it("asks about faith and identity only as issues, never a worker's own religion, race, gender or orientation", () => {
    const keys = ISSUES.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(["religious_liberty", "faith_in_public_life", "lgbtq_rights", "racial_justice"]));
    expect(new Set(keys).size).toBe(keys.length);
    const asked = JSON.stringify({ IDENTITY_LABELS, IDEOLOGY_SCALES }).toLowerCase();
    for (const trait of ["religion", "denomination", "race", "ethnicity", "gender", "orientation", "christian", "muslim", "jewish"]) expect(asked).not.toContain(trait);
  });
});

describe("isListedIssue", () => {
  it("sends an issue that is already listed back to the list, whatever its case and spacing", () => {
    expect(isListedIssue("  abortion   ACCESS ")).toBe(true);
    expect(isListedIssue("Broadband for rural towns")).toBe(false);
    expect(validatePreferences({ visibilityMode: "PRIVATE", customIssues: [{ text: "Gun rights", position: "oppose" }] }).ok).toBe(false);
  });
});
