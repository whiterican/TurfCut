import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ apiArea: vi.fn(), check: vi.fn(), retryAfter: vi.fn(), countHomes: vi.fn(), countDoors: vi.fn() }));
vi.mock("@/lib/api-session", async (real) => ({ ...(await real<typeof import("@/lib/api-session")>()), apiArea: m.apiArea }));
vi.mock("@/lib/auth", () => ({ getSessionProfile: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ check: m.check, retryAfter: m.retryAfter }));
vi.mock("@/lib/census", async (real) => ({ ...(await real<typeof import("@/lib/census")>()), countHomes: m.countHomes }));
vi.mock("@/lib/walkbooks-data", () => ({ countDoorsInArea: m.countDoors }));

import { POST } from "./route";

const square = { type: "Polygon", coordinates: [[[-104.9, 39.7], [-104.9, 39.71], [-104.89, 39.71], [-104.89, 39.7], [-104.9, 39.7]]] };
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://t/api/field/census-homes", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));

describe("POST /api/field/census-homes", () => {
  beforeEach(() => {
    for (const f of Object.values(m)) f.mockReset();
    m.apiArea.mockResolvedValue({ session: { userId: "u-1", orgId: "org-1" } });
    m.check.mockResolvedValue("ok");
    m.retryAfter.mockResolvedValue(9);
    m.countHomes.mockResolvedValue({ homes: 120, blocks: 4, partial: false, year: 2020 });
    m.countDoors.mockResolvedValue(41);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("is for whoever may see the Field map, and asks nothing of the Census for anyone else", async () => {
    m.apiArea.mockResolvedValue({ error: Response.json({ error: "Your role can't do this." }, { status: 403 }) });
    expect((await post({ polygon: square })).status).toBe(403);
    expect(m.apiArea).toHaveBeenCalledWith("field", "read");
    expect(m.countHomes).not.toHaveBeenCalled();
  });

  it("refuses a request from another site before anything else", async () => {
    const res = await post({ polygon: square }, { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(m.apiArea).not.toHaveBeenCalled();
  });

  it("answers the count with walkbooks at the cut form's own size", async () => {
    const res = await post({ polygon: square });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ homes: 120, blocks: 4, partial: false, year: 2020, doors: 41, books: 2, perBook: 60 });
    // The caller's own organization's doors, never one the body names.
    expect(m.countDoors.mock.calls[0][0]).toBe("org-1");
    expect(m.check).toHaveBeenCalledWith("census", "org-1");
  });

  it("still answers the Census count when the organization's own doors can't be counted", async () => {
    m.countDoors.mockRejectedValue(new Error("db down"));
    const res = await post({ polygon: square });
    expect(res.status).toBe(200);
    expect((await res.json()).doors).toBeNull();
  });

  it("works out no walkbook number from a partial count", async () => {
    m.countHomes.mockResolvedValue({ homes: 9000, blocks: 10000, partial: true, year: 2020 });
    expect((await (await post({ polygon: square })).json()).books).toBe(0);
  });

  it("says so in words when limited, when the limiter or the session check is down, when the drawing is bad, and when the Census doesn't answer", async () => {
    m.check.mockResolvedValue("limited");
    const limited = await post({ polygon: square });
    expect([limited.status, limited.headers.get("retry-after")]).toEqual([429, "9"]);
    m.check.mockResolvedValue("unavailable");
    expect((await post({ polygon: square })).status).toBe(503);
    m.check.mockResolvedValue("ok");
    m.apiArea.mockRejectedValueOnce(new Error("db down"));
    expect((await post({ polygon: square })).status).toBe(503);
    expect((await post({ polygon: { type: "Point" } })).status).toBe(400);
    expect((await post("not json")).status).toBe(400);
    m.countHomes.mockResolvedValue(null);
    const down = await post({ polygon: square });
    expect(down.status).toBe(502);
    expect(typeof (await down.json()).error).toBe("string");
    expect(m.countHomes).toHaveBeenCalledTimes(1);
  });
});
