import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ apiWorker: vi.fn(), allow: vi.fn(), retryAfter: vi.fn(), record: vi.fn() }));
vi.mock("@/lib/api-session", async (real) => ({ ...(await real<typeof import("@/lib/api-session")>()), apiWorker: m.apiWorker }));
vi.mock("@/lib/auth", () => ({ getSessionProfile: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ allow: m.allow, retryAfter: m.retryAfter }));
vi.mock("@/lib/stop-outcomes-data", async (real) => ({ ...(await real<typeof import("@/lib/stop-outcomes-data")>()), recordStopOutcomes: m.record }));

import { POST } from "./route";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const door = (n: number, extra: Record<string, unknown> = {}) => ({ clientId: id(n), stopId: id(100 + n), outcome: "NOT_HOME", answers: {}, ...extra });
const post = (body: unknown) => POST(new Request("http://t/api/walkbooks/outcomes", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));

describe("POST /api/walkbooks/outcomes", () => {
  beforeEach(() => {
    for (const f of Object.values(m)) f.mockReset();
    m.apiWorker.mockResolvedValue({ session: { userId: "u-1", workerId: "w-1" } });
    m.allow.mockResolvedValue(true);
    m.retryAfter.mockResolvedValue(7);
    m.record.mockResolvedValue([]);
  });

  it("is for a signed-in worker: without one nothing is read or recorded", async () => {
    m.apiWorker.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    expect((await post({ outcomes: [door(1)] })).status).toBe(401);
    expect(m.record).not.toHaveBeenCalled();
  });

  it("records as the session's worker, never as anyone the body names", async () => {
    m.record.mockResolvedValue([{ clientId: id(1), status: "saved" }]);
    const res = await post({ outcomes: [door(1)], workerId: "someone-else", profileId: "someone-else" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(m.record.mock.calls[0][0]).toEqual({ workerId: "w-1", profileId: "u-1" });
    expect(m.allow).toHaveBeenCalledWith("stop-sync", "w-1");
    expect(await res.json()).toEqual({ results: [{ clientId: id(1), status: "saved" }] });
  });

  it("says when to try again if the phone sends too often", async () => {
    m.allow.mockResolvedValue(false);
    const res = await post({ outcomes: [door(1)] });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7");
    expect(m.record).not.toHaveBeenCalled();
  });

  it("refuses whole only what isn't a list of 1 to 25 doors with their own ids", async () => {
    for (const bad of ["not json", {}, { outcomes: "x" }, { outcomes: [] }, { outcomes: Array.from({ length: 26 }, (_, i) => door(i)) }, { outcomes: [{ stopId: id(1) }] }, { outcomes: [door(1), door(1)] }]) {
      expect((await post(bad)).status).toBe(400);
    }
    expect(m.record).not.toHaveBeenCalled();
  });

  it("passes a door it can't read on by its id, so that door alone is refused and the others still go", async () => {
    await post({ outcomes: [door(1), door(2, { answers: { signatures: "five" } }), door(3, { answers: { party: "x" } })] });
    const items = m.record.mock.calls[0][1];
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ clientId: id(1), stopId: id(101), outcome: "NOT_HOME" });
    expect(items[1]).toEqual({ clientId: id(2), unreadable: true });
    expect(items[2]).toEqual({ clientId: id(3), unreadable: true });
  });
});
