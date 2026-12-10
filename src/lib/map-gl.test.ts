import { describe, expect, it } from "vitest";
import { beforeEach, vi } from "vitest";
import { addHouses, fitPadding, HOUSES_FALLBACK_RELEASE, housesUrl, layerSlots, loadMapGl, onMapReady, readRelease, type HouseMap } from "./map-gl";

vi.mock("maplibre-gl", () => ({ getWorkerUrl: () => "w", setWorkerUrl: () => {}, addProtocol: () => {} }));
vi.mock("pmtiles", () => ({ Protocol: class { tile = () => {}; } }));

describe("layerSlots", () => {
  it("puts fills just under the 3D buildings and outlines straight after them", () => {
    const layers = [{ id: "land", type: "fill" }, { id: "roads", type: "line" }, { id: "arrows", type: "symbol" }, { id: "building", type: "fill" }, { id: "building-3d", type: "fill-extrusion" }, { id: "poi", type: "symbol" }];
    expect(layerSlots(layers)).toEqual({ underBlocks: "building-3d", overBuildings: "poi" });
  });
  it("draws outlines on top when buildings are the map's last layer", () => {
    expect(layerSlots([{ id: "names", type: "symbol" }, { id: "building-3d", type: "fill-extrusion" }]).overBuildings).toBeUndefined();
  });
  it("keeps outlines under the words on a map with no 3D buildings", () => {
    expect(layerSlots([{ id: "land", type: "fill" }, { id: "names", type: "symbol" }])).toEqual({ underBlocks: "names", overBuildings: "names" });
  });
});

describe("onMapReady", () => {
  const fake = () => {
    const handlers: Record<string, (() => void)[]> = {};
    const styles: unknown[] = [];
    return { handlers, styles, fire: (t: string) => handlers[t]?.forEach((f) => f()), on: (t: string, f: () => void) => void (handlers[t] ??= []).push(f), setStyle: (s: unknown) => void styles.push(s) };
  };
  it("draws once when the map has loaded", () => {
    const m = fake();
    let drawn = 0;
    onMapReady(m, () => drawn++);
    m.fire("styledata");
    m.fire("load");
    m.fire("load");
    expect(drawn).toBe(1);
    expect(m.styles).toEqual([]);
  });
  it("falls back to a blank map when the street map can't be fetched, and only then", () => {
    const m = fake();
    let drawn = 0;
    onMapReady(m, () => drawn++);
    m.fire("error");
    m.fire("error");
    expect(m.styles).toEqual([{ version: 8, sources: {}, layers: [] }]);
    m.fire("load");
    expect(drawn).toBe(1);
    // A map square that fails later (a patch of no signal) is not a reason to blank a map that is already drawn.
    const ok = fake();
    onMapReady(ok, () => {});
    ok.fire("styledata");
    ok.fire("error");
    expect(ok.styles).toEqual([]);
  });
});

describe("fitPadding", () => {
  it("leaves more room at the sides of a tilted map, by its width", () => {
    const el = { clientWidth: 800 } as HTMLElement;
    expect(fitPadding(el, false, 32)).toEqual({ top: 32, bottom: 32, left: 32, right: 32 });
    expect(fitPadding(el, true, 32)).toEqual({ top: 32, bottom: 32, left: 144, right: 144 });
    expect(fitPadding(null, true, 24)).toEqual({ top: 24, bottom: 24, left: 24, right: 24 });
  });
});

describe("the set of houses to draw", () => {
  it("takes the newest release from Overture's list, and only a name shaped like one", () => {
    expect(readRelease({ latest: "2027-01-20.0" })).toBe("2027-01-20.0");
    // Anything else (a changed list, a page of HTML, a name with a path in it) falls back to the set known to work.
    for (const bad of [null, {}, { latest: 7 }, { latest: "../../x" }, { latest: "2027-01-20.0/../evil" }, "2027-01-20.0"]) expect(readRelease(bad)).toBe(HOUSES_FALLBACK_RELEASE);
  });
  it("reads them from Overture's own host, one file per release", () => {
    expect(housesUrl("2027-01-20.0")).toBe("pmtiles://https://tiles.overturemaps.org/2027-01-20.0/buildings.pmtiles");
  });
});

describe("addHouses", () => {
  const STYLE = [{ id: "roads", type: "line" }, { id: "building-3d", type: "fill-extrusion" }, { id: "names", type: "symbol" }];
  const fake = (zoom: number, present = ["tc-line", "building-3d"]) => {
    const layers = new Set(present);
    const added: Array<{ id: string; before?: string }> = [];
    const hidden = new Map<string, string>();
    const handlers: Record<string, Array<(e: object) => void>> = {};
    let source = false;
    const m = {
      addSource: () => void (source = true),
      addLayer: (l: { id: string }, before?: string) => void (layers.add(l.id), added.push({ id: l.id, before })),
      getLayer: (id: string) => (layers.has(id) ? {} : undefined),
      getSource: () => (source ? {} : undefined),
      removeLayer: (id: string) => void layers.delete(id),
      removeSource: () => void (source = false),
      setLayoutProperty: (id: string, _n: string, v: string) => void hidden.set(id, v),
      getZoom: () => zoom,
      on: (t: string, f: (e: object) => void) => void (handlers[t] ??= []).push(f),
    };
    return { m: m as unknown as HouseMap, added, hidden, layers, fire: (t: string, e: object) => handlers[t]?.forEach((f) => f(e)), setZoom: (z: number) => void (zoom = z), hasSource: () => source };
  };
  const loaded = { sourceId: "tc-houses", isSourceLoaded: true, tile: {} };
  beforeEach(async () => void (await loadMapGl()));

  it("puts every house layer under the app's first outline, so a turf's edge is never behind a house", async () => {
    const f = fake(16);
    await addHouses(f.m, STYLE, "tc-line", () => true, Promise.resolve("2027-01-20.0"));
    expect(f.added.map((l) => l.id)).toEqual(["tc-houses", "tc-houses-roof", "tc-house-parts"]);
    expect(f.added.every((l) => l.before === "tc-line")).toBe(true);
  });
  it("adds nothing when the outline to go under isn't there, when the map is gone, or on a blank map", async () => {
    const noOutline = fake(16, ["building-3d"]);
    await addHouses(noOutline.m, STYLE, "tc-line", () => true, Promise.resolve("x"));
    const gone = fake(16);
    await addHouses(gone.m, STYLE, "tc-line", () => false, Promise.resolve("x"));
    const blank = fake(16);
    await addHouses(blank.m, [], "tc-line", () => true, Promise.resolve("x"));
    for (const f of [noOutline, gone, blank]) expect([f.added.length, f.hasSource()]).toEqual([0, false]);
  });
  it("keeps the street map's own buildings until houses are on screen: not while zoomed out", async () => {
    const f = fake(11);
    await addHouses(f.m, STYLE, "tc-line", () => true, Promise.resolve("x"));
    f.fire("sourcedata", loaded);
    expect(f.hidden.size).toBe(0);
    f.setZoom(15);
    f.fire("sourcedata", { sourceId: "other", isSourceLoaded: true, tile: {} });
    // The frame the map zooms in: "loaded", with no square of houses asked for yet.
    f.fire("sourcedata", { sourceId: "tc-houses", isSourceLoaded: true });
    expect(f.hidden.size).toBe(0);
    f.fire("sourcedata", loaded);
    expect(f.hidden.get("building-3d")).toBe("none");
  });
  it("brings the map's own buildings back when the houses fail, even after they were shown; one lost square is not a failure", async () => {
    const f = fake(16);
    await addHouses(f.m, STYLE, "tc-line", () => true, Promise.resolve("x"));
    f.fire("sourcedata", loaded);
    for (let i = 0; i < 3; i++) f.fire("error", { sourceId: "tc-houses", tile: {} });
    expect([f.hidden.get("building-3d"), f.hasSource()]).toEqual(["none", true]);
    f.fire("error", { sourceId: "tc-houses", tile: {} });
    expect([f.hidden.get("building-3d"), f.hasSource(), f.layers.has("tc-houses")]).toEqual(["visible", false, false]);
    // The file itself failing ends it at once.
    const g = fake(16);
    await addHouses(g.m, STYLE, "tc-line", () => true, Promise.resolve("x"));
    g.fire("error", { sourceId: "tc-houses" });
    expect([g.hasSource(), g.layers.has("tc-houses-roof")]).toEqual([false, false]);
    // An error from anything else on the map is none of its business.
    const h = fake(16);
    await addHouses(h.m, STYLE, "tc-line", () => true, Promise.resolve("x"));
    h.fire("error", { sourceId: "openmaptiles" });
    expect(h.hasSource()).toBe(true);
  });
});
