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
 * corners of a box around the drawing are sent: no address, no person. A
 * block counts when its centre point is inside the drawn area, so a
 * block cut by the line is counted whole or not at all: an estimate, said as one.
 */
export const CENSUS_BLOCKS_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/2/query";
/** The count's year, for the words beside the number. */
export const CENSUS_YEAR = 2020;
/** A drawn area wider or taller than this (in degrees: about 14 miles north to south) is not a turf; asking would be thousands of blocks. */
export const CENSUS_MAX_SPAN = 0.2;
/** Blocks asked for at once; the service says when there were more, and the next page is asked for. */
const PAGE = 2000;
/** Pages asked for at most: past this the answer is said to be partial. */
const MAX_PAGES = 5;

export interface CensusBlock {
  geoid: string;
  homes: number;
  lat: number;
  lon: number;
}
export interface HomesEstimate {
  homes: number;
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

export function censusBlocksQuery(box: Box, offset = 0): string {
  const q = new URLSearchParams({
    geometry: [box.west, box.south, box.east, box.north].map((n) => n.toFixed(6)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    // Housing units and the block's centre: nothing about the people who live there (rule 4).
    outFields: "GEOID,HU100,CENTLAT,CENTLON",
    returnGeometry: "false",
    // A fixed order, so pages don't overlap or skip.
    orderByFields: "GEOID",
    resultOffset: String(offset),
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
    // A missing value is not a zero: Number(null) and Number("") are both 0.
    const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
    const homes = num(a.HU100);
    const lat = num(a.CENTLAT);
    const lon = num(a.CENTLON);
    if (typeof a.GEOID !== "string" || !Number.isInteger(homes) || homes < 0 || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    blocks.push({ geoid: a.GEOID, homes, lat, lon });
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
  for (const b of blocks) {
    if (seen.has(b.geoid) || !insideRing(b.lon, b.lat, turf.coordinates[0])) continue;
    seen.add(b.geoid);
    homes += b.homes;
  }
  return { homes, blocks: seen.size, partial: more, year: CENSUS_YEAR };
}

/** How many walkbooks that many homes is worth, at a given size of book. */
export const booksFor = (homes: number, perBook: number): number => (homes > 0 && perBook > 0 ? Math.ceil(homes / perBook) : 0);

/**
 * Asks the Census Bureau for the blocks around a drawn area and adds up the ones inside it. `null` when the service
 * didn't answer in time or answered something unreadable: the caller says so; nothing is guessed.
 */
export async function countHomes(turf: TurfPolygon, fetcher: typeof fetch = fetch, timeoutMs = 12_000): Promise<HomesEstimate | null> {
  const ctrl = new AbortController();
  // One clock for all the pages.
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const box = boundsOf(turf);
    const blocks: CensusBlock[] = [];
    let more = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await fetcher(censusBlocksQuery(box, page * PAGE), { signal: ctrl.signal, headers: { accept: "application/json" }, cache: "no-store" });
      if (!res.ok) return null;
      const parsed = parseCensusBlocks(await res.json().catch(() => null));
      if (!parsed) return null;
      blocks.push(...parsed.blocks);
      more = parsed.more;
      if (!more) break;
    }
    return estimateHomes(turf, blocks, more);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ---- Map points for addresses: the Census geocoder -------------------------------------------- */

/**
 * The Census Bureau's batch geocoder: a CSV of addresses in, the same rows back with a map point where it found
 * the address. What is sent is a row number, the street line, city, state and ZIP, and nothing else: never a name,
 * a unit, a record ID or any other column of the file, and never the app's own ids (the row number means nothing
 * outside the request that carries it).
 */
/**
 * The pace the time estimate assumes: doors one person reaches in an hour on foot, walking included. A planning
 * figure for sizing turf, shown beside every estimate; never a target and never measured against a worker (rule 5).
 */
export const DOORS_PER_HOUR = 20;
/** Hours for one person to walk this many homes, to the half hour, never less than half an hour for any homes at all. */
export const walkHours = (homes: number, perHour = DOORS_PER_HOUR): number => (homes > 0 && perHour > 0 ? Math.max(0.5, Math.round((homes / perHour) * 2) / 2) : 0);

/** How long a drawing must sit still before it is counted without being asked: corners are still being placed until then. */
export const SETTLE_MS = 2500;
/**
 * The drawing as seen on each look: true, once, when a drawing that hasn't been counted has sat unchanged for
 * SETTLE_MS. `w` is the caller's memory between looks (the drawing, since when, the last one counted).
 */
export function settled(w: { raw: string; since: number; asked: string }, raw: string, now: number): boolean {
  if (raw !== w.raw) {
    w.raw = raw;
    w.since = now;
    return false;
  }
  if (!raw || raw === w.asked || now - w.since < SETTLE_MS) return false;
  w.asked = raw;
  return true;
}

export const CENSUS_GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch";
/** Addresses in one request. The service takes 10,000 but is slow (ten seconds before the first row); this many fits one press of the button. */
export const GEOCODE_CHUNK = 1000;

export interface GeocodeRow {
  line1: string;
  city: string;
  state: string;
  zip: string;
}
export interface GeocodePoint {
  lat: number;
  lng: number;
}

const csvCell = (v: string) => `"${v.replace(/[\r\n]+/g, " ").replace(/"/g, '""')}"`;

/** The request's file: one line per address, numbered from 0 in the order given. No header line (the service would read it as an address). */
export function geocodeCsv(rows: readonly GeocodeRow[]): string {
  return rows.map((r, i) => [String(i), csvCell(r.line1), csvCell(r.city), csvCell(r.state), csvCell(r.zip)].join(",")).join("\n") + "\n";
}

/** One CSV line into its cells (quoted cells may hold commas and doubled quotes). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/**
 * Reads the service's answer: row number -> point, for rows it matched. A row it couldn't place ("No_Match"), was
 * unsure of ("Tie"), or answered with anything that isn't a point in the United States' range, is simply absent.
 * Row numbers outside 0..count-1 are ignored, so an answer can never write to a row that wasn't asked about.
 */
export function parseGeocodeBatch(text: string, count: number): Map<number, GeocodePoint> {
  const out = new Map<number, GeocodePoint>();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = cells(line);
    const n = Number(c[0]);
    // A matched row has eight cells; fewer is a line cut off part-way (its point may be cut too).
    if (!/^\d+$/.test(c[0] ?? "") || n >= count || c[2] !== "Match" || c.length < 8) continue;
    const [lonText, latText] = (c[5] ?? "").split(",");
    const lng = Number(lonText);
    const lat = Number(latText);
    if (!lonText || !latText || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -15 || lat > 72 || lng < -180 || lng > 180) continue;
    out.set(n, { lat, lng });
  }
  return out;
}

/**
 * Rows a whole answer may leave out: none of a few, one of a short file, one in fifty of a long one. A single line
 * the service can't read must not hold a thousand others at "didn't answer" for ever; an error page still falls short.
 */
export const missingAllowed = (count: number) => (count < 5 ? 0 : Math.max(1, Math.floor(count / 50)));

/** How many of the rows asked about the answer mentions at all (matched or not). */
export function answeredRows(text: string, count: number): number {
  const seen = new Set<number>();
  for (const line of text.split(/\r?\n/)) {
    const first = cells(line)[0] ?? "";
    if (/^\d+$/.test(first) && Number(first) < count) seen.add(Number(first));
  }
  return seen.size;
}

/**
 * Asks the geocoder to place up to GEOCODE_CHUNK addresses. `null` when the service didn't answer in time or
 * answered an error: nothing is guessed, and the caller tries those addresses again later.
 */
export async function geocodeAddresses(rows: readonly GeocodeRow[], fetcher: typeof fetch = fetch, timeoutMs = 35_000): Promise<Map<number, GeocodePoint> | null> {
  if (!rows.length) return new Map();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const form = new FormData();
    form.set("addressFile", new Blob([geocodeCsv(rows)], { type: "text/csv" }), "addresses.csv");
    form.set("benchmark", "Public_AR_Current");
    const res = await fetcher(CENSUS_GEOCODER_URL, { method: "POST", body: form, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return null;
    const text = await res.text();
    // The service answers every row, placed or not. Fewer means an error page or a cut-off answer, not "couldn't be found".
    if (answeredRows(text, rows.length) < rows.length - missingAllowed(rows.length)) return null;
    return parseGeocodeBatch(text, rows.length);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
