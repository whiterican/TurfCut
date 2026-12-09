/**
 * The map every screen draws on: MapLibre in the browser, over OpenFreeMap's
 * copy of OpenStreetMap (streets and each building's outline; free, no key).
 * Only map squares are asked for, by where the map looks: no address, door
 * or name is sent to the map's host.
 */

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
  return gl;
}

/** The credit line starts folded behind its (i) button: opened out, it covers the bottom of a small map, where taps
 *  would then do nothing. One tap on the button opens it. */
export function foldCredit(container: HTMLElement | null) {
  const credit = container?.querySelector(".maplibregl-ctrl-attrib");
  credit?.classList.remove("maplibregl-compact-show");
  credit?.removeAttribute("open");
}

/**
 * Where our layers go among the map's own. Fills go under its words, so street names stay readable over a turf.
 * Outlines go straight after its buildings: a building stood up in 3D hides anything drawn before it, and a turf's
 * edge behind a tower would vanish. Each is the id of the layer to draw before; undefined means on top.
 */
export function layerSlots(layers: { id: string; type: string }[]) {
  const lastBuilding = layers.findLastIndex((l) => l.type === "fill-extrusion");
  return { underLabels: layers.find((l) => l.type === "symbol")?.id, overBuildings: lastBuilding < 0 ? layers.find((l) => l.type === "symbol")?.id : layers[lastBuilding + 1]?.id };
}
