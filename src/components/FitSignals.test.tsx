import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FitSignals } from "./FitSignals";
import { SHARED_BASIS, type EmployerFitView } from "@/lib/political-fit";

describe("FitSignals", () => {
  it("renders a hiring snapshot frozen before the scales and own-words issues existed, without inventing those rows", () => {
    // A snapshot saved before Dec 15 2026 has four fields only.
    const old = {
      fields: { identity: { shared: true, lines: ["independent"] }, party: { shared: false }, issues: { shared: false }, boundaries: { shared: false } },
      basis: SHARED_BASIS,
    } as unknown as EmployerFitView;
    const html = renderToStaticMarkup(<FitSignals view={old} />);
    expect(html).toContain("independent");
    expect(html).not.toContain("Where they stand");
    expect(html).not.toContain("Issues in their own words");
    expect(html.match(/Not shared/g)).toHaveLength(3);
  });
});
