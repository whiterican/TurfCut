"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { EmptyState, type EmptyArtKind } from "@/components/EmptyState";
import { nextSort, sortRows, splitWithheld, type SortDir, type TableColumn, type TableRow } from "@/lib/table";

/** What a table with no rows says: a sentence, or a title with its sentence, a drawing and a next step. */
export type TableEmpty = string | { title: string; body?: string; art?: EmptyArtKind; actions?: React.ReactNode };

/**
 * Dense staff table: sticky header, tabular numbers, one sortable column at
 * a time. Rows come from the server as plain data (lib/table). Rows whose
 * sorted value the worker doesn't share sit in their own group under a
 * label, never ranked. With `select`, selectable rows get a checkbox that
 * belongs to the form `select.form` (bulk actions). With `stack`, below the
 * small width each row becomes a block with every figure named (#114: never
 * squeeze a desktop table into a phone); the roles keep it a table to
 * assistive tech whatever its display. `figures` is `stack` for a table of one
 * name and its counts (the pipeline): on a phone each row is the name over a
 * grid of its figures, zeros quieter, and above the phone the count columns
 * hug their figures. With no rows there is no table: the empty state stands
 * alone, since a header to sort nothing by is only noise.
 */
export function DataTable({
  caption,
  columns,
  rows,
  empty = "Nothing here yet.",
  initialSort = null,
  select,
  stack = false,
  figures = false,
  people = false,
}: {
  /** Read by screen readers; visually hidden. */
  caption: string;
  columns: TableColumn[];
  rows: TableRow[];
  empty?: TableEmpty;
  initialSort?: { key: string; dir: SortDir } | null;
  /** Checkboxes named `name` (value: the row id) in the form with id `form`, each labelled "Select <first cell>". */
  select?: { form: string; name: string };
  /** Rows as named blocks below the small width instead of a scrolling grid. */
  stack?: boolean;
  /** A name and its counts (a pipeline): stacked on a phone as the name over a grid of figures. Implies `stack`. */
  figures?: boolean;
  /** People (applicants, matches): stacked on a phone as a card each: the name (with its checkbox), the stage as a chip, then the facts two across, each label over its value. Implies `stack`. */
  people?: boolean;
}) {
  const [sort, setSort] = useState<{ key: string | null; dir: SortDir }>(initialSort ?? { key: null, dir: "asc" });
  const shown = sortRows(rows, sort.key, sort.dir);
  // The first withheld row of the sorted column starts the "not shared" group.
  const withheldFrom = sort.key ? shown.length - splitWithheld(rows, sort.key).withheld.length : shown.length;
  const sortedLabel = columns.find((c) => c.key === sort.key)?.label ?? "";
  const span = columns.length + (select ? 1 : 0);
  if (rows.length === 0) {
    const e = typeof empty === "string" ? { title: empty } : empty;
    return (
      <EmptyState art={e.art} title={e.title} actions={e.actions}>
        {e.body}
      </EmptyState>
    );
  }
  const stacked = stack || figures || people;
  return (
    // Focusable and named, so keyboard users can scroll it even with no links inside.
    <div
      className="data-table-wrap" tabIndex={0} role="region" aria-label={caption}
      onFocusCapture={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLButtonElement) || !target.classList.contains("data-table-sort")) return;
        const wrap = event.currentTarget;
        if (wrap.scrollWidth <= wrap.clientWidth) return;
        // Sticky header buttons can receive native focus without the horizontal scrollport following.
        // Reveal only this table's horizontal axis; leave page and table vertical positions alone.
        const button = target.getBoundingClientRect();
        const left = wrap.getBoundingClientRect().left + wrap.clientLeft + 4;
        const right = left + wrap.clientWidth - 8;
        if (button.left < left) wrap.scrollLeft -= left - button.left;
        else if (button.right > right) wrap.scrollLeft += button.right - right;
      }}
    >
      {/* Three columns or fewer can fit a phone if the row label gives a little. */}
      <table role="table" className={`${columns.length <= 3 ? "data-table data-table-compact" : "data-table"}${stacked ? " data-table-stack" : ""}${figures ? " data-table-figures" : ""}${people ? " data-table-people" : ""}`}>
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {select && <th role="columnheader" scope="col" className="data-table-select"><span className="sr-only">Select</span></th>}
            {columns.map((c) => {
              const active = sort.key === c.key;
              const ariaSort = active ? (sort.dir === "asc" ? "ascending" : "descending") : c.sortable ? "none" : undefined;
              const Arrow = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
              return (
                <th key={c.key} role="columnheader" scope="col" aria-sort={ariaSort} className={c.numeric ? "text-right" : undefined}>
                  {c.sortable ? (
                    <button type="button" className={c.numeric ? "data-table-sort data-table-sort-num" : "data-table-sort"} onClick={() => setSort((s) => nextSort(s, c.key))}>
                      {c.label}
                      <Arrow aria-hidden className={active ? "data-table-sort-icon size-3.5" : "data-table-sort-icon is-idle size-3.5"} />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {shown.flatMap((r, ri) => [
              ...(ri === withheldFrom
                ? [
                    <tr key="__withheld" role="row" className="data-table-group">
                      <th role="rowheader" scope="rowgroup" colSpan={span} className="text-muted-sm py-2 font-normal">Not shared: {sortedLabel}. Not ranked on this column; in the order they arrived.</th>
                    </tr>,
                  ]
                : []),
              <tr key={r.id} role="row">
                {select && (
                  <td role="cell" className="data-table-select">
                    {/* The label is the target: 44px on a phone (data-table-select-hit), around a 16px box. */}
                    {r.selectable && (
                      <label className="data-table-select-hit">
                        <input type="checkbox" form={select.form} name={select.name} value={r.id} aria-label={`Select ${r.cells[columns[0]?.key]?.text ?? "row"}`} className="size-4" />
                      </label>
                    )}
                  </td>
                )}
                {columns.map((c, i) => {
                  const cell = r.cells[c.key];
                  const text = cell?.href ? <Link href={cell.href} className="link">{cell.text}</Link> : (cell?.text ?? "");
                  const content = cell?.bar === undefined ? text : (
                    <span className="cell-barred">
                      {text}
                      <span className="cell-bar" style={{ "--bar": Math.min(1, Math.max(0, cell.bar)) } as React.CSSProperties} aria-hidden="true" />
                    </span>
                  );
                  return i === 0 ? (
                    <th key={c.key} role="rowheader" scope="row" className={c.numeric ? "num" : undefined}>{content}</th>
                  ) : (
                    // A count of nothing (data-zero) and a value that is not there (data-blank: not shared, or not measured) are
                    // different things and never one flag: a styled table may let both recede, but never reads one as the other.
                    <td key={c.key} role="cell" data-label={c.label} data-zero={cell?.sort === 0 ? "" : undefined} data-blank={cell?.sort === null ? "" : undefined} data-badge={c.badge ? "" : undefined} data-withheld={cell?.withheld ? "" : undefined} data-long={(cell?.text.length ?? 0) > 28 ? "" : undefined} className={c.numeric ? "num" : undefined}>{content}</td>
                  );
                })}
              </tr>,
            ])}
        </tbody>
      </table>
    </div>
  );
}
