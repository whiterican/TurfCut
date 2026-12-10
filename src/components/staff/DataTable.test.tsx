import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DataTable } from "./DataTable";
import type { TableColumn, TableRow } from "@/lib/table";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");

const columns: TableColumn[] = [
  { key: "job", label: "Job", sortable: true },
  { key: "applied", label: "Applied", numeric: true, sortable: true },
  { key: "note", label: "Note" },
];
const rows: TableRow[] = [
  { id: "a", cells: { job: { text: "Canvass", href: "/hiring/a" }, applied: { text: "4", sort: 4 }, note: { text: "hi" } } },
  { id: "b", cells: { job: { text: "Petition" }, applied: { text: "0", sort: 0 }, note: { text: "" } } },
  { id: "c", cells: { job: { text: "Drop" }, applied: { text: "—", sort: null }, note: { text: "" } } },
];
const render = (props: Partial<Parameters<typeof DataTable>[0]> = {}) => renderToStaticMarkup(<DataTable caption="Open jobs" columns={columns} rows={rows} {...props} />);

describe("the staff data table", () => {
  it("is a named table with a sortable header and aria-sort on each sortable column", () => {
    const html = render();
    expect(html).toMatch(/<caption class="sr-only">Open jobs<\/caption>/);
    expect(html.match(/aria-sort="none"/g)).toHaveLength(2);
    // A column that cannot sort has no sort button (and so, on a phone, no chip).
    expect(html.match(/class="data-table-sort/g)).toHaveLength(2);
  });

  it("marks a count of nothing and a value that is not there as two different things, never one flag", () => {
    const html = render();
    expect(html.match(/data-zero=""/g)).toHaveLength(1); // the 0: a count of nothing
    expect(html.match(/data-blank=""/g)).toHaveLength(1); // the "—": no figure (not shared, or not measured), which is not zero
    expect(html).toMatch(/data-label="Applied" data-blank=""/);
    expect(html).not.toMatch(/data-zero="" data-blank=""/); // no cell carries both
    expect(html).toMatch(/<td role="cell" data-label="Applied" class="num">/);
  });

  it("names the sorted column's arrow only when it is sorted; an idle arrow is flagged so a phone can hide it", () => {
    const html = render();
    expect(html.match(/data-table-sort-icon is-idle/g)).toHaveLength(2);
    const sorted = render({ initialSort: { key: "applied", dir: "desc" } });
    expect(sorted).toMatch(/aria-sort="descending"/);
    expect(sorted.match(/data-table-sort-icon is-idle/g)).toHaveLength(1);
  });

  it("keeps the numeric header's arrow ahead of its label with a class, not a utility the phone layout could not override", () => {
    const html = render();
    expect(html).toMatch(/class="data-table-sort data-table-sort-num"/);
    expect(html).not.toMatch(/flex-row-reverse/);
  });

  it("`stack` and `figures` both stack on a phone; only `figures` is the name over a grid of figures", () => {
    expect(render()).not.toMatch(/data-table-stack/);
    expect(render({ stack: true })).toMatch(/data-table-stack/);
    expect(render({ stack: true })).not.toMatch(/data-table-figures/);
    const figures = render({ figures: true });
    expect(figures).toMatch(/class="data-table[^"]* data-table-stack data-table-figures"/);
  });

  it("with no rows there is no table: the empty state stands alone, with its next step", () => {
    const html = render({ rows: [], figures: true, empty: { art: "jobs", title: "No open jobs", body: "Publish a job to start hiring.", actions: <button type="button">New job</button> } });
    expect(html).not.toMatch(/<table|<thead|data-table-sort/);
    expect(html).toMatch(/class="empty-state"/);
    expect(html).toMatch(/No open jobs/);
    expect(html).toMatch(/Publish a job to start hiring\./);
    expect(html).toMatch(/<button type="button">New job<\/button>/);
    expect(html).toMatch(/aria-hidden="true"/); // the drawing is decorative
  });

  it("a plain sentence for `empty` is the title, and a missing next step draws no empty row of buttons", () => {
    const html = render({ rows: [], empty: "No applicants match these filters." });
    expect(html).toMatch(/<p class="empty-state-title">No applicants match these filters\.<\/p>/);
    expect(html).not.toMatch(/empty-state-body/);
    expect(html).not.toMatch(/justify-center/);
    const none = render({ rows: [], empty: { title: "No open jobs", actions: undefined } });
    expect(none).not.toMatch(/justify-center/);
  });

  it("on a phone the sort strip exists only for a table that has something to sort by", () => {
    // The strip's "Sort by" label is drawn only for a header row with a sort button...
    expect(css).toMatch(/\.data-table-stack thead tr:has\(\.data-table-sort\)::before \{\s*content: "Sort by";/);
    expect(css).not.toMatch(/\.data-table-stack thead tr::before/);
    // ...and a stacked table with none (the statement) hides its header band, which stays for assistive tech.
    expect(css).toMatch(/\.data-table-stack thead:not\(:has\(\.data-table-sort\)\) \{\s*@apply sr-only;/);
  });

  it("`people` stacks as a card per person and marks what the phone layout styles: a status, a long value, a value not shared", () => {
    const cols: TableColumn[] = [
      { key: "who", label: "Applicant", sortable: true },
      { key: "stage", label: "Stage", badge: true },
      { key: "creds", label: "Required credentials" },
      { key: "free", label: "Free on job dates" },
    ];
    const people: TableRow[] = [
      // A real withheld cell, as the applicants page builds it: no sort value, flagged withheld.
      { id: "a", selectable: true, cells: { who: { text: "Ava" }, stage: { text: "Applied" }, creds: { text: "Training (any course): self-reported" }, free: { text: "Not shared", sort: null, withheld: true } } },
      { id: "b", cells: { who: { text: "Ben" }, stage: { text: "Offered" }, creds: { text: "None" }, free: { text: "3 of 9 days" } } },
    ];
    const html = render({ columns: cols, rows: people, people: true, select: { form: "f", name: "engagementId" } });
    expect(html).toMatch(/class="data-table[^"]* data-table-stack data-table-people"/);
    expect(html.match(/data-badge=""/g)).toHaveLength(2); // the stage cell of each person
    expect(html.match(/data-long=""/g)).toHaveLength(1); // only the long credentials sentence
    expect(html.match(/data-withheld=""/g)).toHaveLength(1); // the one value not shared
    // Cell by cell: the one not shared is withheld and blank, and is never counted as zero.
    const cells = [...html.matchAll(/<td [^>]*>/g)].map((m) => m[0]);
    const notShared = cells.filter((c) => c.includes("data-withheld"));
    expect(notShared).toHaveLength(1);
    expect(notShared[0]).toMatch(/data-blank=""/);
    expect(notShared[0]).not.toMatch(/data-zero/);
    expect(cells.filter((c) => c.includes("data-zero"))).toHaveLength(0);
    // The checkbox sits in a label (the 44px target on a phone), and only on a row that can be selected.
    expect(html.match(/<label class="data-table-select-hit">/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="Select Ava"/);
  });

  it("a value of 28 characters shares a row; one of 29 takes the whole row", () => {
    const cols: TableColumn[] = [{ key: "who", label: "Applicant" }, { key: "v", label: "Value" }];
    const mk = (n: number): TableRow[] => [{ id: "a", cells: { who: { text: "Ava" }, v: { text: "x".repeat(n) } } }];
    expect(render({ columns: cols, rows: mk(28), people: true })).not.toMatch(/data-long/);
    expect(render({ columns: cols, rows: mk(29), people: true })).toMatch(/data-long=""/);
  });

  it("the phone's people layout gives the sort divider the full width", () => {
    expect(css).toMatch(/\.data-table-people tbody tr\.data-table-group \{\s*@apply block/);
  });
});
