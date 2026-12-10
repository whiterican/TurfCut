/**
 * Volunteers slice 2 (docs/product/VOLUNTEERS.md): posting and finding a volunteer job. Volunteering stays off in
 * this build; these pin how the builder and the feed behave once it is on, and that the browser's copy of the
 * switch never decides for the server.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseFeedFilters, validateJob, VOLUNTEERING_NOT_YET } from "@/lib/jobs";

/** The pay step's problems only: the rest of a full job (dates, contacts, campaign) isn't what these are about. */
const payErrors = (v: ReturnType<typeof validateJob>) => (v.ok ? {} : Object.fromEntries(Object.entries(v.errors).filter(([k]) => k === "compensationMethod" || k === "payRate")));

const form = { type: "CANVASS", title: "Door knock", jurisdictionId: "00000000-0000-0000-0000-000000000021", city: "Denver", state: "CO", compensationMethod: "VOLUNTEER", payRate: "", headcount: "5", hiringModes: ["instant_claim"] };

describe("the builder's volunteer option", () => {
  beforeEach(() => vi.stubEnv("TURFCUT_VOLUNTEERS", ""));

  it("the server refuses a volunteer job while volunteering is off, whatever the form claims", () => {
    const v = validateJob(form);
    expect(!v.ok && v.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
  });

  it("the browser, told the switch is on, lets the organizer go on: no rate, canvass only", () => {
    expect(payErrors(validateJob(form, { volunteering: true }))).toEqual({});
    const rated = validateJob({ ...form, payRate: "20" }, { volunteering: true });
    expect(!rated.ok && rated.errors.payRate).toMatch(/no pay rate/);
    const petition = validateJob({ ...form, type: "PETITION" }, { volunteering: true });
    expect(!petition.ok && petition.errors.compensationMethod).toMatch(/canvassing only/);
  });

  it("told the switch is off, the browser says so before the server does", () => {
    const v = validateJob(form, { volunteering: false });
    expect(!v.ok && v.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
  });

  it("a paid job is unchanged either way", () => {
    const paid = { ...form, compensationMethod: "HOURLY", payRate: "25" };
    expect(payErrors(validateJob(paid))).toEqual({});
    expect(payErrors(validateJob(paid, { volunteering: true }))).toEqual({});
  });
});

describe("the feed's volunteer filter", () => {
  it("reads volunteer or paid, and ignores anything else", () => {
    expect(parseFeedFilters(new URLSearchParams("pay=volunteer")).pay).toBe("volunteer");
    expect(parseFeedFilters(new URLSearchParams("pay=paid")).pay).toBe("paid");
    expect(parseFeedFilters(new URLSearchParams("pay=VOLUNTEER")).pay).toBeUndefined();
    expect(parseFeedFilters(new URLSearchParams("pay=")).pay).toBeUndefined();
  });
});
