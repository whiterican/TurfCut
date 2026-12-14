import { expect, it } from "vitest";
import { walkOrderByMap } from "./walkbooks";

it("continues from the last mapped door on a long street", () => {
  const stop = (line1: string, lat: number, lng: number) => ({ id: line1, line1, lat, lng, unit: null, zip: "80010" });
  const start = stop("1 Ridge", 40.01, -105.01);
  const end = stop("3 Ridge", 40.01, -104.99);
  const nearMiddle = stop("1 Center", 40.009, -105);
  const nearEnd = stop("1 East", 40.009, -104.99);
  const doors = [nearMiddle, end, nearEnd, start];
  expect(walkOrderByMap(doors)).toEqual([start, end, nearEnd, nearMiddle]);
});
