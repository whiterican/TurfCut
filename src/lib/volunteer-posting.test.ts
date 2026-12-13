/**
 * Volunteers slice 2 (docs/product/VOLUNTEERS.md): posting and finding a volunteer job. These pin how the builder and
 * the feed behave, and that the browser's copy of the switch never decides for the server (stopped here with
 * TURFCUT_VOLUNTEERS=0, the emergency stop).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { jobCardAnswers, parseFeedFilters, validateJob, validateJobInBrowser, VOLUNTEERING_NOT_YET } from "@/lib/jobs";

/** The pay step's problems only: the rest of a full job (dates, contacts, campaign) isn't what these are about. */
const payErrors = (v: ReturnType<typeof validateJob>) => (v.ok ? {} : Object.fromEntries(Object.entries(v.errors).filter(([k]) => k === "compensationMethod" || k === "payRate")));

const form = { type: "CANVASS", title: "Door knock", jurisdictionId: "00000000-0000-0000-0000-000000000021", city: "Denver", state: "CO", compensationMethod: "VOLUNTEER", payRate: "", headcount: "5", hiringModes: ["instant_claim"] };

describe("the builder's volunteer option", () => {
  beforeEach(() => vi.stubEnv("TURFCUT_VOLUNTEERS", "0"));

  it("the server refuses a volunteer job while volunteering is stopped, whatever the form claims", () => {
    const v = validateJob(form);
    expect(!v.ok && v.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
  });

  it("the browser, told the switch is on, lets the organizer go on: no rate, canvass only", () => {
    expect(payErrors(validateJobInBrowser(form, true))).toEqual({});
    const rated = validateJobInBrowser({ ...form, payRate: "20" }, true);
    expect(!rated.ok && rated.errors.payRate).toMatch(/no pay rate/);
    const petition = validateJobInBrowser({ ...form, type: "PETITION" }, true);
    expect(!petition.ok && petition.errors.compensationMethod).toMatch(/canvassing only/);
  });

  it("told the switch is off, the browser says so before the server does", () => {
    const v = validateJobInBrowser(form, false);
    expect(!v.ok && v.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
  });

  it("the server's check takes no switch from anyone: one argument, and the switch it reads is stopped", () => {
    expect(validateJob.length).toBe(1);
    const v = (validateJob as (...a: unknown[]) => ReturnType<typeof validateJob>)(form, { volunteering: true });
    expect(!v.ok && v.errors.compensationMethod).toBe(VOLUNTEERING_NOT_YET);
  });

  it("a paid job is unchanged either way", () => {
    const paid = { ...form, compensationMethod: "HOURLY", payRate: "25" };
    expect(payErrors(validateJob(paid))).toEqual({});
    expect(payErrors(validateJobInBrowser(paid, true))).toEqual({});
  });
});

describe("a volunteer job's card", () => {
  it("never tells a volunteer what is payable", () => {
    const a = jobCardAnswers({ type: "CANVASS", compensationMethod: "VOLUNTEER", payRateCents: null, requirements: {}, supportContacts: {}, orgName: "Org", jurisdictionRules: {} });
    expect(a.paidFor).toBe("Volunteer (unpaid)");
    expect(a.payable).toMatch(/^Nothing: this is volunteer work/);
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
