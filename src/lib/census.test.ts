import { describe, expect, it } from "vitest";
import { booksFor, boundsOf, CENSUS_BLOCKS_URL, CENSUS_GEOCODER_URL, censusBlocksQuery, countHomes, estimateHomes, geocodeAddresses, geocodeCsv, missingAllowed, settled, walkHours, insideRing, parseCensusBlocks, parseGeocodeBatch, readCountArea } from "./census";

// A square in Denver, [lon, lat].
const square = { type: "Polygon" as const, coordinates: [[[-104.98, 39.72], [-104.98, 39.74], [-104.96, 39.74], [-104.96, 39.72], [-104.98, 39.72]] as [number, number][]] };
const feature = (geoid: string, homes: number, _people: number, lat: number, lon: number) => ({ attributes: { GEOID: geoid, HU100: homes, CENTLAT: `+${lat}`, CENTLON: String(lon) } });

describe("homes in a drawn area, from the Census", () => {
  it("asks only for the area's bounding box: no address, no key, nothing of the app's own data", () => {
    const url = new URL(censusBlocksQuery(boundsOf(square)));
    expect(url.origin + url.pathname).toBe(CENSUS_BLOCKS_URL);
    expect(url.searchParams.get("geometry")).toBe("-104.980000,39.720000,-104.960000,39.740000");
    expect(url.searchParams.get("outFields")).toBe("GEOID,HU100,CENTLAT,CENTLON");
    expect(url.searchParams.get("returnGeometry")).toBe("false");
    expect([...url.searchParams.keys()].sort()).toEqual(["f", "geometry", "geometryType", "inSR", "orderByFields", "outFields", "resultOffset", "resultRecordCount", "returnGeometry", "spatialRel"]);
  });

  it("counts a block when its centre is inside the area, once, and leaves out the ones outside", () => {
    const parsed = parseCensusBlocks({ features: [feature("a", 100, 210, 39.73, -104.97), feature("b", 40, 90, 39.75, -104.97), feature("a", 100, 210, 39.73, -104.97), feature("c", 0, 0, 39.725, -104.965)] })!;
    expect(parsed.blocks).toHaveLength(4);
    expect(estimateHomes(square, parsed.blocks)).toEqual({ homes: 100, blocks: 2, partial: false, year: 2020 });
  });

  it("says so when the service held blocks back, and reads nothing from an error or a shape it doesn't know", () => {
    expect(estimateHomes(square, [], true).partial).toBe(true);
    expect(parseCensusBlocks({ error: { code: 400 } })).toBeNull();
    expect(parseCensusBlocks({ features: "no" })).toBeNull();
    expect(parseCensusBlocks(null)).toBeNull();
    const odd = parseCensusBlocks({ features: [{ attributes: { GEOID: "x", HU100: -1, CENTLAT: "1", CENTLON: "1" } }, { attributes: { GEOID: "y", HU100: 2.5, CENTLAT: "1", CENTLON: "1" } }, { attributes: { GEOID: "n", HU100: null, CENTLAT: "1", CENTLON: "1" } }, { attributes: { GEOID: "e", HU100: 3, CENTLAT: "", CENTLON: null } }, {}, feature("z", 3, 4, 1, 1)], exceededTransferLimit: true })!;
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

  it("asks for the next page while the service says there is more, in one fixed order, and says so when it gives up", async () => {
    const offsets: string[] = [];
    const paged = (async (url: string) => {
      const o = new URL(url).searchParams.get("resultOffset")!;
      offsets.push(o);
      return new Response(JSON.stringify({ features: [feature(`b${o}`, 10, 0, 39.73, -104.97)], exceededTransferLimit: o === "0" }));
    }) as unknown as typeof fetch;
    expect(await countHomes(square, paged)).toEqual({ homes: 20, blocks: 2, partial: false, year: 2020 });
    expect(offsets).toEqual(["0", "2000"]);
    const endless = (async (url: string) => new Response(JSON.stringify({ features: [feature(new URL(url).searchParams.get("resultOffset")!, 1, 0, 39.73, -104.97)], exceededTransferLimit: true }))) as unknown as typeof fetch;
    expect(await countHomes(square, endless)).toMatchObject({ homes: 5, partial: true });
  });

  it("turns homes into walkbooks, rounding up", () => {
    expect(booksFor(1186, 40)).toBe(30);
    expect(booksFor(40, 40)).toBe(1);
    expect(booksFor(0, 40)).toBe(0);
    expect(booksFor(10, 0)).toBe(0);
  });

  it("guesses nothing when the service is down, slow or unreadable", async () => {
    const ok = (async () => new Response(JSON.stringify({ features: [feature("a", 12, 30, 39.73, -104.97)] }))) as unknown as typeof fetch;
    expect(await countHomes(square, ok)).toEqual({ homes: 12, blocks: 1, partial: false, year: 2020 });
    expect(await countHomes(square, (async () => new Response("no", { status: 503 })) as unknown as typeof fetch)).toBeNull();
    expect(await countHomes(square, (async () => new Response("<html>")) as unknown as typeof fetch)).toBeNull();
    expect(await countHomes(square, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe("map points for addresses, from the Census geocoder", () => {
  const rows = [
    { line1: "1600 Pennsylvania Ave NW", city: "Washington", state: "DC", zip: "20500" },
    { line1: '12 "Old" Mill Rd, Rear', city: "Denver", state: "CO", zip: "80203" },
    { line1: "99999 Nowhere Rd", city: "Denver", state: "CO", zip: "80203" },
  ];
  it("sends a row number, street, city, state and ZIP, and nothing else; no header line", () => {
    expect(geocodeCsv(rows)).toBe('0,"1600 Pennsylvania Ave NW","Washington","DC","20500"\n1,"12 ""Old"" Mill Rd, Rear","Denver","CO","80203"\n2,"99999 Nowhere Rd","Denver","CO","80203"\n');
  });
  it("reads a point only from a row the service matched, and never for a row that wasn't asked about", () => {
    const answer = [
      '"0","1600 Pennsylvania Ave NW, Washington, DC, 20500","Match","Exact","1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500","-77.035189204737,38.898702605246","76225813","L"',
      '"1","12 ""Old"" Mill Rd, Rear, Denver, CO, 80203","Tie"',
      '"2","99999 Nowhere Rd, Denver, CO, 80203","No_Match"',
      '"7","Somewhere else","Match","Exact","X","-104.9,39.7","1","L"',
      '"x","junk","Match","Exact","X","-104.9,39.7","1","L"',
      '"1","dup","Match","Exact","X","not,a point","1","L"',
      "",
    ].join("\n");
    const got = parseGeocodeBatch(answer, 3);
    expect([...got.keys()]).toEqual([0]);
    expect(got.get(0)).toEqual({ lat: 38.898702605246, lng: -77.035189204737 });
  });
  it("posts one file to the geocoder and guesses nothing when it is down or slow", async () => {
    let seen: { url: string; file: string; fields: string[] } | null = null;
    const ok = (async (url: string, init: RequestInit) => {
      const fd = init.body as FormData;
      seen = { url, file: await (fd.get("addressFile") as Blob).text(), fields: [...fd.keys()].sort() };
      return new Response('"0","a","Match","Exact","A","-104.98,39.74","1","R"\n"1","b","No_Match"\n');
    }) as unknown as typeof fetch;
    const got = await geocodeAddresses(rows.slice(0, 2), ok);
    expect(seen!.url).toBe(CENSUS_GEOCODER_URL);
    expect(seen!.fields).toEqual(["addressFile", "benchmark"]);
    expect(seen!.file.split("\n")).toHaveLength(3);
    expect(got?.get(0)).toEqual({ lat: 39.74, lng: -104.98 });
    expect(got?.has(1)).toBe(false);
    expect(await geocodeAddresses(rows, (async () => new Response("busy", { status: 500 })) as unknown as typeof fetch)).toBeNull();
    expect(await geocodeAddresses(rows, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeNull();
    expect((await geocodeAddresses([], ok))?.size).toBe(0);
    // A 200 that doesn't answer every row (an error page, an answer cut off) is no answer: those rows are not "not found".
    expect(await geocodeAddresses(rows.slice(0, 2), (async () => new Response("<html>Service unavailable</html>")) as unknown as typeof fetch)).toBeNull();
    expect(await geocodeAddresses(rows.slice(0, 2), (async () => new Response('"0","a","Match","Exact","A","-104.98,39.74","1","R"\n')) as unknown as typeof fetch)).toBeNull();
  });
});

describe("a whole answer", () => {
  it("may miss one line in fifty of a long file, never one of a few, and a cut-off match is not a point", () => {
    expect([1, 4, 5, 49, 100, 1000].map(missingAllowed)).toEqual([0, 0, 1, 1, 2, 20]);
    expect(parseGeocodeBatch('"0","a","Match","Exact","A","-104.98,3', 1).size).toBe(0);
  });
});

describe("counting without being asked", () => {
  it("waits for the drawing to sit still, counts each drawing once, and never an empty one", () => {
    const w = { raw: "", since: 0, asked: "" };
    expect(settled(w, "", 10_000)).toBe(false);
    expect(settled(w, "A", 10_000)).toBe(false);
    expect(settled(w, "A", 11_000)).toBe(false);
    expect(settled(w, "AB", 12_400)).toBe(false); // a corner moved: the wait starts again
    expect(settled(w, "AB", 14_000)).toBe(false);
    expect(settled(w, "AB", 14_900)).toBe(true);
    expect(settled(w, "AB", 20_000)).toBe(false); // already counted
    expect(settled(w, "", 21_000)).toBe(false);
    expect(settled(w, "", 30_000)).toBe(false);
  });
});

describe("the time estimate", () => {
  it("is homes over the stated pace, to the half hour, and nothing for no homes", () => {
    expect(walkHours(0)).toBe(0);
    expect(walkHours(3)).toBe(0.5);
    expect(walkHours(60)).toBe(3);
    expect(walkHours(1186)).toBe(59.5);
    expect(walkHours(50, 0)).toBe(0);
  });
});
