import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readRules } from "@/lib/jurisdiction-rules";

vi.mock("@/app/admin/jurisdictions/actions", () => ({ proposeVersion: vi.fn() }));
const { JurisdictionVersionForm } = await import("./JurisdictionVersionForm");

const defaults = (methods: string[]) => ({ state: "CO", locality: "Denver", rules: readRules({ compensationAllowed: methods }) });
/** The volunteer box's own <input> tag, whatever order its attributes come in. */
const box = (html: string) => html.match(/<input[^>]*value="VOLUNTEER"[^>]*>/)?.[0] ?? "";
const render = (methods: string[], volunteering: boolean) =>
  renderToStaticMarkup(<JurisdictionVersionForm defaults={defaults(methods)} fromLabel={null} volunteering={volunteering} />);

describe("the rule-profile form's volunteer box (VOLUNTEERS.md, Switching it on)", () => {
  it("offers Volunteer (unpaid) while volunteering is on, unticked unless the version lists it", () => {
    const html = render(["HOURLY"], true);
    expect(html).toContain("Volunteer (unpaid)");
    expect(box(html)).not.toBe("");
    expect(box(html)).not.toContain("checked");
    expect(box(render(["HOURLY", "VOLUNTEER"], true))).toContain("checked");
  });

  it("asks for counsel's word before it is ticked", () => {
    expect(render(["HOURLY"], true)).toContain("only once counsel has said what volunteer canvassing needs in this state");
  });

  it("while stopped, is hidden unless the version already lists it, so a new version never drops it silently", () => {
    expect(render(["HOURLY"], false)).not.toContain("Volunteer (unpaid)");
    expect(render(["HOURLY", "VOLUNTEER"], false)).toContain("Volunteer (unpaid)");
  });
});
