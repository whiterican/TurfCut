import type { TurfPolygon } from "./field-day";

export type SketchPoint = { lat: number; lng: number };

export type TurfSketch = {
  points: SketchPoint[];
  before: SketchPoint[][];
  after: SketchPoint[][];
};

export type TurfSketchEdit =
  | { type: "corner"; point: SketchPoint }
  | { type: "rectangle"; first: SketchPoint; last: SketchPoint }
  | { type: "remove-corner" | "clear" | "undo" | "redo" };

const MAX_CORNERS = 499; // The server accepts 500 positions with the closing point.
const MAX_HISTORY = 60;
const round = (value: number) => Number(value.toFixed(6));
const normalized = ({ lat, lng }: SketchPoint) => ({ lat: round(lat), lng: round((((lng + 180) % 360) + 360) % 360 - 180) });
const same = (a: SketchPoint, b: SketchPoint) => a.lat === b.lat && a.lng === b.lng;

export function fromTurf(turf: TurfPolygon | null): SketchPoint[] {
  return turf ? turf.coordinates[0].slice(0, -1).map(([lng, lat]) => ({ lat, lng })) : [];
}

export function toTurf(pts: SketchPoint[]): TurfPolygon | null {
  return pts.length < 3 ? null : {
    type: "Polygon",
    coordinates: [[...pts, pts[0]].map((p) => [round(p.lng), round(p.lat)])],
  };
}

export function sketchStart(turf: TurfPolygon | null): TurfSketch {
  return { points: fromTurf(turf), before: [], after: [] };
}

/** A local longitude/latitude rectangle. Don't draw a world-spanning box when the map wraps at 180°. */
export function rectangleCorners(a: SketchPoint, b: SketchPoint): SketchPoint[] | null {
  const p = normalized(a), q = normalized(b);
  if (p.lat === q.lat || p.lng === q.lng || Math.abs(p.lng - q.lng) > 180) return null;
  const south = Math.min(p.lat, q.lat), north = Math.max(p.lat, q.lat);
  const west = Math.min(p.lng, q.lng), east = Math.max(p.lng, q.lng);
  return [{ lat: south, lng: west }, { lat: south, lng: east }, { lat: north, lng: east }, { lat: north, lng: west }];
}

/** One explanation shared by the reducer and the interactive tools. */
export function cornerProblem(points: SketchPoint[], input: SketchPoint): string | null {
  const point = normalized(input);
  if (points.length >= MAX_CORNERS) return "This outline has the maximum 499 corners.";
  if (points.some((old) => same(old, point))) return "That corner is already in this outline.";
  if (points.length && [points[0], points[points.length - 1]].some((old) => Math.abs(old.lng - point.lng) > 180))
    return "An outline cannot cross the antimeridian.";
  return null;
}

export function turfSketch(state: TurfSketch, action: TurfSketchEdit): TurfSketch {
  const { points, before, after } = state;
  if (action.type === "undo") {
    return before.length ? { points: before[before.length - 1], before: before.slice(0, -1), after: [points, ...after] } : state;
  }
  if (action.type === "redo") {
    return after.length ? { points: after[0], before: [...before, points], after: after.slice(1) } : state;
  }
  let next: SketchPoint[] | null = null;
  if (action.type === "corner") {
    if (cornerProblem(points, action.point)) return state;
    next = [...points, normalized(action.point)];
  } else if (action.type === "rectangle") {
    next = rectangleCorners(action.first, action.last);
  } else if (action.type === "remove-corner") {
    if (points.length) next = points.slice(0, -1);
  } else if (action.type === "clear") {
    if (points.length) next = [];
  }
  return next ? { points: next, before: [...before.slice(1 - MAX_HISTORY), points], after: [] } : state;
}
