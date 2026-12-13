import { beforeEach, describe, expect, it, vi } from "vitest";

// The cut's server action, without a database: who is signed in, and what reached the data layer.
vi.mock("@/lib/employer-session", () => ({ requireArea: async () => ({ userId: "profile", orgId: "org" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const cut = vi.fn();
vi.mock("@/lib/walkbooks-data", () => ({
  cutWalkbooks: (...a: unknown[]) => cut(...a),
  previewCut: vi.fn(),
  assignWalkbook: vi.fn(),
  geocodeImport: vi.fn(),
  handOutRest: vi.fn(),
  importAddresses: vi.fn(),
  joinWalkbooks: vi.fn(),
  moveStop: vi.fn(),
  purgeOwnImport: vi.fn(),
  splitWalkbook: vi.fn(),
  takeBackFromLeft: vi.fn(),
}));

const { cutWalkbooksAction } = await import("./actions");
const initial = { ok: false, message: "", errors: {} };

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ jobId: "job", importId: "file", cutBy: "doors", stopsPerBook: "40", bookCount: "4", ...fields })) fd.set(k, v);
  return fd;
}

describe("cutWalkbooksAction: a cut only ever makes what a preview showed", () => {
  beforeEach(() => cut.mockReset());

  it("refuses a cut sent without a preview key, and nothing reaches the data layer", async () => {
    const r = await cutWalkbooksAction(initial, form({}));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Preview first/);
    expect(cut).not.toHaveBeenCalled();
    // Blank is the same as missing: a key of spaces is no key.
    expect((await cutWalkbooksAction(initial, form({ previewKey: "   " }))).message).toMatch(/Preview first/);
    expect(cut).not.toHaveBeenCalled();
  });

  it("an area switched on with nothing drawn is a mistake, never a whole-file cut", async () => {
    const r = await cutWalkbooksAction(initial, form({ inArea: "on", turfArea: "", previewKey: "k" }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Draw the area first/);
    expect(cut).not.toHaveBeenCalled();
  });

  it("with a preview key, the cut is asked to take exactly that preview, and a changed one comes back as changed", async () => {
    cut.mockResolvedValue({ ok: false, reason: "Things changed since your preview, so nothing was made.", changed: true });
    const r = await cutWalkbooksAction(initial, form({ previewKey: "abc123" }));
    expect(cut).toHaveBeenCalledTimes(1);
    expect(cut.mock.calls[0][7]).toEqual({ expectKey: "abc123" });
    expect(r).toMatchObject({ ok: false, changed: true });
  });
});
