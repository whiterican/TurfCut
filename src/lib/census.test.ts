import { describe, expect, it } from "vitest";
import { booksFor, boundsOf, CENSUS_BLOCKS_URL, censusBlocksQuery, countHomes, estimateHomes, insideRing, parseCensusBlocks, readCountArea } from "./census";

// A square in Denver, [lon, lat].
const square = { type: "Polygon" as const, coordinates: [[[-104.98, 39.72], [-104.98, 39.74], [-104.96, 39.74], [-104.96, 39.72], [-104.98, 39.72]] as [number, number][]] };
const feature = (geoid: string, homes: number, people: number, lat: number, lon: number) => ({ attributes: { GEOID: geoid, HU100: homes, POP100: people, CENTLAT: `+${lat}`, CENTLON: String(lon) } });

describe("homes in a drawn area, from the Census", () => {
  it("asks only for the area's bounding box: no address, no key, nothing of the app's own data", () => {
    const url = new URL(censusBlocksQuery(boundsOf(square)));
    expect(url.origin + url.pathname).toBe(CENSUS_BLOCKS_URL);
    expect(url.searchParams.get("geometry")).toBe("-104.980000,39.720000,-104.960000,39.740000");
    expect(url.searchParams.get("outFields")).toBe("GEOID,HU100,POP100,CENTLAT,CENTLON");
    expect(url.searchParams.get("returnGeometry")).toBe("false");
    expect([...url.searchParams.keys()].sort()).toEqual(["f", "geometry", "geometryType", "inSR", "outFields", "resultRecordCount", "returnGeometry", "spatialRel"]);
  });

  it("counts a block when its centre is inside the area, once, and leaves out the ones outside", () => {
    const parsed = parseCensusBlocks({ features: [feature("a", 100, 210, 39.73, -104.97), feature("b", 40, 90, 39.75, -104.97), feature("a", 100, 210, 39.73, -104.97), feature("c", 0, 0, 39.725, -104.965)] })!;
    expect(parsed.blocks).toHaveLength(4);
    expect(estimateHomes(square, parsed.blocks)).toEqual({ homes: 100, people: 210, blocks: 2, partial: false, year: 2020 });
  });

  it("says so when the service held blocks back, and reads nothing from an error or a shape it doesn't know", () => {
    expect(estimateHomes(square, [], true).partial).toBe(true);
    expect(parseCensusBlocks({ error: { code: 400 } })).toBeNull();
    expect(parseCensusBlocks({ features: "no" })).toBeNull();
    expect(parseCensusBlocks(null)).toBeNull();
    const odd = parseCensusBlocks({ features: [{ attributes: { GEOID: "x", HU100: -1, POP100: 2, CENTLAT: "1", CENTLON: "1" } }, { attributes: { GEOID: "y", HU100: 2.5, POP100: 2, CENTLAT: "1", CENTLON: "1" } }, {}, feature("z", 3, 4, 1, 1)], exceededTransferLimit: true })!;
    expect(odd.blocks.map((b) => b.geoid)).toEqual(["z"]);
    expect(odd.more).toBe(true);
  });

  it("knows inside from outside for a shape that isn't a box", () => {
    const tri: [number, number][] = [[0, 0], [4, 0], [0, 4], [0, 0]];
    expect(insideRing(1, 1, tri)).toBe(true);
    expect(insideRing(3, 3, tri)).toBe(false);
    expect(insideRing(-1, 1, tri)).toBe(false);
  });

  it("refuses an area that isn't drawn, or is the size of a county", () => {
    expect(readCountArea(null)).toEqual({ ok: false, reason: "Draw the area first." });
    expect(readCountArea(square).ok).toBe(true);
    const huge = { type: "Polygon", coordinates: [[[-105.5, 39.2], [-105.5, 40.2], [-104.5, 40.2], [-104.5, 39.2], [-105.5, 39.2]]] };
    expect(readCountArea(huge)).toEqual({ ok: false, reason: "That area is too big to count. Draw a smaller one." });
  });

  it("turns homes into walkbooks, rounding up", () => {
    expect(booksFor(1186, 40)).toBe(30);
    expect(booksFor(40, 40)).toBe(1);
    expect(booksFor(0, 40)).toBe(0);
    expect(booksFor(10, 0)).toBe(0);
  });

  it("guesses nothing when the service is down, slow or unreadable", async () => {
    const ok = (async () => new Response(JSON.stringify({ features: [feature("a", 12, 30, 39.73, -104.97)] }))) as unknown as typeof fetch;
    expect(await countHomes(square, ok)).toEqual({ homes: 12, people: 30, blocks: 1, partial: false, year: 2020 });
    expect(await countHomes(square, (async () => new Response("no", { status: 503 })) as unknown as typeof fetch)).toBeNull();
    expect(await countHomes(square, (async () => new Response("<html>")) as unknown as typeof fetch)).toBeNull();
    expect(await countHomes(square, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeNull();
  });
});
