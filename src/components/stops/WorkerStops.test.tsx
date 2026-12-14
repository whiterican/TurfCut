import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WorkerStops } from "./WorkerStops";
import type { StopView } from "./StopLine";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

function door(n: number, outcome: StopView["result"]["outcome"]): StopView {
  return {
    id: String(n), stopNumber: n, line1: `${n} Elm St`, unit: "2B", city: "Denver", state: "CO", zip: "80203",
    lat: null, lng: null, result: { outcome, answers: {} },
  };
}

function view(stops: StopView[], mapped = false) {
  return renderToStaticMarkup(
    <WorkerStops userId="worker" jobType="CANVASS" stops={stops} map={mapped ? <div>Map slot</div> : null} />
  );
}

describe("worker walkbook hierarchy", () => {
  it("offers one next door above the map, with its unit, without reordering the walking list", () => {
    const html = view([door(1, "NOT_HOME"), door(2, "COME_BACK"), door(3, null)], true);
    expect(html.match(/Next door/g)).toHaveLength(1);
    expect(html).toContain("Next door · Stop 3");
    expect(html.indexOf("3 Elm St, 2B")).toBeLessThan(html.indexOf("Map slot"));
    expect(html.indexOf("Map slot")).toBeLessThan(html.indexOf("<ol"));
    expect(html.match(/aria-controls="rec-\d"/g)).toEqual(['aria-controls="rec-1"', 'aria-controls="rec-2"', 'aria-controls="rec-3"']);
  });

  it("keeps return visits distinct from optional second passes even without a map", () => {
    expect(view([door(1, "COME_BACK")])).toContain("Come back to · Stop 1");
    const optional = view([door(1, "NOT_HOME")]);
    expect(optional).toContain("Try again · Stop 1");
    expect(optional).not.toContain("Next door");
  });

  it("offers no next door when complete or when addresses are gone", () => {
    const done = view([door(1, "DONE")]);
    expect(done).toContain("Every door in this walkbook has an outcome.");
    expect(done).not.toContain("Next door");
    const purged = view([{ ...door(1, null), purged: true }]);
    expect(purged).toContain("Addresses deleted");
    expect(purged).not.toContain("Next door");
    expect(purged).not.toContain("1 Elm St");
  });
});
