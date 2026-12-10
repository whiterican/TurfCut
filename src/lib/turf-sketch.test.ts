import { describe, expect, it } from "vitest";
import { readTurf } from "./field-day";
import { rectangleCorners, sketchStart, toTurf, turfSketch } from "./turf-sketch";

const a = { lng: -104.98, lat: 39.70 };
const b = { lng: -104.96, lat: 39.73 };
const c = { lng: -104.94, lat: 39.70 };

describe("turf drawing", () => {
  it("serializes only closed polygons accepted by the existing form parser", () => {
    let draft = sketchStart(null);
    for (const point of [a, b]) draft = turfSketch(draft, { type: "corner", point });
    expect(toTurf(draft.points)).toBeNull();
    draft = turfSketch(draft, { type: "corner", point: c });
    const turf = toTurf(draft.points);
    expect(readTurf(turf)).toEqual(turf);
    expect(turf?.coordinates[0]).toEqual([[a.lng, a.lat], [b.lng, b.lat], [c.lng, c.lat], [a.lng, a.lat]]);
  });

  it("draws a local rectangle from either diagonal and refuses zero-size or world-spanning boxes", () => {
    expect(rectangleCorners(a, b)).toEqual([a, { lng: b.lng, lat: a.lat }, b, { lng: a.lng, lat: b.lat }]);
    expect(rectangleCorners(b, a)).toEqual(rectangleCorners(a, b));
    expect(rectangleCorners(a, { ...b, lat: a.lat })).toBeNull();
    expect(rectangleCorners({ lat: 3, lng: 179 }, { lat: 2, lng: -179 })).toBeNull();
  });

  it("makes clear and rectangle replace undoable without changing existing saved geometry", () => {
    const original = toTurf([a, b, c]);
    const start = sketchStart(original);
    const replaced = turfSketch(start, { type: "rectangle", first: a, last: b });
    expect(replaced.points).toHaveLength(4);
    const cleared = turfSketch(replaced, { type: "clear" });
    expect(cleared.points).toEqual([]);
    const one = turfSketch(cleared, { type: "undo" });
    expect(one.points).toEqual(replaced.points);
    const two = turfSketch(one, { type: "undo" });
    expect(toTurf(two.points)).toEqual(original);
    expect(turfSketch(two, { type: "redo" }).points).toEqual(replaced.points);
    expect(turfSketch(two, { type: "remove-corner" }).after).toEqual([]);
  });

  it("does not append duplicate vertices or exceed the server's limit", () => {
    let draft = sketchStart(null);
    for (let i = 0; i < 499; i++) {
      draft = turfSketch(draft, { type: "corner", point: { lat: a.lat, lng: a.lng + 0.0001 * i } });
    }
    expect(draft.points).toHaveLength(499);
    expect(turfSketch(draft, { type: "corner", point: b })).toBe(draft);
    const first = turfSketch(sketchStart(null), { type: "corner", point: a });
    expect(turfSketch(first, { type: "corner", point: { ...a, lng: a.lng + 360 } })).toBe(first);
  });
});
