import { describe, expect, it } from "vitest";
import { brandStyle, brandTransform, MAP_INK } from "@/lib/map-brand";

const layer = (id: string, type: string, paint: Record<string, unknown> = {}) => ({ id, type, paint });

describe("the map in the brand's colours", () => {
  const stock = {
    version: 8,
    layers: [
      layer("background", "background", { "background-color": "#f8f4f0" }),
      layer("road_trunk_primary", "line", { "line-color": "#fea", "line-width": 4 }),
      layer("road_trunk_primary_casing", "line", { "line-color": "#e9ac77" }),
      layer("road_motorway", "line", { "line-color": "#fc8" }),
      layer("bridge_motorway_link_casing", "line", { "line-color": "#e9ac77" }),
      layer("road_major_rail_hatching", "line", { "line-color": "#bbb" }),
      layer("water", "fill", { "fill-color": "rgb(158,189,255)" }),
      layer("waterway_line_label", "symbol", { "text-color": "#74aee9" }),
      layer("building-3d", "fill-extrusion", { "fill-extrusion-color": "hsl(35,8%,85%)", "fill-extrusion-height": 5 }),
      layer("label_city", "symbol", { "text-color": "#000" }),
      layer("highway-shield-us-interstate", "symbol", {}),
      layer("road_area_pattern", "fill", { "fill-pattern": "pedestrian_polygon" }),
    ],
  };
  const out = brandStyle(stock);
  const paint = (id: string) => out.layers.find((l) => l.id === id)!.paint;

  it("takes the yellow and orange out of the roads", () => {
    expect(paint("road_trunk_primary")["line-color"]).toBe(MAP_INK.road);
    expect(paint("road_trunk_primary_casing")["line-color"]).toBe(MAP_INK.edge);
    expect(paint("road_motorway")["line-color"]).toBe(MAP_INK.highway);
    expect(paint("bridge_motorway_link_casing")["line-color"]).toBe(MAP_INK.highwayEdge);
    expect(paint("road_major_rail_hatching")["line-color"]).toBe(MAP_INK.rail);
  });

  it("keeps everything about a layer but its colours", () => {
    expect(paint("road_trunk_primary")["line-width"]).toBe(4);
    expect(paint("building-3d")["fill-extrusion-height"]).toBe(5);
    expect(paint("building-3d")["fill-extrusion-color"]).toBe(MAP_INK.block);
  });

  it("tells a water label from the water", () => {
    expect(paint("water")["fill-color"]).toBe(MAP_INK.water);
    expect(paint("waterway_line_label")).toEqual({ "text-color": MAP_INK.waterText, "text-halo-color": MAP_INK.halo });
  });

  it("passes through a layer it does not know, and does not change the style it was given", () => {
    expect(out.layers.find((l) => l.id === "highway-shield-us-interstate")).toBe(stock.layers[10]);
    expect(out.layers.find((l) => l.id === "road_area_pattern")).toBe(stock.layers[11]);
    expect(stock.layers[0].paint["background-color"]).toBe("#f8f4f0");
    expect(paint("background")["background-color"]).toBe(MAP_INK.ground);
  });

  it("leaves a style it cannot read alone (the bare offline map, or something unexpected)", () => {
    const bare = { version: 8, sources: {}, layers: [] };
    expect(brandTransform(undefined, bare)).toEqual(bare);
    const odd = { layers: "nope" };
    expect(brandTransform(undefined, odd)).toBe(odd);
    expect(brandTransform(undefined, null)).toBe(null);
  });
});
