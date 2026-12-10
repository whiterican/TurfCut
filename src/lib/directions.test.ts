import { describe, expect, it } from "vitest";
import { appleMapsUrl, googleMapsUrl } from "@/lib/directions";

describe("links out to a maps app", () => {
  const address = "12 O'Brien St #4 & Rear, Denver, CO 80203";

  it("carries the whole address, escaped, as the destination", () => {
    expect(new URL(appleMapsUrl(address)).searchParams.get("daddr")).toBe(address);
    expect(new URL(googleMapsUrl(address)).searchParams.get("destination")).toBe(address);
  });

  it("asks for driving directions and names no starting point: the maps app uses where the reader is", () => {
    const apple = new URL(appleMapsUrl(address));
    expect(apple.origin).toBe("https://maps.apple.com");
    expect(apple.searchParams.get("dirflg")).toBe("d");
    expect(apple.searchParams.has("saddr")).toBe(false);
    const google = new URL(googleMapsUrl(address));
    expect(google.origin + google.pathname).toBe("https://www.google.com/maps/dir/");
    expect(google.searchParams.get("travelmode")).toBe("driving");
    expect(google.searchParams.has("origin")).toBe(false);
  });
});
