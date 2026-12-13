import { describe, expect, it } from "vitest";
import {
  activeTime,
  correctionAction,
  earningsEstimate,
  findConflicts,
  turfAction,
  turfMarks,
  locationCheck,
  readTurf,
  scheduleFlags,
  shiftProgress,
  shiftState,
  shiftStatusLabel,
  snapArea,
  areaCell,
  visibleArea,
  AREA_CONSENT_VERSION,
  type ShiftState,
  supervisorAction,
  validateShift,
  workerAction,
  timelineProblem,
  type FieldEvent,
  type ShiftFacts,
} from "./field-day";

const T0 = new Date("2026-10-05T15:00:00Z"); // 9:00 AM in Denver
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const ev = (type: string, min: number, payload: Record<string, unknown> = {}, actorId = "w"): FieldEvent => ({ type, payload, actorId, createdAt: at(min) });
const shift = (events: FieldEvent[] = [], over: Partial<ShiftFacts> = {}): ShiftFacts => ({
  status: "SCHEDULED",
  startsAt: T0,
  endsAt: at(8 * 60),
  workType: "PETITION",
  events,
  validations: [],
  ...over,
});
const DENVER_STAGING = { lat: 39.7392, lng: -104.9903 };

describe("worker actions", () => {
  it("opens check-in an hour early and closes it at the end", () => {
    const loc = { kind: "check_in" as const, location: { checked: false as const } };
    expect(workerAction(shift(), loc, at(-61)).ok).toBe(false);
    expect(workerAction(shift(), loc, at(-60))).toEqual({ ok: true, event: { type: "CHECK_IN", payload: { locationChecked: false } }, status: "ACTIVE" });
    expect(workerAction(shift(), loc, at(8 * 60 + 1)).ok).toBe(false);
    expect(workerAction(shift([ev("CHECK_IN", 0)]), loc, at(5))).toEqual({ ok: false, reason: "You're already checked in." });
  });

  it("logs only the unit that fits the work type, and only while on shift", () => {
    const on = shift([ev("CHECK_IN", 0)]);
    expect(workerAction(shift(), { kind: "log", unit: "signatures", count: 3 }, at(10)).ok).toBe(false);
    expect(workerAction(on, { kind: "log", unit: "signatures", count: 3 }, at(10))).toEqual({ ok: true, event: { type: "SIGNATURE_SUBMITTED", payload: { count: 3 } } });
    expect(workerAction(on, { kind: "log", unit: "doors", count: 3 }, at(10)).ok).toBe(false);
    expect(workerAction(on, { kind: "log", unit: "signatures", count: 0 }, at(10)).ok).toBe(false);
    expect(workerAction(shift([ev("CHECK_IN", 0), ev("PAUSE_START", 5)]), { kind: "log", unit: "signatures", count: 1 }, at(10)).ok).toBe(false);
  });

  it("takes back the latest +1 as a new entry, never below none, only on shift (Caden, Nov 21)", () => {
    const undo = { kind: "undo_signature" as const };
    const two = shift([ev("CHECK_IN", 0), ev("SIGNATURE_SUBMITTED", 5, { count: 1 }), ev("SIGNATURE_SUBMITTED", 6, { count: 1 })]);
    expect(workerAction(two, undo, at(10))).toEqual({ ok: true, event: { type: "SIGNATURE_UNDONE", payload: { count: 1 } } });
    // The +1s stay in the record; the tally reads them less the one taken back.
    const one = shift([...two.events, ev("SIGNATURE_UNDONE", 7, { count: 1 })]);
    expect(shiftState(one).signatures).toBe(1);
    expect(one.events.filter((e) => e.type === "SIGNATURE_SUBMITTED")).toHaveLength(2);
    const none = shift([...one.events, ev("SIGNATURE_UNDONE", 8, { count: 1 })]);
    expect(shiftState(none).signatures).toBe(0);
    expect(workerAction(none, undo, at(10))).toEqual({ ok: false, reason: "There's no signature to take back." });
    // Not before check-in, not on a break, not after check-out, not on a canvass shift.
    expect(workerAction(shift(), undo, at(10)).ok).toBe(false);
    expect(workerAction(shift([...two.events, ev("PAUSE_START", 8)]), undo, at(10)).ok).toBe(false);
    expect(workerAction(shift([...two.events, ev("CHECK_OUT", 8)]), undo, at(10)).ok).toBe(false);
    expect(workerAction(shift(two.events, { workType: "CANVASS" }), undo, at(10)).ok).toBe(false);
  });

  it("snaps a position to the centre of its ~2 km area: all a signature keeps", () => {
    const a = snapArea({ lat: 39.73921, lng: -104.99034 })!;
    // Anywhere in the same area, the same area; its centre stays itself (the server snaps again what the phone snapped).
    const b = areaCell(a)!;
    expect(snapArea({ lat: b.south + 0.0001, lng: b.west + 0.0001 })).toEqual(a);
    expect(snapArea({ lat: b.north - 0.0001, lng: b.east - 0.0001 })).toEqual(a);
    expect(snapArea(a)).toEqual(a);
    // The position is inside its area, and next door is another area.
    expect(39.73921).toBeGreaterThanOrEqual(b.south);
    expect(39.73921).toBeLessThan(b.north);
    expect(-104.99034).toBeGreaterThanOrEqual(b.west);
    expect(-104.99034).toBeLessThan(b.east);
    expect(snapArea({ lat: b.north + 0.0001, lng: a.lng })).not.toEqual(a);
    expect(snapArea({ lat: 90, lng: 180 })).not.toBeNull();
    expect(snapArea({ lat: -90, lng: -180 })).not.toBeNull();
    // The cell straddling the prime meridian has its centre at 0, never -0 (which a later toEqual would tell apart).
    for (let lat = -80; lat <= 80; lat += 0.5) expect(Object.is(snapArea({ lat, lng: 0.0001 })!.lng, -0), `${lat}`).toBe(false);
    for (const bad of [null, "39,-104", { lat: "39", lng: -104 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: NaN, lng: 0 }, { lat: 1 }]) expect(snapArea(bad)).toBeNull();
  });

  it("an area is never 'precise geolocation' anywhere in the US: over 1,750 ft from its centre to every side, and over 1 km² (Dec 7 legal check)", () => {
    const KM_PER_DEG = 111.32;
    const RADIUS_KM = 1750 * 0.0003048; // Virginia, Vermont, Oregon: 1,750 ft; California's 1,850 ft circle is ~0.999 km²
    for (let lat = 18; lat <= 72; lat += 0.5) {
      for (const lng of [-170, -155.5, -122.4, -104.99, -71.06, -64.9]) {
        const c = areaCell({ lat, lng })!;
        const ns = (c.north - c.south) * KM_PER_DEG;
        // East-west at the cell's narrowest edge (the one nearer the pole).
        const ew = (c.east - c.west) * KM_PER_DEG * Math.cos((Math.max(Math.abs(c.north), Math.abs(c.south)) * Math.PI) / 180);
        expect(Math.min(ns, ew) / 2, `${lat},${lng}`).toBeGreaterThan(RADIUS_KM * 1.9);
        expect(ns * ew, `${lat},${lng}`).toBeGreaterThan(4.5);
      }
    }
  });

  it("an 'on' given under earlier words stands for the rest of that shift, and can be turned off", () => {
    const v1 = shift([ev("CHECK_IN", 0), ev("LOCATION_SHARING", 5, { on: true, consent: 1 })]);
    expect(shiftState(v1).sharingArea).toBe(true);
    expect(workerAction(v1, { kind: "share_area", on: false }, at(7))).toEqual({ ok: true, event: { type: "LOCATION_SHARING", payload: { on: false } } });
  });

  it("area sharing is the worker's choice, on shift, one change at a time, each a consent record (Caden, Nov 21)", () => {
    const on = shift([ev("CHECK_IN", 0)]);
    const turnOn = { kind: "share_area" as const, on: true, consent: AREA_CONSENT_VERSION };
    expect(workerAction(on, turnOn, at(5))).toEqual({ ok: true, event: { type: "LOCATION_SHARING", payload: { on: true, consent: AREA_CONSENT_VERSION } } });
    // Only to the words the worker read: none sent, or an older version (a page saved offline), is refused.
    expect(workerAction(on, { kind: "share_area", on: true }, at(5))).toMatchObject({ ok: false, reason: /changed/ });
    expect(workerAction(on, { ...turnOn, consent: AREA_CONSENT_VERSION - 1 }, at(5))).toMatchObject({ ok: false, reason: /changed/ });
    expect(workerAction(on, { kind: "share_area", on: false }, at(5)).ok).toBe(false);
    // An "off" agrees to nothing, so it names no version (it may end an "on" given under earlier words).
    const sharingNow = shift([ev("CHECK_IN", 0), ev("LOCATION_SHARING", 1, { on: true, consent: AREA_CONSENT_VERSION })]);
    expect(workerAction(sharingNow, { kind: "share_area", on: false }, at(5))).toEqual({ ok: true, event: { type: "LOCATION_SHARING", payload: { on: false } } });
    expect(workerAction(shift(), turnOn, at(5)).ok).toBe(false);
    expect(workerAction(shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 9)]), turnOn, at(10)).ok).toBe(false);
    expect(workerAction(shift([ev("CHECK_IN", 0)], { workType: "CANVASS" }), turnOn, at(5)).ok).toBe(false);
    // Turning it off needs no words, and works on a break ("turn it off any time").
    const onBreak = shift([ev("CHECK_IN", 0), ev("LOCATION_SHARING", 5, { on: true, consent: 1 }), ev("PAUSE_START", 6)]);
    expect(workerAction(onBreak, { kind: "share_area", on: false }, at(7))).toMatchObject({ ok: true, event: { type: "LOCATION_SHARING" } });
    // Off by default: a signature sent with an area keeps none until sharing is on.
    const precise = { lat: 39.73921, lng: -104.99034 };
    expect(workerAction(on, { kind: "log", unit: "signatures", count: 1, area: precise }, at(6))).toEqual({ ok: true, event: { type: "SIGNATURE_SUBMITTED", payload: { count: 1 } } });
    const sharing = shift([ev("CHECK_IN", 0), ev("LOCATION_SHARING", 5, { on: true, consent: 1 })]);
    // On: the cell, never the position the phone sent.
    expect(workerAction(sharing, { kind: "log", unit: "signatures", count: 1, area: precise }, at(6))).toEqual({ ok: true, event: { type: "SIGNATURE_SUBMITTED", payload: { count: 1, area: snapArea(precise) } } });
    expect(workerAction(sharing, { kind: "log", unit: "signatures", count: 1 }, at(6))).toEqual({ ok: true, event: { type: "SIGNATURE_SUBMITTED", payload: { count: 1 } } });
  });

  it("the shift shows the latest shared area, and none once sharing is off", () => {
    const tap = (min: number, lat: number) => ev("SIGNATURE_SUBMITTED", min, { count: 1, area: { lat, lng: -104.995 } });
    const base = [ev("CHECK_IN", 0), ev("LOCATION_SHARING", 5, { on: true, consent: 1 }), tap(10, 39.735), tap(20, 39.765)];
    // Shown as its area now, whatever grid it was stored on (an area from the first, 1 km version is snapped again when read).
    expect(shiftState(shift(base))).toMatchObject({ sharingArea: true, area: { ...snapArea({ lat: 39.765, lng: -104.995 }), at: at(20) } });
    const off = [...base, ev("LOCATION_SHARING", 30, { on: false, consent: 1 })];
    expect(shiftState(shift(off))).toMatchObject({ sharingArea: false, area: null });
    // An area on a signature from before sharing was on (or after it went off) isn't shown.
    expect(shiftState(shift([ev("CHECK_IN", 0), tap(3, 39.735)])).area).toBeNull();
    expect(shiftState(shift([...off, tap(40, 39.755)])).area).toBeNull();
  });

  it("field staff see the area only while sharing is on and the worker is on shift, up to two hours past its end", () => {
    const area = { lat: 39.735, lng: -104.995, at: at(20) };
    const st = { sharingArea: true, area, checkedInAt: at(0), checkedOutAt: null };
    const ends = at(8 * 60);
    expect(visibleArea(st, ends, at(30))).toEqual(area);
    expect(visibleArea(st, ends, at(8 * 60 + 120))).toEqual(area);
    // A forgotten check-out doesn't keep it up for days.
    expect(visibleArea(st, ends, at(8 * 60 + 121))).toBeNull();
    expect(visibleArea({ ...st, checkedOutAt: at(100) }, ends, at(101))).toBeNull();
    expect(visibleArea({ ...st, sharingArea: false }, ends, at(30))).toBeNull();
    expect(visibleArea({ ...st, checkedInAt: null }, ends, at(30))).toBeNull();
  });

  it("a take-back never makes the count negative, even when review later drops the +1 it followed", () => {
    // An undo recorded first (as a review rejecting the +1 would leave it; nothing in the app writes per-entry rejections today, only the seed) counts as nothing.
    expect(shiftState(shift([ev("CHECK_IN", 0), ev("SIGNATURE_UNDONE", 5, { count: 1 }), ev("SIGNATURE_SUBMITTED", 6, { count: 3 })])).signatures).toBe(3);
  });

  it("takes the canvassing app's totals once on shift, for the job's own app, and lets the newest replace hand logging (C4.4)", () => {
    const canvass = (events: FieldEvent[]) => shift(events, { workType: "CANVASS", canvassApp: "MINIVAN" });
    const totals = { kind: "app_counts" as const, app: "MINIVAN" as const, doors: 42, contacts: 7 };
    expect(workerAction(canvass([]), totals, at(10)).ok).toBe(false);
    expect(workerAction(canvass([ev("CHECK_IN", 0)]), totals, at(10))).toEqual({ ok: true, event: { type: "APP_COUNTS", payload: { app: "MINIVAN", doors: 42, contacts: 7 } } });
    expect(workerAction(canvass([ev("CHECK_IN", 0), ev("CHECK_OUT", 300)]), totals, at(310)).ok).toBe(true);
    expect(workerAction(canvass([ev("CHECK_IN", 0)]), { ...totals, app: "PDI" }, at(10))).toMatchObject({ ok: false, reason: expect.stringMatching(/MiniVAN/) });
    expect(workerAction(shift([ev("CHECK_IN", 0)], { workType: "CANVASS" }), totals, at(10)).ok).toBe(false);
    expect(workerAction(shift([ev("CHECK_IN", 0)], { canvassApp: "MINIVAN" }), totals, at(10)).ok).toBe(false);
    expect(workerAction(canvass([ev("CHECK_IN", 0)]), { ...totals, contacts: 50 }, at(10)).ok).toBe(false);
    expect(workerAction(canvass([ev("CHECK_IN", 0)]), { ...totals, doors: 5001 }, at(10)).ok).toBe(false);
    const st = shiftState(canvass([ev("CHECK_IN", 0), ev("DOOR_KNOCK", 5, { count: 10 }), ev("CONTACT", 6, { count: 2 }), ev("APP_COUNTS", 200, { app: "MINIVAN", doors: 42, contacts: 7 }), ev("APP_COUNTS", 210, { app: "MINIVAN", doors: 45, contacts: 8 })]));
    expect(st).toMatchObject({ doors: 45, contacts: 8, appCounts: { app: "MINIVAN", doors: 45, contacts: 8 } });
    expect(shiftState(canvass([ev("CHECK_IN", 0), ev("DOOR_KNOCK", 5, { count: 10 })])).doors).toBe(10);
    // After review the totals are the supervisor's to correct; a rejected entry falls back to the one before it, then to hand logging.
    const reviewed = { ...canvass([ev("CHECK_IN", 0), ev("CHECK_OUT", 300)]), validations: [{ workEventId: null, status: "APPROVED" as const, reason: null, createdAt: at(400) }] };
    expect(workerAction(reviewed, totals, at(410)).ok).toBe(false);
    const e1 = { ...ev("APP_COUNTS", 200, { app: "MINIVAN", doors: 42, contacts: 7 }), id: "a1" };
    const e2 = { ...ev("APP_COUNTS", 210, { app: "MINIVAN", doors: 45, contacts: 8 }), id: "a2" };
    const rejected = { ...canvass([ev("CHECK_IN", 0), ev("DOOR_KNOCK", 5, { count: 10 }), e1, e2]), validations: [{ workEventId: "a2", status: "REJECTED" as const, reason: "typo", createdAt: at(220) }] };
    expect(shiftState(rejected)).toMatchObject({ doors: 42, contacts: 7 });
    const bothRejected = { ...rejected, validations: [...rejected.validations, { workEventId: "a1", status: "REJECTED" as const, reason: "typo", createdAt: at(221) }] };
    expect(shiftState(bothRejected)).toMatchObject({ doors: 10, contacts: 0, appCounts: null });
  });

  it("lets a worker keep a packet for their next shift: not out here, check-out and review allowed (C4.5)", () => {
    const withPacket = shift([ev("CHECK_IN", 0), ev("PACKET_PICKUP", 5, { packetId: "18A", sheets: 20 }, "s")]);
    expect(workerAction(withPacket, { kind: "hold_packet", packetId: "18a" }, at(300))).toEqual({ ok: true, event: { type: "PACKET_HELD", payload: { packetId: "18A" } } });
    expect(workerAction(withPacket, { kind: "hold_packet", packetId: "19B" }, at(300)).ok).toBe(false);
    expect(workerAction(shift(), { kind: "hold_packet", packetId: "18A" }, at(300)).ok).toBe(false);
    const held = shift([...withPacket.events, ev("PACKET_HELD", 300, { packetId: "18A" })]);
    expect(shiftState(held)).toMatchObject({ packetsOut: [], packetsHeld: ["18A"], packetsReturned: [] });
    // A mis-tap is undone by returning the packet on the same shift; the supervisor can't hand it back out while it's kept.
    expect(workerAction(held, { kind: "return_packet", packetId: "18A", sheetsReturned: 20, signatures: 3 }, at(301))).toMatchObject({ ok: true, event: { type: "PACKET_RETURN" } });
    expect(shiftState(shift([...held.events, ev("PACKET_RETURN", 301, { packetId: "18A", sheetsReturned: 20, signatures: 3 })]))).toMatchObject({ packetsOut: [], packetsHeld: [], packetsReturned: ["18A"] });
    expect(supervisorAction(held, { kind: "packet_pickup", packetId: "18A", sheets: 20 }, [], at(301))).toMatchObject({ ok: false, reason: expect.stringMatching(/kept by the worker/) });
    expect(workerAction(held, { kind: "check_out" }, at(302)).ok).toBe(true);
    const out = shift([...held.events, ev("CHECK_OUT", 302)]);
    expect(supervisorAction(out, { kind: "closeout", status: "APPROVED", reason: null }, [], at(400)).ok).toBe(true);
    const steps = shiftProgress(out);
    expect(steps.find((p) => p.key === "return")?.detail).toMatch(/18A kept for your next shift/);
    expect(steps.find((p) => p.key === "materials")).toMatchObject({ state: "done" });
    expect(timelineProblem(held.events, held)).toBeNull();
    expect(timelineProblem([...held.events, ev("PACKET_RETURN", 301, { packetId: "18A", sheetsReturned: 20, signatures: 3 })], held)).toBeNull();
    expect(timelineProblem([ev("CHECK_IN", 0), ev("PACKET_HELD", 1, { packetId: "18A" })], held)).toMatch(/wasn't out/);
    // A carried-in packet is written at check-in, so a corrected (later) check-in still reads as valid; after check-out it doesn't.
    const carried = ev("PACKET_PICKUP", 1, { packetId: "18A", sheets: 20, carriedFrom: "shift-a" });
    expect(timelineProblem([carried, ev("CHECK_IN", 5)], held)).toBeNull();
    expect(timelineProblem([ev("CHECK_IN", 0), ev("CHECK_OUT", 300), { ...carried, createdAt: at(301) }], held)).toMatch(/only go out/);
    // A supervisor taking a colleague's kept packet records whose it was.
    expect(supervisorAction(shift([ev("CHECK_IN", 0)]), { kind: "packet_pickup", packetId: "19b", sheets: 10 }, [], at(5), [{ packetId: "19B", shiftId: "shift-a" }])).toMatchObject({ ok: true, event: { payload: { packetId: "19B", sheets: 10, takenFrom: "shift-a" } } });
    expect(supervisorAction(shift([ev("CHECK_IN", 0)]), { kind: "packet_pickup", packetId: "19B", sheets: 10 }, [], at(5), [{ packetId: "19B", shiftId: "shift-a", own: true }])).toMatchObject({ ok: true, event: { payload: { packetId: "19B", carriedFrom: "shift-a" } } });
    // Nothing happens to a packet before check-in, even with a carried-in pickup on the shift.
    expect(timelineProblem([carried, ev("PACKET_RETURN", 2, { packetId: "18A", sheetsReturned: 20, signatures: 3 }), ev("CHECK_IN", 5)], held)).toMatch(/before check-in/);
  });

  it("can't check out holding a packet or mid-break", () => {
    const holding = shift([ev("CHECK_IN", 0), ev("PACKET_PICKUP", 5, { packetId: "18A", sheets: 25 }, "sup")]);
    expect(workerAction(holding, { kind: "check_out" }, at(60))).toEqual({ ok: false, reason: "Return packet 18A before checking out." });
    const returned = shift([...holding.events, ev("PACKET_RETURN", 50, { packetId: "18A", sheetsReturned: 25, signatures: 23 })]);
    expect(workerAction(returned, { kind: "check_out" }, at(60))).toMatchObject({ ok: true, status: "COMPLETED" });
    expect(workerAction(shift([...returned.events, ev("PAUSE_START", 55)]), { kind: "check_out" }, at(60)).ok).toBe(false);
  });

  it("returns only packets checked out on this shift", () => {
    const s = shift([ev("CHECK_IN", 0), ev("PACKET_PICKUP", 5, { packetId: "18A", sheets: 25 }, "sup")]);
    expect(workerAction(s, { kind: "return_packet", packetId: "99Z", sheetsReturned: 1, signatures: 1 }, at(60)).ok).toBe(false);
    expect(workerAction(s, { kind: "return_packet", packetId: "18A", sheetsReturned: 25, signatures: 23 }, at(60))).toEqual({
      ok: true,
      event: { type: "PACKET_RETURN", payload: { packetId: "18A", sheetsReturned: 25, signatures: 23 } },
    });
  });

  it("cancels only before check-in, with a reason, as a worker cancellation", () => {
    expect(workerAction(shift(), { kind: "cancel", reason: " " }, at(-120)).ok).toBe(false);
    expect(workerAction(shift(), { kind: "cancel", reason: "car trouble" }, at(-120))).toEqual({
      ok: true,
      event: { type: "SHIFT_CANCELLED", payload: { by: "WORKER", reason: "car trouble" } },
      status: "CANCELLED",
    });
    expect(workerAction(shift([ev("CHECK_IN", 0)]), { kind: "cancel", reason: "x" }, at(5)).ok).toBe(false);
    // An unstarted shift that has ended is a no-show, not cancellable.
    expect(workerAction(shift(), { kind: "cancel", reason: "x" }, at(8 * 60 + 1))).toEqual({ ok: false, reason: "This shift has already ended." });
    expect(workerAction(shift([ev("SHIFT_CANCELLED", -60, { by: "WORKER" })]), { kind: "check_in", location: { checked: false } }, at(0)).ok).toBe(false);
  });
});

describe("supervisor actions — custody", () => {
  const on = shift([ev("CHECK_IN", 0)]);
  it("hands out a packet once, and never one that's out on another shift", () => {
    expect(supervisorAction(on, { kind: "packet_pickup", packetId: "18A", sheets: 25 }, [], at(0))).toEqual({
      ok: true,
      event: { type: "PACKET_PICKUP", payload: { packetId: "18A", sheets: 25 } },
    });
    expect(supervisorAction(on, { kind: "packet_pickup", packetId: "18A", sheets: 25 }, ["18A"], at(0)).ok).toBe(false);
    expect(supervisorAction(shift(), { kind: "packet_pickup", packetId: "18A", sheets: 25 }, [], at(0)).ok).toBe(false);
    expect(supervisorAction(on, { kind: "packet_pickup", packetId: "18 A; drop", sheets: 25 }, [], at(0)).ok).toBe(false);
  });

  it("counts the batch and closes out only after check-out; rejection needs a reason", () => {
    const done = shift([ev("CHECK_IN", 0), ev("SIGNATURE_SUBMITTED", 30, { count: 22 }), ev("CHECK_OUT", 240)]);
    expect(supervisorAction(on, { kind: "batch_count", reviewed: 2, accepted: 1, rejected: 1, exceptions: null }, [], at(0)).ok).toBe(false);
    expect(supervisorAction(done, { kind: "batch_count", reviewed: 22, accepted: 20, rejected: 1, exceptions: null }, [], at(0)).ok).toBe(false);
    expect(supervisorAction(done, { kind: "batch_count", reviewed: 22, accepted: 20, rejected: 2, exceptions: "2 out-of-county" }, [], at(0))).toEqual({
      ok: true,
      event: { type: "BATCH_COUNT", payload: { reviewed: 22, accepted: 20, rejected: 2, exceptions: "2 out-of-county" } },
    });
    expect(supervisorAction(done, { kind: "closeout", status: "REJECTED", reason: "" }, [], at(0)).ok).toBe(false);
    expect(supervisorAction(done, { kind: "closeout", status: "APPROVED", reason: null }, [], at(0))).toEqual({
      ok: true,
      event: null,
      closeout: { status: "APPROVED", reason: null },
    });
  });

  it("matches packet IDs without case", () => {
    expect(supervisorAction(on, { kind: "packet_pickup", packetId: "18a", sheets: 25 }, [], at(0))).toMatchObject({ event: { payload: { packetId: "18A" } } });
    expect(supervisorAction(on, { kind: "packet_pickup", packetId: "18a", sheets: 25 }, ["18A"], at(0)).ok).toBe(false);
    const holding = shift([ev("CHECK_IN", 0), ev("PACKET_PICKUP", 5, { packetId: "18A", sheets: 25 })]);
    expect(workerAction(holding, { kind: "return_packet", packetId: "18a", sheetsReturned: 25, signatures: 10 }, at(60))).toMatchObject({
      event: { payload: { packetId: "18A" } },
    });
  });

  it("counts batches on petition shifts only", () => {
    const canvass = shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 240)], { workType: "CANVASS" });
    expect(supervisorAction(canvass, { kind: "batch_count", reviewed: 1, accepted: 1, rejected: 0, exceptions: null }, [], at(300))).toEqual({
      ok: false,
      reason: "Batch counts are for petition shifts.",
    });
  });

  it("won't cancel a shift after it ended", () => {
    expect(supervisorAction(shift(), { kind: "cancel", reason: "cleanup" }, [], at(8 * 60 + 1))).toEqual({ ok: false, reason: "This shift has already ended." });
  });

  it("organization cancellations are recorded as excused", () => {
    expect(supervisorAction(shift(), { kind: "cancel", reason: "rain" }, [], at(0))).toMatchObject({
      ok: true,
      event: { payload: { by: "ORGANIZATION", reason: "rain" } },
    });
  });
});

describe("check-in location", () => {
  it("stores only at-staging and a distance band — never the coordinates", () => {
    const near = locationCheck(DENVER_STAGING, { lat: 39.7400, lng: -104.9900 });
    expect(near).toEqual({ checked: true, atStaging: true, distance: "under 250 m" });
    expect(JSON.stringify(near)).not.toMatch(/39\.|104\./);
    expect(locationCheck(DENVER_STAGING, { lat: 39.7450, lng: -104.9903 })).toEqual({ checked: true, atStaging: false, distance: "250 m – 1 km" });
    // A job's own staging point sets its radius (C4.2); the band names it.
    expect(locationCheck({ ...DENVER_STAGING, radiusM: 700 }, { lat: 39.7450, lng: -104.9903 })).toEqual({ checked: true, atStaging: true, distance: "under 700 m" });
    expect(locationCheck({ ...DENVER_STAGING, radiusM: 1500 }, { lat: 39.80, lng: -104.99 })).toEqual({ checked: true, atStaging: false, distance: "over 1500 m" });
    expect(locationCheck(DENVER_STAGING, { lat: 39.80, lng: -104.99 })).toMatchObject({ atStaging: false, distance: "over 1 km" });
  });

  it("is simply not checked without a staging point or a device position", () => {
    expect(locationCheck({ lat: null, lng: null }, { lat: 39.74, lng: -104.99 })).toEqual({ checked: false });
    expect(locationCheck(DENVER_STAGING, null)).toEqual({ checked: false });
    expect(locationCheck(DENVER_STAGING, { lat: 999, lng: 0 })).toEqual({ checked: false });
  });
});

describe("progress timeline", () => {
  it("walks check-in → materials → collecting → review → payout", () => {
    const s = shift([ev("CHECK_IN", 0, { atStaging: true }), ev("PACKET_PICKUP", 5, { packetId: "18A", sheets: 25 }), ev("SIGNATURE_SUBMITTED", 60, { count: 23 })]);
    expect(shiftProgress(s).map((p) => [p.key, p.state])).toEqual([
      ["checkin", "done"],
      ["materials", "done"],
      ["collecting", "current"],
      ["return", "todo"],
      ["payout", "todo"],
    ]);
    expect(shiftProgress(s)[0]).toMatchObject({ detail: "At staging", at: at(0) });
    expect(shiftProgress(s)[2].detail).toBe("23 submitted");
  });

  it("a volunteer shift ends at its review: no payout step waits after it (VOLUNTEERS.md)", () => {
    const s = shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 240)], {
      validations: [{ workEventId: null, status: "APPROVED", reason: null, createdAt: at(250) }],
    });
    const steps = shiftProgress(s, undefined, { volunteer: true });
    expect(steps.map((p) => p.key)).not.toContain("payout");
    expect(steps.at(-1)).toMatchObject({ key: "return", state: "done" });
    expect(steps.map((p) => p.detail).join(" ")).not.toMatch(/pay/i);
  });

  it("shows the reviewer's reason when a shift isn't approved", () => {
    const s = shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 240)], {
      validations: [{ workEventId: null, status: "REJECTED", reason: "Sheets missing", createdAt: at(250) }],
    });
    expect(shiftProgress(s)[3]).toMatchObject({ state: "done", detail: "Not approved: Sheets missing" });
  });

  it("carries the pay step's way to unblock it only when the caller gives one", () => {
    const s = shift([ev("CHECK_IN", 0), ev("CHECK_OUT", 240)], {
      validations: [{ workEventId: null, status: "APPROVED", reason: null, createdAt: at(250) }],
    });
    const action = { label: "Set up payouts", href: "/earnings#payouts" };
    expect(shiftProgress(s, { done: false, detail: "$60.00 · Approved · payout setup needed", action })[4]).toMatchObject({ key: "payout", action });
    expect(shiftProgress(s, { done: false, detail: "$60.00 · Approved · in the next pay run" })[4]).not.toHaveProperty("action");
    expect(shiftProgress(s)[4]).not.toHaveProperty("action");
  });

  it("tracks packets in and out", () => {
    const st = shiftState(shift([ev("PACKET_PICKUP", 1, { packetId: "A" }), ev("PACKET_PICKUP", 2, { packetId: "B" }), ev("PACKET_RETURN", 3, { packetId: "A" })]));
    expect(st.packetsOut).toEqual(["B"]);
    expect(st.packetsReturned).toEqual(["A"]);
  });
});

describe("scheduling", () => {
  it("finds overlaps across every campaign, ignoring cancelled shifts", () => {
    const existing = [
      { id: "a", startsAt: at(0), endsAt: at(240), status: "SCHEDULED" },
      { id: "b", startsAt: at(300), endsAt: at(480), status: "CANCELLED" },
    ];
    expect(findConflicts({ startsAt: at(200), endsAt: at(400) }, existing).map((c) => c.id)).toEqual(["a"]);
    expect(findConflicts({ startsAt: at(240), endsAt: at(480) }, existing)).toEqual([]); // back-to-back is fine
  });

  it("validates the schedule form, including the turf polygon", () => {
    const job = { startsAt: new Date("2026-10-05"), endsAt: new Date("2026-10-18") };
    const turf = { type: "Polygon", coordinates: [[[-104.99, 39.74], [-104.98, 39.74], [-104.98, 39.75], [-104.99, 39.74]]] };
    const r = validateShift({ startsAt: at(0).toISOString(), endsAt: at(480).toISOString(), stagingLocation: "Denver Central, table 3", stagingLat: "39.7392", stagingLng: "-104.9903", turfArea: JSON.stringify(turf) }, job);
    expect(r).toMatchObject({ ok: true, value: { stagingLat: 39.7392, stagingLng: -104.9903, turfArea: turf } });
    expect(validateShift({ startsAt: at(0).toISOString(), endsAt: at(0).toISOString() }, job)).toMatchObject({ ok: false, errors: { endsAt: expect.any(String) } });
    expect(validateShift({ startsAt: "2026-11-30T15:00:00Z", endsAt: "2026-11-30T20:00:00Z" }, job)).toMatchObject({ ok: false, errors: { startsAt: "That's after the job ends." } });
    expect(validateShift({ startsAt: at(0).toISOString(), endsAt: at(60).toISOString(), stagingLat: "39.7" }, job)).toMatchObject({ ok: false, errors: { stagingLat: expect.any(String) } });
  });

  it("only accepts a closed, bounded polygon", () => {
    expect(readTurf({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1]]] })).toBeNull(); // too few points
    expect(readTurf({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] })).toBeNull(); // not closed
    expect(readTurf({ type: "Point", coordinates: [0, 0] })).toBeNull();
    expect(readTurf({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 91], [0, 0]]] })).toBeNull(); // bad latitude
  });
});

describe("turf marks — pins and the worker's day turf", () => {
  const pin = (id: string, min: number, extra: Record<string, unknown> = {}) =>
    ev("NOTE", min, { kind: "pin", pinId: id, lat: 39.74, lng: -104.99, category: "good_spot", label: "Library steps", ...extra });
  const square = { type: "Polygon", coordinates: [[[-104.99, 39.74], [-104.98, 39.74], [-104.98, 39.75], [-104.99, 39.74]]] };

  it("replays pins and removals in order — nothing is edited", () => {
    const m = turfMarks([pin("a", 1), pin("b", 2, { category: "do_not_knock", label: null }), ev("NOTE", 3, { kind: "unpin", pinId: "a" })]);
    expect(m.pins.map((p) => [p.id, p.category])).toEqual([["b", "do_not_knock"]]);
    expect(turfMarks([ev("NOTE", 1, { kind: "pin", pinId: "x", lat: 999, lng: 0, category: "note" })]).pins).toEqual([]);
  });

  it("drops a pin, cleaned up, during the day of the shift only", () => {
    const a = { kind: "pin" as const, pinId: "p1", lat: 39.7392123456, lng: -104.9903, category: "come_back", label: "  gate   code? " };
    expect(turfAction(shift(), a, at(-61)).ok).toBe(false);
    expect(turfAction(shift(), a, at(-30))).toEqual({
      ok: true,
      event: { type: "NOTE", payload: { kind: "pin", pinId: "p1", lat: 39.739212, lng: -104.9903, category: "come_back", label: "gate code?" } },
    });
    expect(turfAction(shift(), a, at(8 * 60 + 6 * 60 + 1)).ok).toBe(false);
    expect(turfAction(shift(), { ...a, category: "secret" }, at(0)).ok).toBe(false);
    const reviewed = shift([], { validations: [{ workEventId: null, status: "APPROVED", reason: null, createdAt: at(500) }] });
    expect(turfAction(reviewed, a, at(510)).ok).toBe(false);
  });

  it("removes only existing pins", () => {
    expect(turfAction(shift([pin("a", 1)]), { kind: "unpin", pinId: "a" }, at(5))).toMatchObject({ ok: true, event: { payload: { kind: "unpin", pinId: "a" } } });
    expect(turfAction(shift(), { kind: "unpin", pinId: "a" }, at(5)).ok).toBe(false);
  });

  it("lets the worker mark their own day turf only when the campaign didn't assign one", () => {
    expect(turfAction(shift(), { kind: "day_turf", polygon: square }, at(0))).toMatchObject({ ok: true, event: { payload: { kind: "day_turf" } } });
    expect(turfAction(shift([], { campaignTurf: true }), { kind: "day_turf", polygon: square }, at(0))).toEqual({ ok: false, reason: "The campaign assigned this shift's turf." });
    expect(turfAction(shift(), { kind: "day_turf", polygon: { type: "Polygon", coordinates: [[[0, 0], [1, 1]]] } }, at(0)).ok).toBe(false);
    const drawn = [ev("NOTE", 1, { kind: "day_turf", polygon: square })];
    expect(turfMarks(drawn).dayTurf).toEqual(square);
    expect(turfMarks([...drawn, ev("NOTE", 2, { kind: "day_turf", polygon: null })]).dayTurf).toBeNull();
  });
});

describe("turf marks — limits and hostile input", () => {
  it("caps total turf events and day-turf redraws (append-only can't grow forever)", async () => {
    const { MAX_TURF_EVENTS, MAX_DAY_TURF_EVENTS } = await import("./field-day");
    const churn = Array.from({ length: MAX_TURF_EVENTS }, (_, i) => ev("NOTE", 1, { kind: i % 2 ? "unpin" : "pin", pinId: "a", lat: 39.7, lng: -104.9, category: "note" }));
    expect(turfAction(shift(churn), { kind: "pin", pinId: "b", lat: 39.7, lng: -104.9, category: "note", label: null }, at(5)).ok).toBe(false);
    // …but a live pin can still be removed at the cap.
    const atCapWithPin = [...churn.slice(0, MAX_TURF_EVENTS - 1), ev("NOTE", 2, { kind: "pin", pinId: "keep", lat: 39.7, lng: -104.9, category: "do_not_knock" })];
    expect(turfAction(shift(atCapWithPin), { kind: "unpin", pinId: "keep" }, at(5)).ok).toBe(true);
    const sq = { type: "Polygon", coordinates: [[[-104.99, 39.74], [-104.98, 39.74], [-104.98, 39.75], [-104.99, 39.74]]] };
    const redraws = Array.from({ length: MAX_DAY_TURF_EVENTS }, () => ev("NOTE", 1, { kind: "day_turf", polygon: sq }));
    expect(turfAction(shift(redraws), { kind: "day_turf", polygon: sq }, at(5))).toEqual({ ok: false, reason: "You've redrawn this shift's turf too many times." });
  });

  it("refuses non-text labels and unknown kinds instead of crashing", () => {
    expect(turfAction(shift(), { kind: "pin", pinId: "p", lat: 39.7, lng: -104.9, category: "note", label: 42 as unknown as string }, at(5)).ok).toBe(false);
    expect(turfAction(shift(), { kind: "explode" } as never, at(5))).toEqual({ ok: false, reason: "Unknown turf action." });
  });
});

describe("live time worked and earnings estimate", () => {
  it("counts from check-in, minus breaks, until now or check-out", () => {
    const evs = [ev("CHECK_IN", 0), ev("PAUSE_START", 60), ev("PAUSE_END", 90)];
    expect(activeTime(shift(evs, { status: "ACTIVE" }), at(120))).toEqual({ ms: 90 * 60_000, running: true });
    // On a break: the clock stops at the break's start.
    expect(activeTime(shift([ev("CHECK_IN", 0), ev("PAUSE_START", 60)], { status: "ACTIVE" }), at(120))).toEqual({ ms: 60 * 60_000, running: false });
    // Checked out: fixed at check-out, whatever "now" is.
    expect(activeTime(shift([...evs, ev("CHECK_OUT", 300)], { status: "COMPLETED" }), at(999)).ms).toBe(270 * 60_000);
    expect(activeTime(shift([]), at(10))).toEqual({ ms: 0, running: false });
    // Forgot to check out: stops at the scheduled end (8h), not "26h".
    expect(activeTime(shift([ev("CHECK_IN", 0)], { status: "ACTIVE" }), at(26 * 60))).toEqual({ ms: 8 * 60 * 60_000, running: false });
  });
  it("estimates gross pay honestly for each pay method", () => {
    expect(earningsEstimate("HOURLY", 2800, 90 * 60_000, 0)).toEqual({ cents: 4200, label: "Est. gross" });
    expect(earningsEstimate("PER_UNIT", 150, 0, 23)).toEqual({ cents: 3450, label: "Gross if all accepted" });
    expect(earningsEstimate("SHIFT_RATE", 12000, 0, 0)).toEqual({ cents: 12000, label: "Per completed shift" });
    expect(earningsEstimate("HOURLY", null, 1, 1)).toBeNull();
  });
});

describe("time outside the schedule", () => {
  it("flags an early check-in and a late check-out for the reviewer", () => {
    expect(scheduleFlags(shift([ev("CHECK_IN", -10), ev("CHECK_OUT", 8 * 60 + 12)]))).toEqual([]);
    expect(scheduleFlags(shift([ev("CHECK_IN", -45), ev("CHECK_OUT", 8 * 60 + 190)]))).toEqual([
      "Checked in 45 min before the scheduled start.",
      "Checked out 3h 10m after the scheduled end.",
    ]);
  });
});

describe("supervisor corrections (M7)", () => {
  const evId = (id: string, type: string, min: number, payload: Record<string, unknown> = {}): FieldEvent => ({ id, type, payload, actorId: "w", createdAt: at(min) });
  const done = () => shift([evId("ci", "CHECK_IN", 0), evId("sig", "SIGNATURE_SUBMITTED", 60, { count: 20 }), evId("ps", "PAUSE_START", 120), evId("pe", "PAUSE_END", 150), evId("co", "CHECK_OUT", 240)], { status: "COMPLETED" });
  const now = at(10 * 60);

  it("corrects a count: a signed, reasoned CORRECTION that every reader applies", () => {
    const out = correctionAction(done(), { kind: "correct_event", eventId: "sig", count: 18, reason: "Two sheets were counted twice" }, "sup", now);
    expect(out).toEqual({ ok: true, event: { type: "CORRECTION", payload: { supersedesEventId: "sig", signedBy: "sup", reason: "Two sheets were counted twice", count: 18 }, createdAt: now } });
    if (!out.ok) return;
    const s = done();
    s.events.push({ id: "c1", type: "CORRECTION", payload: out.event.payload, actorId: "sup", createdAt: out.event.createdAt });
    expect(shiftState(s).signatures).toBe(18);
  });

  it("corrects a time, and the live clock and flags follow", () => {
    const s = done();
    const out = correctionAction(s, { kind: "correct_event", eventId: "co", at: at(300), reason: "Checked out late; forgot to tap" }, "sup", now);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    s.events.push({ id: "c1", type: "CORRECTION", payload: out.event.payload, actorId: "sup", createdAt: now });
    expect(shiftState(s).checkedOutAt).toEqual(at(300));
    expect(activeTime(s, now).ms).toBe((300 - 30) * 60_000);
  });

  it("refuses a correction that would leave a worker's take-back with nothing to take back, or outside the shift", () => {
    const base = shift([evId("ci", "CHECK_IN", 0), evId("s1", "SIGNATURE_SUBMITTED", 5, { count: 1 }), evId("u1", "SIGNATURE_UNDONE", 6, { count: 1 }), evId("co", "CHECK_OUT", 60)], { status: "COMPLETED" });
    const why = (s: ShiftFacts, a: Parameters<typeof correctionAction>[1]) => {
      const r = correctionAction(s, a, "sup", now);
      return r.ok ? "ok" : r.reason;
    };
    // The +1 moved after its take-back: that signature would quietly come back.
    expect(why(base, { kind: "correct_event", eventId: "s1", at: at(7), reason: "typed the wrong time" })).toMatch(/nothing left to take back/);
    // Check-out moved before the take-back.
    expect(why(base, { kind: "correct_event", eventId: "co", at: at(5.5), reason: "typed the wrong time" })).toMatch(/while on shift/);
    // A +5 lowered under the two take-backs that followed it.
    const five = shift([evId("ci", "CHECK_IN", 0), evId("s5", "SIGNATURE_SUBMITTED", 5, { count: 5 }), evId("u1", "SIGNATURE_UNDONE", 6, { count: 1 }), evId("u2", "SIGNATURE_UNDONE", 7, { count: 1 })]);
    expect(why(five, { kind: "correct_event", eventId: "s5", count: 1, reason: "only one was collected" })).toMatch(/nothing left/);
    expect(why(five, { kind: "correct_event", eventId: "s5", count: 2, reason: "only two were collected" })).toBe("ok");
    // Other corrections around a take-back go through.
    expect(why(base, { kind: "correct_event", eventId: "ci", at: at(-10), reason: "checked in early, phone was off" })).toBe("ok");
    expect(why(base, { kind: "enter_event", type: "SIGNATURE_SUBMITTED", at: at(20), count: 3, reason: "a sheet logged on paper" })).toBe("ok");
  });

  it("a shift whose record already has a take-back with nothing before it can still be corrected", () => {
    // A take-back that took nothing (the +1 it followed rejected at review, say): fixing the rest isn't blocked by it.
    const s = shift([evId("ci", "CHECK_IN", 0), evId("u1", "SIGNATURE_UNDONE", 5, { count: 1 }), evId("s1", "SIGNATURE_SUBMITTED", 10, { count: 4 })], { status: "ACTIVE" });
    expect(correctionAction(s, { kind: "enter_event", type: "CHECK_OUT", at: at(200), reason: "forgot to check out at the end" }, "sup", now)).toMatchObject({ ok: true });
    expect(correctionAction(s, { kind: "correct_event", eventId: "ci", at: at(-5), reason: "checked in early, phone was off" }, "sup", now)).toMatchObject({ ok: true });
  });

  it("a worker's take-back counts only the signatures the shift had by its own time", () => {
    // A supervisor entered +5 at 10:30; a take-back dated 10:20 has nothing before it.
    const s = shift([evId("ci", "CHECK_IN", 0), { ...evId("e5", "SIGNATURE_SUBMITTED", 30, { count: 5, enteredBy: "sup", reason: "x" }), actorId: "sup" }]);
    expect(workerAction(s, { kind: "undo_signature" }, at(20))).toEqual({ ok: false, reason: "There's no signature to take back." });
    expect(workerAction(s, { kind: "undo_signature" }, at(31))).toMatchObject({ ok: true });
    // The worker's own +1, stored at the server's time a little after the phone's clock: still there to take back.
    expect(workerAction(shift([evId("ci", "CHECK_IN", 0), evId("s1", "SIGNATURE_SUBMITTED", 10, { count: 1 })]), { kind: "undo_signature" }, at(9))).toMatchObject({ ok: true });
  });

  it("refuses corrections that make an impossible timeline, or change nothing", () => {
    const refuse = (a: Parameters<typeof correctionAction>[1]) => {
      const r = correctionAction(done(), a, "sup", now);
      return r.ok ? "ok" : r.reason;
    };
    expect(refuse({ kind: "correct_event", eventId: "pe", at: at(100), reason: "typed the wrong time" })).toMatch(/break that hadn't started/);
    expect(refuse({ kind: "correct_event", eventId: "co", at: at(50), reason: "typed the wrong time" })).toMatch(/break would still be open|Work has to be logged/);
    expect(refuse({ kind: "correct_event", eventId: "sig", count: 0, reason: "nothing was collected" })).toMatch(/1 to 500/);
    expect(refuse({ kind: "correct_event", eventId: "sig", count: 20, reason: "same count as before" })).toMatch(/already says/);
    expect(refuse({ kind: "correct_event", eventId: "ci", count: 5, reason: "a count on a check-in" })).toMatch(/has no count/);
    expect(refuse({ kind: "correct_event", eventId: "sig", count: 18, reason: "short" })).toMatch(/at least a few words/);
    expect(refuse({ kind: "correct_event", eventId: "nope", count: 18, reason: "that entry is not here" })).toMatch(/isn't on this shift/);
    expect(refuse({ kind: "correct_event", eventId: "co", at: at(11 * 60), reason: "a time in the future" })).toMatch(/future/);
  });

  it("enters a missing check-out in the worker's name, at the stated time", () => {
    const s = shift([evId("ci", "CHECK_IN", 0), evId("sig", "SIGNATURE_SUBMITTED", 60, { count: 20 })], { status: "ACTIVE" });
    const out = correctionAction(s, { kind: "enter_event", type: "CHECK_OUT", at: at(250), reason: "Phone died; left at 1:10 per the worker" }, "sup", now);
    expect(out).toEqual({ ok: true, event: { type: "CHECK_OUT", payload: { enteredBy: "sup", reason: "Phone died; left at 1:10 per the worker" }, createdAt: at(250) } });
    expect(correctionAction(done(), { kind: "enter_event", type: "CHECK_OUT", at: at(250), reason: "a second check-out" }, "sup", now)).toMatchObject({ ok: false, reason: /two check-outs/ });
    expect(correctionAction(s, { kind: "enter_event", type: "CHECK_OUT", at: at(8 * 60 + 150), reason: "far outside the shift" }, "sup", now)).toMatchObject({ ok: false, reason: /2 hours outside/ });
    expect(correctionAction(s, { kind: "enter_event", type: "DOOR_KNOCK", at: at(90), count: 10, reason: "doors on a petition shift" }, "sup", now)).toMatchObject({ ok: false, reason: /canvass/ });
  });

  it("returns a packet only after it went out, and never on a cancelled shift", () => {
    const s = shift([evId("ci", "CHECK_IN", 0), evId("pp", "PACKET_PICKUP", 30, { packetId: "18A", sheets: 20 })], { status: "ACTIVE" });
    expect(correctionAction(s, { kind: "enter_event", type: "PACKET_RETURN", at: at(20), packetId: "18a", sheetsReturned: 20, signatures: 15, reason: "returned before pickup?" }, "sup", now)).toMatchObject({ ok: false, reason: /wasn't out/ });
    expect(correctionAction(s, { kind: "enter_event", type: "PACKET_RETURN", at: at(200), packetId: "18a", sheetsReturned: 20, signatures: 15, reason: "Luis took it back at 12:20" }, "sup", now)).toMatchObject({ ok: true, event: { type: "PACKET_RETURN", payload: { packetId: "18A", sheetsReturned: 20, signatures: 15 } } });
    expect(correctionAction(shift([], { status: "CANCELLED" }), { kind: "enter_event", type: "CHECK_IN", at: at(0), reason: "entering on a cancelled shift" }, "sup", now)).toMatchObject({ ok: false, reason: /cancelled/ });
  });

  it("timelineProblem: the whole-shift sanity check", () => {
    expect(timelineProblem(done().events, done())).toBeNull();
    expect(timelineProblem([evId("a", "CHECK_OUT", 10)], done())).toMatch(/needs a check-in/);
    expect(timelineProblem([evId("pp", "PACKET_PICKUP", 10, { packetId: "1" })], done())).toMatch(/only go out while on shift/);
  });

  it("checks the 2-hour window only on the time being set: a worker's own late check-out never blocks other corrections", () => {
    // The shift is scheduled 0–8h (shift() default); the worker checked out 2.5h after the end.
    const late = shift([evId("ci", "CHECK_IN", 0), evId("sig", "SIGNATURE_SUBMITTED", 60, { count: 20 }), evId("co", "CHECK_OUT", 8 * 60 + 150)], { status: "COMPLETED" });
    expect(correctionAction(late, { kind: "correct_event", eventId: "sig", count: 18, reason: "Two sheets were counted twice" }, "sup", at(12 * 60))).toMatchObject({ ok: true });
    expect(correctionAction(late, { kind: "correct_event", eventId: "ci", at: at(-130), reason: "an hour-ten before the window" }, "sup", at(12 * 60))).toMatchObject({ ok: false, reason: /2 hours outside/ });
    expect(correctionAction(late, { kind: "correct_event", eventId: "ci", at: at(-100), reason: "inside the window is fine" }, "sup", at(12 * 60))).toMatchObject({ ok: true });
  });

  it("drops an entry a per-entry review rejected, with or without corrections, so state agrees with pay", () => {
    const s = done();
    s.validations = [{ workEventId: "co", status: "REJECTED", reason: "not them", createdAt: at(300) }];
    expect(shiftState(s).checkedOutAt).toBeNull();
    expect(shiftState(s).signatures).toBe(20);
  });
});

describe("shift status for lists and heads (redesign §4.1.3)", () => {
  const base: ShiftState = { ...shiftState(shift()) };
  const end = at(8 * 60);
  const t = (min: number) => ({ endsAt: end, now: at(min) });
  const inAt = { ...base, checkedInAt: at(0) };

  it("is live only while checked in and not past the end; at the end itself still live", () => {
    expect(shiftStatusLabel(inAt, t(60))).toEqual({ label: "On shift", state: "live" });
    expect(shiftStatusLabel({ ...inAt, paused: true }, t(60))).toEqual({ label: "On break", state: "live" });
    expect(shiftStatusLabel(inAt, t(8 * 60))).toEqual({ label: "On shift", state: "live" });
  });

  it("says a check-in past the end has no check-out received (overdue), never live", () => {
    expect(shiftStatusLabel(inAt, t(8 * 60 + 1))).toEqual({ label: "No check-out received", state: "overdue" });
    expect(shiftStatusLabel({ ...inAt, paused: true }, t(9 * 60))).toEqual({ label: "No check-out received", state: "overdue" });
  });

  it("lets a check-out win over the end: in review, then the closeout's verdict", () => {
    const out = { ...inAt, checkedOutAt: at(8 * 60 + 30) };
    expect(shiftStatusLabel(out, t(10 * 60))).toEqual({ label: "In review", state: "pending" });
    const closeout = (status: "APPROVED" | "REJECTED") => ({ ...out, closeout: { status } as ShiftState["closeout"] });
    expect(shiftStatusLabel(closeout("APPROVED"), t(10 * 60))).toEqual({ label: "Approved", state: "approved" });
    expect(shiftStatusLabel(closeout("REJECTED"), t(10 * 60))).toEqual({ label: "Not approved", state: "blocked" });
  });

  it("ends a shift nobody checked in to as closed, and cancelled always reads cancelled", () => {
    expect(shiftStatusLabel(base, t(-30))).toEqual({ label: "Scheduled", state: "pending" });
    expect(shiftStatusLabel(base, t(9 * 60))).toEqual({ label: "Ended without a check-in", state: "closed" });
    expect(shiftStatusLabel({ ...inAt, cancelled: true }, t(9 * 60))).toEqual({ label: "Cancelled", state: "closed" });
  });

  it("without the schedule and time, never claims overdue or ended", () => {
    expect(shiftStatusLabel(inAt)).toEqual({ label: "On shift", state: "live" });
    expect(shiftStatusLabel(base)).toEqual({ label: "Scheduled", state: "pending" });
    expect(shiftStatusLabel(inAt, { endsAt: null, now: at(99 * 60) })).toEqual({ label: "On shift", state: "live" });
  });
});
