import { readTurf, type TurfPolygon } from "@/lib/field-day";

/**
 * Homes in a drawn area, from the U.S. Census Bureau, asked for live.
 *
 * What the Census gives, and doesn't: it publishes how many housing units and
 * people each census block had in the 2020 count, and the blocks' shapes. It
 * never publishes addresses or anything about a household (Title 13), so this
 * can size a turf and say how many walkbooks it is worth, and cannot make the
 * list of doors: that still comes from a file the organization brings.
 *
 * The service is TIGERweb's "2020 Census Blocks" layer (no key). Only the
 * area's bounding box is sent: no address, no person, nothing of the app's own
 * data. A block counts when its centre point is inside the drawn area, so a
 * block cut by the line is counted whole or not at all: an estimate, said as one.
 */
export const CENSUS_BLOCKS_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/2/query";
/** The count's year, for the words beside the number. */
export const CENSUS_YEAR = 2020;
/** A drawn area wider or taller than this (in degrees: about 14 miles north to south) is not a turf; asking would be thousands of blocks. */
export const CENSUS_MAX_SPAN = 0.2;
/** Blocks asked for at once; the service says when there were more. */
const PAGE = 2000;

export interface CensusBlock {
  geoid: string;
  homes: number;
  people: number;
  lat: number;
  lon: number;
}
export interface HomesEstimate {
  homes: number;
  people: number;
  /** Blocks whose centre is inside the area. */
  blocks: number;
  /** The service held some blocks back: the true number is higher. */
  partial: boolean;
  year: number;
}

type Box = { west: number; south: number; east: number; north: number };

export function boundsOf(turf: TurfPolygon): Box {
  const ring = turf.coordinates[0];
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return { west: Math.min(...lons), south: Math.min(...lats), east: Math.max(...lons), north: Math.max(...lats) };
}

/** Reads a drawn area for a count: a valid turf, and not a whole county. */
export function readCountArea(v: unknown): { ok: true; turf: TurfPolygon; box: Box } | { ok: false; reason: string } {
  const turf = readTurf(v);
  if (!turf) return { ok: false, reason: "Draw the area first." };
  const box = boundsOf(turf);
  if (box.east - box.west > CENSUS_MAX_SPAN || box.north - box.south > CENSUS_MAX_SPAN) return { ok: false, reason: "That area is too big to count. Draw a smaller one." };
  return { ok: true, turf, box };
}

export function censusBlocksQuery(box: Box): string {
  const q = new URLSearchParams({
    geometry: [box.west, box.south, box.east, box.north].map((n) => n.toFixed(6)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "GEOID,HU100,POP100,CENTLAT,CENTLON",
    returnGeometry: "false",
    resultRecordCount: String(PAGE),
    f: "json",
  });
  return `${CENSUS_BLOCKS_URL}?${q}`;
}

/** Reads the service's answer. Anything that isn't a block with whole, non-negative counts and a centre is left out. */
export function parseCensusBlocks(body: unknown): { blocks: CensusBlock[]; more: boolean } | null {
  const b = body as { features?: unknown; exceededTransferLimit?: unknown; error?: unknown } | null;
  if (!b || typeof b !== "object" || b.error || !Array.isArray(b.features)) return null;
  const blocks: CensusBlock[] = [];
  for (const f of b.features) {
    const a = (f as { attributes?: Record<string, unknown> } | null)?.attributes;
    if (!a) continue;
    const homes = Number(a.HU100);
    const people = Number(a.POP100);
    const lat = Number(a.CENTLAT);
    const lon = Number(a.CENTLON);
    if (typeof a.GEOID !== "string" || !Number.isInteger(homes) || homes < 0 || !Number.isInteger(people) || people < 0 || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    blocks.push({ geoid: a.GEOID, homes, people, lat, lon });
  }
  return { blocks, more: b.exceededTransferLimit === true };
}

/** Whether a point is inside a ring of [lon, lat] corners (ray casting; a point on the line may fall either way). */
export function insideRing(lon: number, lat: number, ring: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The blocks whose centre is inside the area, added up. A block is counted once however often the service lists it. */
export function estimateHomes(turf: TurfPolygon, blocks: readonly CensusBlock[], more = false): HomesEstimate {
  const seen = new Set<string>();
  let homes = 0;
  let people = 0;
  for (const b of blocks) {
    if (seen.has(b.geoid) || !insideRing(b.lon, b.lat, turf.coordinates[0])) continue;
    seen.add(b.geoid);
    homes += b.homes;
    people += b.people;
  }
  return { homes, people, blocks: seen.size, partial: more, year: CENSUS_YEAR };
}

/** How many walkbooks that many homes is worth, at a given size of book. */
export const booksFor = (homes: number, perBook: number): number => (homes > 0 && perBook > 0 ? Math.ceil(homes / perBook) : 0);

/**
 * Asks the Census Bureau for the blocks around a drawn area and adds up the ones inside it. `null` when the service
 * didn't answer in time or answered something unreadable: the caller says so; nothing is guessed.
 */
export async function countHomes(turf: TurfPolygon, fetcher: typeof fetch = fetch, timeoutMs = 10_000): Promise<HomesEstimate | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetcher(censusBlocksQuery(boundsOf(turf)), { signal: ctrl.signal, headers: { accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return null;
    const parsed = parseCensusBlocks(await res.json().catch(() => null));
    return parsed ? estimateHomes(turf, parsed.blocks, parsed.more) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
