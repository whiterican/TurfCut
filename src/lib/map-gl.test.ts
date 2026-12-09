import { describe, expect, it } from "vitest";
import { layerSlots } from "./map-gl";

describe("layerSlots", () => {
  it("puts fills under the first words and outlines straight after the last building layer", () => {
    const layers = [{ id: "land", type: "fill" }, { id: "roads", type: "line" }, { id: "names", type: "symbol" }, { id: "building-3d", type: "fill-extrusion" }, { id: "poi", type: "symbol" }];
    expect(layerSlots(layers)).toEqual({ underLabels: "names", overBuildings: "poi" });
  });
  it("draws outlines on top when buildings are the map's last layer", () => {
    expect(layerSlots([{ id: "names", type: "symbol" }, { id: "building-3d", type: "fill-extrusion" }]).overBuildings).toBeUndefined();
  });
  it("keeps outlines under the words on a map with no 3D buildings", () => {
    expect(layerSlots([{ id: "land", type: "fill" }, { id: "names", type: "symbol" }])).toEqual({ underLabels: "names", overBuildings: "names" });
  });
});
