/**
 * The map every screen draws on: MapLibre in the browser, over OpenFreeMap's
 * copy of OpenStreetMap (streets; free, no key), with every building from
 * Overture Maps stood up on it (addHouses, below). Only map squares are
 * asked for, by where the map looks: no address, door or name is sent to
 * either host.
 */

import type { ExpressionSpecification, Map as GlMap } from "maplibre-gl";

/** Street map with every building as its own shape. */
export const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
/** The tilted view: buildings stand up as blocks. Flat is straight down, north up. */
export const MAP_TILT = { pitch: 55, bearing: -17 };
export const MAP_FLAT = { pitch: 0, bearing: 0 };
export const US_CENTER: [number, number] = [-98.35, 39.5];

/** Loads the map code (a separate download, only on pages with a map). Rejects when it can't be fetched (no signal). */
export async function loadMapGl() {
  const gl = await import("maplibre-gl");
  // The library reads map squares in a background worker and looks for that file beside its own, which a bundled
  // app doesn't have: this hands it the copy the build puts out with the app's own files (same origin).
  if (!gl.getWorkerUrl()) gl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
  // The houses (below) come as one big file read a few squares at a time; this teaches the map to read it.
  // A page saved for offline may hold the map's code and not this reader: the map then opens without houses.
  if (!readsHouses) {
    try {
      const { Protocol } = await import("pmtiles");
      gl.addProtocol("pmtiles", new Protocol().tile);
      readsHouses = true;
    } catch {
      // No houses this time; the next map on this page tries again.
    }
  }
  return gl;
}
let readsHouses = false;

/**
 * Every house. The street map's own buildings are OpenStreetMap's, which has drawn the towers downtown and few of
 * the houses on an ordinary American street. Overture Maps (open data: OpenStreetMap plus footprints traced from
 * aerial photos) has nearly every building in the country, free and with no key. Like the street map, only map
 * squares are asked for, by where the map looks.
 */
const HOUSES_HOST = "https://tiles.overturemaps.org";
/** Overture puts out a new set about monthly and takes old ones down after a while: this one is the fallback when
 *  the list of sets can't be read. */
export const HOUSES_FALLBACK_RELEASE = "2026-11-18.0";
const RELEASE_RE = /^\d{4}-\d{2}-\d{2}\.\d+$/;
export const housesUrl = (release: string) => `pmtiles://${HOUSES_HOST}/${release}/buildings.pmtiles`;
/** A release name as Overture's list gives it, or the fallback when it gives anything else. */
export const readRelease = (catalog: unknown) => {
  const latest = (catalog as { latest?: unknown } | null)?.latest;
  return typeof latest === "string" && RELEASE_RE.test(latest) ? latest : HOUSES_FALLBACK_RELEASE;
};
let release: Promise<string> | null = null;
/** The newest set of houses, asked for once per page (and not at all without a map). Never fails: the fallback stands in. */
export function latestHouses(): Promise<string> {
  release ??= fetch("https://stac.overturemaps.org/catalog.json", { signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? r.json() : null))
    .then(readRelease, () => HOUSES_FALLBACK_RELEASE);
  return release;
}

const HOUSE_LAYERS = ["tc-houses", "tc-houses-roof", "tc-house-parts", "tc-house-parts-roof"];
/** Houses stand up from this zoom, as the street map's own buildings do. */
const HOUSES_FROM = 14;
/** Under this many metres a building is drawn as a house, with a roof. */
const HOUSE_MAX = 12;
const WALL = "#efe7d6";
const ROOF = "#96705f";
const BLOCK = "#d6d0c4";
/** A building's height in metres: what the data says, else 3.2 m a floor, else a house (a storey and its roof). */
export const HOUSE_HEIGHT: ExpressionSpecification = ["coalesce", ["get", "height"], ["*", 3.2, ["coalesce", ["get", "num_floors"], 1.9]]];

/**
 * Adds every house as a block, in place of the street map's own (sparser) buildings. The map's own stay until the
 * houses have come, and stay for good if they can't be fetched: the picture only ever gains buildings.
 */
export async function addHouses(m: GlMap, layers: { id: string; type: string }[], before: string | undefined, alive: () => boolean) {
  const own = layers.filter((l) => l.type === "fill-extrusion").map((l) => l.id);
  // A blank map (no signal) has nothing to stand houses on, and nothing to fetch them with.
  if (!own.length || !readsHouses) return;
  const set = await latestHouses();
  if (!alive() || m.getSource("tc-houses")) return;
  let settled = false;
  m.on("error", (e) => {
    if (settled || (e as { sourceId?: string }).sourceId !== "tc-houses" || !alive()) return;
    settled = true;
    for (const id of HOUSE_LAYERS) if (m.getLayer(id)) m.removeLayer(id);
    if (m.getSource("tc-houses")) m.removeSource("tc-houses");
    for (const id of own) m.setLayoutProperty(id, "visibility", "visible");
  });
  m.on("sourcedata", (e) => {
    if (settled || e.sourceId !== "tc-houses" || !e.isSourceLoaded || !alive()) return;
    settled = true;
    for (const id of own) m.setLayoutProperty(id, "visibility", "none");
  });
  m.addSource("tc-houses", { type: "vector", url: housesUrl(set), attribution: '<a href="https://docs.overturemaps.org/attribution" target="_blank" rel="noreferrer">© Overture Maps Foundation</a>' });
  // A low building is drawn as a house: light walls with a coloured roof on top (the top quarter of its height), so
  // a street of homes reads as homes, not as grey boxes. Taller ones are plain blocks.
  const low: ExpressionSpecification = ["<", HOUSE_HEIGHT, HOUSE_MAX];
  const base: ExpressionSpecification = ["coalesce", ["get", "min_height"], 0];
  const eaves: ExpressionSpecification = ["case", low, ["+", base, ["*", 0.72, ["-", HOUSE_HEIGHT, base]]], HOUSE_HEIGHT];
  const above: ExpressionSpecification = ["!=", ["get", "is_underground"], true];
  // A building drawn in parts (a tower on a podium) is its parts; the outline round them all would bury them.
  const kinds = [
    { id: "tc-houses", layer: "building", filter: ["all", above, ["!=", ["get", "has_parts"], true]] as ExpressionSpecification },
    { id: "tc-house-parts", layer: "building_part", filter: above },
  ];
  for (const k of kinds) {
    m.addLayer({ id: k.id, type: "fill-extrusion", source: "tc-houses", "source-layer": k.layer, minzoom: HOUSES_FROM, filter: k.filter, paint: { "fill-extrusion-color": ["case", low, WALL, BLOCK], "fill-extrusion-opacity": 0.92, "fill-extrusion-base": base, "fill-extrusion-height": eaves } }, before);
    m.addLayer({ id: `${k.id}-roof`, type: "fill-extrusion", source: "tc-houses", "source-layer": k.layer, minzoom: HOUSES_FROM, filter: ["all", k.filter, low], paint: { "fill-extrusion-color": ROOF, "fill-extrusion-opacity": 0.92, "fill-extrusion-base": eaves, "fill-extrusion-height": HOUSE_HEIGHT, "fill-extrusion-vertical-gradient": false } }, before);
  }
}

/** The credit line starts folded behind its (i) button: opened out, it covers the bottom of a small map, where taps
 *  would then do nothing. One tap on the button opens it. */
export function foldCredit(container: HTMLElement | null) {
  const credit = container?.querySelector(".maplibregl-ctrl-attrib");
  credit?.classList.remove("maplibregl-compact-show");
  credit?.removeAttribute("open");
}

/**
 * Where our layers go among the map's own; each is the id of the layer to draw before (undefined: on top).
 * Fills go just under the 3D buildings: over the flat building footprints (a fill under those would show only on
 * streets and yards) and under the blocks and the map's words. Outlines go straight after the buildings: a building
 * stood up in 3D hides anything drawn before it, and a turf's edge behind a tower would vanish.
 */
export function layerSlots(layers: { id: string; type: string }[]) {
  const firstWords = layers.find((l) => l.type === "symbol")?.id;
  const lastBuilding = layers.findLastIndex((l) => l.type === "fill-extrusion");
  return { underBlocks: layers.find((l) => l.type === "fill-extrusion")?.id ?? firstWords, overBuildings: lastBuilding < 0 ? firstWords : layers[lastBuilding + 1]?.id };
}

type Readying = { on(type: "styledata" | "error" | "load", fn: () => void): unknown; setStyle(style: { version: 8; sources: Record<string, never>; layers: [] }): unknown };
/**
 * Calls `draw` once, when our own layers can be added. With no signal the street map itself can't be fetched (a
 * shift page saved for offline still has the map's code): the map then goes blank rather than never starting, so
 * the turf, the staging point and the doors still draw, on plain ground.
 */
export function onMapReady(m: Readying, draw: () => void) {
  let styled = false;
  let done = false;
  m.on("styledata", () => {
    styled = true;
  });
  m.on("error", () => {
    if (styled || done) return;
    styled = true;
    m.setStyle({ version: 8, sources: {}, layers: [] });
  });
  m.on("load", () => {
    if (done) return;
    done = true;
    draw();
  });
}

/**
 * Room to leave round a fitted shape. A tilted view shows the near edge about a quarter wider than the fit (made
 * as if looking straight down) allows for, so the sides get more room then: every corner stays in the picture.
 */
export function fitPadding(el: HTMLElement | null, tilted: boolean, base: number) {
  const side = base + (tilted ? Math.round((el?.clientWidth ?? 0) * 0.14) : 0);
  return { top: base, bottom: base, left: side, right: side };
}
