/**
 * The map in Turfcut's own colours. The street map comes from OpenFreeMap in its stock look (cream ground, yellow
 * roads, green parks), which fought the app: purple turf and dots on yellow and brown. Here the ground, roads and
 * buildings are quiet tints of the brand's eggplant, so the only strong colours on a map are the app's own: turf,
 * doors and their outcomes. Parks keep a soft green and water a soft blue, so a place is still recognisable.
 *
 * Pure: it takes the fetched style and returns a recoloured copy, and never touches a layer it does not know.
 */

/** The map's palette. Tints derived from the base colours in globals.css (eggplant, cream, border); a canvas cannot read the tokens. */
export const MAP_INK = {
  ground: "#f0edf6",
  /** Built-up land, schools, hospitals: barely off the ground, so a town reads as one surface. */
  land: "#ece8f3",
  park: "#dcebe0",
  parkEdge: "#c9dfcf",
  water: "#cfdaf0",
  waterLine: "#b7c6e6",
  waterText: "#56669a",
  sand: "#f1eee9",
  road: "#ffffff",
  /** Motorways and their ramps: a pale lilac band, wider than a street but no louder. */
  highway: "#e2d9f0",
  edge: "#d6cfe2",
  highwayEdge: "#c2b5d8",
  rail: "#c8c2d4",
  building: "#e4dfee",
  buildingEdge: "#d3cce0",
  border: "#a497bd",
  /** Street and place names. A lifted eggplant for places; a softer eggplant-grey for streets and points. */
  place: "#2b1d42",
  text: "#5a5270",
  halo: "#ffffff",
  /** Houses in 3D: a pale lilac roof over walls a shade deeper, so each house reads as a shape and no house is louder than a door. */
  wall: "#cdc3de",
  roof: "#e6dff1",
  block: "#dcd5e9",
} as const;

type Paint = Record<string, unknown>;
interface Layer {
  id: string;
  type: string;
  paint?: Paint;
  [key: string]: unknown;
}
interface Style {
  layers?: Layer[];
  [key: string]: unknown;
}

const C = MAP_INK;

/** The paint a known layer gets, by its id in the OpenFreeMap "liberty" style. First match wins. */
const RULES: [RegExp, (l: Layer) => Paint | null][] = [
  [/^background$/, () => ({ "background-color": C.ground })],
  // The shaded-relief picture under the country view: nearly grey, so it carries shape and no colour of its own.
  [/^natural_earth$/, () => ({ "raster-saturation": -0.85, "raster-opacity": 0.5 })],
  [/^park_outline$/, () => ({ "line-color": C.parkEdge })],
  [/^(park|landcover_wood|landcover_grass|landuse_pitch|landuse_track|landuse_cemetery)$/, () => ({ "fill-color": C.park, "fill-outline-color": C.parkEdge })],
  [/^landcover_ice$/, () => ({ "fill-color": C.road })],
  [/^landcover_sand$/, () => ({ "fill-color": C.sand })],
  [/^(landuse_residential|landuse_hospital|landuse_school|aeroway_fill)$/, () => ({ "fill-color": C.land })],
  [/^aeroway_/, () => ({ "line-color": C.road })],
  [/^waterway_.*label$/, () => ({ "text-color": C.waterText, "text-halo-color": C.halo })],
  [/^water_name/, () => ({ "text-color": C.waterText, "text-halo-color": C.halo })],
  [/^waterway_/, () => ({ "line-color": C.waterLine })],
  [/^water$/, () => ({ "fill-color": C.water })],
  [/^(tunnel|road|bridge)_motorway(_link)?_casing$/, () => ({ "line-color": C.highwayEdge })],
  [/^(tunnel|road|bridge)_.*_casing$/, () => ({ "line-color": C.edge })],
  [/^(tunnel|road|bridge)_motorway(_link)?$/, () => ({ "line-color": C.highway })],
  [/^(tunnel|road|bridge)_.*rail/, () => ({ "line-color": C.rail })],
  [/^(tunnel|road|bridge)_(service_track|link|minor|street|secondary_tertiary|trunk_primary|path_pedestrian)$/, () => ({ "line-color": C.road })],
  [/^building$/, () => ({ "fill-color": C.building, "fill-outline-color": C.buildingEdge })],
  [/^building-3d$/, () => ({ "fill-extrusion-color": C.block })],
  [/^boundary_/, () => ({ "line-color": C.border })],
  [/^label_/, () => ({ "text-color": C.place, "text-halo-color": C.halo })],
  [/^(poi_|airport$|highway-name-)/, () => ({ "text-color": C.text, "text-halo-color": C.halo })],
];

/** The style, recoloured. A layer with no rule (a shield, an arrow, a pattern) is passed through as it came. */
export function brandStyle<S extends Style>(style: S): S {
  if (!style || !Array.isArray(style.layers)) return style;
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const rule = RULES.find(([id]) => id.test(layer.id));
      const paint = rule?.[1](layer);
      return paint ? { ...layer, paint: { ...layer.paint, ...paint } } : layer;
    }),
  };
}

/**
 * For MapLibre's `transformStyle`: recolour the style it just fetched. If anything about the style is not as
 * expected, the map keeps the stock look rather than failing to start.
 */
export function brandTransform<S>(_previous: unknown, next: S): S {
  try {
    return brandStyle(next as unknown as Style) as unknown as S;
  } catch {
    return next;
  }
}
