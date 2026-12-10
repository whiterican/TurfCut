import { describe, expect, it } from "vitest";
import { fitPadding, HOUSES_FALLBACK_RELEASE, housesUrl, layerSlots, onMapReady, readRelease } from "./map-gl";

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
