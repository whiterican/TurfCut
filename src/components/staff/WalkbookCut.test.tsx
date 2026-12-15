import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CutPreviewStatus, cutStatusLine } from "./WalkbookCut";
import type { CutPreview } from "@/lib/walkbooks-data";

vi.mock("@/app/jobs/[jobId]/walkbooks/actions", () => ({}));

const preview: CutPreview = {
  doors: 3, sizes: [2, 1], booked: 1, outside: 1, noPoint: 1,
  firstNumber: 2, points: [], key: "not-for-display", problem: null, party: null, notParty: 0, noParty: 0,
};
const render = (current: CutPreview | null, inArea: boolean, line = "") =>
  renderToStaticMarkup(<CutPreviewStatus current={current} inArea={inArea} line={line} error={false} />);

describe("walkbook preview announcements", () => {
  it("keeps the live region mounted and reports how unplaced doors affect each scope", () => {
    expect(render(null, true)).toMatch(/data-cut-line.*aria-live="polite" aria-atomic="true".*><\/p>/);
    const area = render(preview, true);
    expect(area).toContain('class="sr-only">Drawn area: 3 doors in 2 walkbooks. 1 door excluded: no map point.');
    expect(area).not.toContain(preview.key);
    expect(render({ ...preview, doors: 5, sizes: [5], outside: 0 }, false))
      .toContain("Whole file: 5 doors in 1 walkbook. 1 door included without a map point.");
  });

  it("announces empty and invalid results without offering nonexistent books", () => {
    expect(render({ ...preview, doors: 0, sizes: [] }, true)).toContain("Drawn area: No doors to cut. 1 door excluded");
    expect(render({ ...preview, sizes: [], problem: "Ask for more walkbooks." }, false))
      .toContain("Whole file: Ask for more walkbooks.</p>");
    expect(render({ ...preview, doors: 1, sizes: [1], noPoint: 0 }, true)).toContain("1 door in 1 walkbook.</p>");
  });

  it("a cut refused because the doors changed is said with the new preview's totals, and only the news is shown", () => {
    const news = "Things changed since your preview, so nothing was made.";
    const status = renderToStaticMarkup(<CutPreviewStatus current={preview} inArea line="" error={false} news={news} />);
    expect(status).toContain(`class="text-hint">${news} <span class="sr-only">Drawn area: 3 doors in 2 walkbooks.`);
  });

  it("never announces an old preview over a pending, stale or refused cut", () => {
    for (const line of ["Counting the doors…", "Something changed. Preview again.", "Nothing was made."]) {
      const status = render(preview, true, line);
      expect(status).toContain(line);
      expect(status).not.toContain("3 doors");
    }
  });

  it("the refusal news is said once: with the new totals, then 'preview again' once that preview goes stale", () => {
    const refusal = "Things changed since your preview, so nothing was made.";
    const base = { problem: "", previewing: false, refusal, refusalIsNews: true, stale: false, current: false };
    expect(cutStatusLine({ ...base, previewing: true })).toEqual({ news: "", line: "Counting the doors…" });
    expect(cutStatusLine({ ...base, current: true })).toEqual({ news: refusal, line: "" });
    expect(cutStatusLine({ ...base, stale: true })).toEqual({ news: "", line: "Something changed. Preview again." });
    expect(cutStatusLine({ ...base, current: true, problem: "The preview failed." })).toEqual({ news: "", line: "The preview failed." });
    // A refusal that is not news (no new preview came with it) stays on the line until something changes.
    expect(cutStatusLine({ ...base, refusalIsNews: false, stale: true }).line).toBe(refusal);
    expect(cutStatusLine({ ...base, refusal: "", refusalIsNews: false, stale: true }).line).toBe("Something changed. Preview again.");
  });
});
