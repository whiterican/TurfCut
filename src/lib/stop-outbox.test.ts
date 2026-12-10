import { nextToDo } from "./stop-outbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxEntry, OutboxResult } from "./stop-outbox";

const U = "user-1";
const door = (n: number, over: Partial<OutboxEntry> = {}): Omit<OutboxEntry, "rejected" | "gone" | "savedAt"> => ({ clientId: `c${n}`, stopId: `s${n}`, outcome: "DONE", answers: { talked_to: true }, at: 1000 + n, ...over });
const ok = (results: OutboxResult[]) => ({ ok: true, status: 200, body: { results } });

describe("the phone's list of doors waiting to be sent", () => {
  const store = new Map<string, string>();
  let full = false;
  beforeEach(() => {
    store.clear();
    full = false;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error("QuotaExceededError");
        store.set(k, v);
      },
      removeItem: (k: string) => void store.delete(k),
    });
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a door per user, only its stop id and what was recorded, and survives a reload", async () => {
    let q = await import("./stop-outbox");
    expect(q.enqueue(U, door(1))).toBe(true);
    q.enqueue("user-2", door(9));
    expect(q.unsentStops(U)).toBe(1);
    expect(Object.keys(JSON.parse(store.get("turfcut-stops:user-1")!)[0]).sort()).toEqual(["answers", "at", "clientId", "outcome", "stopId"]);
    // The hand-over the page was showing is kept with the door, as text; anything else there is not a door.
    q.enqueue("user-3", { ...door(4), holding: "h-1" });
    expect(q.entries("user-3")[0].holding).toBe("h-1");
    store.set("turfcut-stops:user-4", JSON.stringify([{ ...door(5), holding: 7 }]));
    expect(q.entries("user-4")).toEqual([]);
    vi.resetModules();
    q = await import("./stop-outbox");
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c1"]);
    expect(q.entries("user-2")).toHaveLength(1);
  });

  it("a second save of a door before the first was sent replaces it", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    q.enqueue(U, door(2));
    q.enqueue(U, { ...door(1), clientId: "c1b", outcome: "NOT_HOME", answers: {} });
    expect(q.entries(U).map((e) => [e.clientId, e.outcome])).toEqual([["c2", "DONE"], ["c1b", "NOT_HOME"]]);
  });

  it("sends in the order recorded; what was saved stays, marked, until the page shows it", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    q.enqueue(U, door(2, { outcome: "REFUSED", answers: {} }));
    const sent: string[][] = [];
    const r = await q.flush(U, async (b) => (sent.push(b.map((x) => x.clientId)), ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const })))), () => 5000);
    expect(sent).toEqual([["c1", "c2"]]);
    expect(r).toMatchObject({ saved: 2, rejected: 0, offline: false, problem: null });
    expect(q.unsentStops(U)).toBe(0);
    expect(q.overlayByStop(q.entries(U), 5_500).get("s2")?.outcome).toBe("REFUSED");
    // The page still shows the old state: kept. Once it shows the new one: dropped.
    q.prune(U, new Map([["s1", { outcome: null, answers: {} }]]), 6000);
    expect(q.entries(U)).toHaveLength(2);
    q.prune(U, new Map([["s1", { outcome: "DONE", answers: { talked_to: true } }], ["s2", { outcome: "REFUSED", answers: {} }]]), 6000);
    expect(q.entries(U)).toHaveLength(0);
  });

  it("a saved door the page never comes to show is dropped after ten minutes", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "duplicate" as const }))), () => 1_000);
    q.prune(U, new Map(), 1_000 + 9 * 60_000);
    expect(q.entries(U)).toHaveLength(1);
    q.prune(U, new Map(), 1_000 + 11 * 60_000);
    expect(q.entries(U)).toHaveLength(0);
  });

  it("no signal: nothing is lost and nothing is marked", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    const r = await q.flush(U, async () => { throw new TypeError("Failed to fetch"); });
    expect(r.offline).toBe(true);
    expect(q.entries(U)[0]).not.toHaveProperty("rejected");
    expect((await q.flush(U, async () => ({ ok: false, status: 503, body: null }))).offline).toBe(true);
    expect(q.unsentStops(U)).toBe(1);
  });

  it("a refusal stays with its reason until dismissed, and is never sent again; the others still go", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    q.enqueue(U, door(2));
    const calls: number[] = [];
    const send = async (b: OutboxEntry[]) => (calls.push(b.length), ok(b.map((x) => (x.clientId === "c1" ? { clientId: x.clientId, status: "rejected" as const, reason: "Stop not found.", gone: true } : { clientId: x.clientId, status: "saved" as const }))));
    expect(await q.flush(U, send)).toMatchObject({ saved: 1, rejected: 1 });
    expect(q.entries(U).find((e) => e.clientId === "c1")).toMatchObject({ rejected: "Stop not found.", gone: true });
    expect(q.overlayByStop(q.entries(U)).has("s1")).toBe(false);
    await q.flush(U, send);
    expect(calls).toEqual([2]);
    q.dismiss(U, "c1");
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c2"]);
  });

  it("signed out or sending too fast: the doors wait and the problem is said", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    expect((await q.flush(U, async () => ({ ok: false, status: 401, body: null }))).problem).toMatch(/Sign in again/);
    expect((await q.flush(U, async () => ({ ok: false, status: 429, body: { error: "Sending too fast." } }))).problem).toBe("Sending too fast.");
    expect(q.unsentStops(U)).toBe(1);
  });

  it("a request the server refuses whole gives up nothing: the doors wait; an answer that settles nothing doesn't loop", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    expect(await q.flush(U, async () => ok([]))).toMatchObject({ saved: 0, problem: expect.stringMatching(/tried again/) });
    const r = await q.flush(U, async () => ({ ok: false, status: 400, body: { error: "Send { outcomes }." } }));
    expect(r).toMatchObject({ rejected: 0, problem: expect.stringMatching(/still saved on this phone/) });
    expect(q.entries(U)[0]).not.toHaveProperty("rejected");
    expect(q.unsentStops(U)).toBe(1);
  });

  it("a corrected door never flips back: a new save is the stop's only entry, even over one already saved", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1, { outcome: "NOT_HOME", answers: {} }));
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const }))), () => 2_000);
    // The page hasn't caught up (no prune), and the worker corrects the door.
    q.enqueue(U, { ...door(1), clientId: "c1b", at: 60_000 });
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c1b"]);
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const }))), () => 61_000);
    q.prune(U, new Map([["s1", { outcome: "DONE", answers: { talked_to: true } }]]), 62_000);
    expect(q.entries(U)).toEqual([]);
  });

  it("the same thing saved twice is one door with one id (a double tap, or Save again while the first is on its way)", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    q.enqueue(U, { ...door(1), clientId: "again", at: 1500 });
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c1"]);
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const }))), () => 2_000);
    q.enqueue(U, { ...door(1), clientId: "tap2", at: 3_000 });
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c1"]);
    // Long after it was saved, the same outcome again is a new visit.
    q.enqueue(U, { ...door(1), clientId: "later", at: 2_000 + 60_000 });
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["later"]);
  });

  it("a door replaced while it was on its way: its answer counts, and the newer one goes straight after", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1, { outcome: "NOT_HOME", answers: {} }));
    const sent: string[] = [];
    const r = await q.flush(U, async (b) => {
      sent.push(...b.map((x) => x.clientId));
      if (sent.length === 1) q.enqueue(U, { ...door(1), clientId: "c1b", at: 5_000 });
      return ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const })));
    });
    expect(sent).toEqual(["c1", "c1b"]);
    expect(r.problem).toBeNull();
    expect(q.unsentStops(U)).toBe(0);
  });

  it("a saved door past its limit shows nothing, and the list a subscriber is given is the same until something changes", async () => {
    const q = await import("./stop-outbox");
    expect(q.entries(U)).toBe(q.entries(U));
    q.enqueue(U, door(1));
    const first = q.entries(U);
    expect(q.entries(U)).toBe(first);
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const }))), () => 1_000);
    expect(q.entries(U)).not.toBe(first);
    expect(q.overlayByStop(q.entries(U), 2_000).has("s1")).toBe(true);
    expect(q.overlayByStop(q.entries(U), 1_000 + 11 * 60_000).has("s1")).toBe(false);
  });

  it("two stored entries with one id are sent as one door, so a damaged store can't block the rest", async () => {
    store.set("turfcut-stops:user-1", JSON.stringify([door(1), { ...door(2), clientId: "c1" }, door(3)]));
    const q = await import("./stop-outbox");
    const sent: string[][] = [];
    await q.flush(U, async (b) => (sent.push(b.map((x) => x.clientId)), ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const })))));
    expect(sent[0]).toEqual(["c1", "c3"]);
    expect(q.unsentStops(U)).toBe(0);
  });

  it("refused doors whose stop has left the page are found, and dismissed together", async () => {
    const q = await import("./stop-outbox");
    q.enqueue(U, door(1));
    q.enqueue(U, door(2));
    await q.flush(U, async (b) => ok(b.map((x) => ({ clientId: x.clientId, status: "rejected" as const, reason: "Not yours.", gone: true }))));
    const lost = q.orphanRefusals(q.entries(U), new Set(["s2"]));
    expect(lost.map((e) => e.stopId)).toEqual(["s1"]);
    q.dismissMany(U, lost.map((e) => e.clientId));
    expect(q.entries(U).map((e) => e.stopId)).toEqual(["s2"]);
  });

  it("more than a batch goes in batches of 25; a second send while one runs is 'busy'", async () => {
    const q = await import("./stop-outbox");
    for (let i = 1; i <= 30; i++) q.enqueue(U, door(i));
    const sizes: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = q.flush(U, async (b) => (sizes.push(b.length), await gate, ok(b.map((x) => ({ clientId: x.clientId, status: "saved" as const })))));
    expect((await q.flush(U, async () => ok([]))).busy).toBe(true);
    release();
    expect((await first).saved).toBe(30);
    expect(sizes).toEqual([25, 5]);
  });

  it("when the phone can't store it, the page keeps it and says so; sign-out forgets it", async () => {
    const q = await import("./stop-outbox");
    full = true;
    expect(q.enqueue(U, door(1))).toBe(false);
    expect(q.outboxMemoryOnly(U)).toBe(true);
    expect(q.unsentStops(U)).toBe(1);
    q.clearStopOutbox(U);
    expect(q.unsentStops(U)).toBe(0);
    expect(q.outboxMemoryOnly(U)).toBe(false);
  });

  it("ignores anything in storage that isn't a door", async () => {
    store.set("turfcut-stops:user-1", JSON.stringify([{ clientId: "x" }, door(3), "junk", { ...door(4), outcome: "PAINTED" }, { ...door(5), answers: { signatures: 2.5 } }, { ...door(6), answers: { note: "likes X" } }]));
    const q = await import("./stop-outbox");
    expect(q.entries(U).map((e) => e.clientId)).toEqual(["c3"]);
    store.set("turfcut-stops:user-1", "{not json");
    expect(q.entries(U)).toEqual([]);
  });
});

describe("the next door", () => {
  const door = (id: string, outcome: string | null) => ({ id, result: { outcome } });
  it("is the first with nothing recorded, here or on the phone, in the order given", () => {
    const stops = [door("a", "DONE"), door("b", null), door("c", null)];
    expect(nextToDo(stops, new Map())).toEqual({ stop: stops[1], again: false, why: "new" });
    expect(nextToDo(stops, new Map([["b", { outcome: "NOT_HOME" }]]))?.stop.id).toBe("c");
    expect(nextToDo(stops, new Map([["b", { outcome: "DONE" }], ["c", { outcome: "REFUSED" }]]))).toBeNull();
    expect(nextToDo([], new Map())).toBeNull();
  });
  it("once none are blank, is the first to come back to, by what the phone last saved", () => {
    const stops = [door("a", "COME_BACK"), door("b", "COME_BACK"), door("c", "DONE")];
    expect(nextToDo(stops, new Map())).toEqual({ stop: stops[0], again: true, why: "back" });
    expect(nextToDo(stops, new Map([["a", { outcome: "DONE" }]]))?.stop.id).toBe("b");
    expect(nextToDo(stops, new Map([["c", { outcome: "COME_BACK" }], ["a", { outcome: "DONE" }], ["b", { outcome: "DONE" }]]))).toEqual({ stop: stops[2], again: true, why: "back" });
    // A door still not answering doesn't hide the ones after it: the next press goes on from the last one offered, round to the start.
    expect(nextToDo(stops, new Map(), "a")?.stop.id).toBe("b");
    expect(nextToDo(stops, new Map(), "b")?.stop.id).toBe("a");
    expect(nextToDo(stops, new Map(), "gone")?.stop.id).toBe("a");
  });
  it("once nothing is blank or to come back to, offers the doors where nobody was home, going round: the second pass", () => {
    const stops = [door("a", "NOT_HOME"), door("b", "DONE"), door("c", "NOT_HOME"), door("d", "COME_BACK")];
    // A come-back goes first.
    expect(nextToDo(stops, new Map())?.why).toBe("back");
    const settled = new Map([["d", { outcome: "REFUSED" }]]);
    expect(nextToDo(stops, settled)).toEqual({ stop: stops[0], again: true, why: "notHome" });
    expect(nextToDo(stops, settled, "a")?.stop.id).toBe("c");
    expect(nextToDo(stops, settled, "c")?.stop.id).toBe("a");
    // Someone answered this time: what the phone saved counts, and the door is no longer offered.
    expect(nextToDo(stops, new Map([...settled, ["a", { outcome: "DONE" }]]))?.stop.id).toBe("c");
    expect(nextToDo(stops, new Map([...settled, ["a", { outcome: "DONE" }], ["c", { outcome: "MOVED_VACANT" }]]))).toBeNull();
    // Only one such door: it is offered again, even right after itself (there is no other to go on to).
    const one = [door("x", "NOT_HOME"), door("y", "DONE")];
    expect(nextToDo(one, new Map(), "x")?.stop.id).toBe("x");
    // The last come-back was just settled: the second pass goes on from there, to the nearest door after it.
    expect(nextToDo(stops, settled, "d")?.stop.id).toBe("a");
    expect(nextToDo([door("a", "NOT_HOME"), door("b", "COME_BACK"), door("c", "NOT_HOME")], new Map([["b", { outcome: "DONE" }]]), "b")?.stop.id).toBe("c");
  });
});
