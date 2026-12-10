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
